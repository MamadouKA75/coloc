"use client";

/**
 * Store « live » : même interface que le mode démo, mais branché sur Supabase.
 *  - lecture complète de la coloc, puis mise à jour en temps réel (Supabase Realtime) ;
 *  - chaque action est appliquée tout de suite à l'écran (optimiste) et passe par la
 *    file hors ligne : sans réseau, elle part automatiquement au retour de la connexion ;
 *  - planning, retards, votes expirés, absences et départs sont calculés côté base
 *    (refresh_household, declare_absence, leave_household…) avec le même algorithme.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type Assignment,
  type HouseholdState,
  addDays,
  computeScores,
  declareAbsence as engineDeclareAbsence,
  todayISO,
} from "./equityEngine";
import { OfflineQueue } from "./offlineQueue";
import type { ChatMessage, CollocEvent } from "./social";
import { CLEANUP_POINTS, type StoreValue, StoreContext, computeLeave } from "./store";
import { getSupabase } from "./supabase/client";
import { type LiveSnapshot, dataUrlToBlob, loadSnapshot, makeRunner } from "./supabase/live";
import { friendlyError } from "./utils";

const cacheKey = (uid: string) => `coloc-live-cache-${uid}`;

export function LiveStoreProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const sb = getSupabase()!;
  const [today, setToday] = useState(() => todayISO());
  const [snap, setSnap] = useState<LiveSnapshot | null>(null);
  const [pendingSync, setPendingSync] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const queueRef = useRef<OfflineQueue | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userRef = useRef<string | null>(null);
  /** Actions en cours d'enregistrement dans la file (avant qu'elles n'y soient comptées). */
  const inflight = useRef(0);

  const reload = useCallback(async () => {
    const uid = userRef.current;
    if (!uid) return;
    // Tant que des actions locales attendent, on ne remplace pas l'état optimiste
    if (inflight.current > 0 || (queueRef.current && (await queueRef.current.count()) > 0)) return;
    try {
      const t = todayISO();
      setToday(t);
      const s = await loadSnapshot(sb, uid, t);
      if (!s) {
        router.replace("/onboarding");
        return;
      }
      setSnap(s);
      setError(null);
      try {
        // Copie locale (sans photos signées, elles expirent) pour démarrer hors ligne
        localStorage.setItem(cacheKey(uid), JSON.stringify({ ...s, proofs: s.proofs.map((p) => ({ ...p, photoUrl: "" })) }));
      } catch {
        /* quota */
      }
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [sb, router]);

  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => void reload(), 350);
  }, [reload]);

  // Session, chargement initial, temps réel, reprise réseau
  useEffect(() => {
    let alive = true;
    let channel: ReturnType<typeof sb.channel> | null = null;

    (async () => {
      const { data } = await sb.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) {
        router.replace("/login");
        return;
      }
      userRef.current = uid;
      try {
        const cached = localStorage.getItem(cacheKey(uid));
        if (cached && alive) setSnap((s) => s ?? JSON.parse(cached));
      } catch {
        /* cache illisible */
      }

      const queue = new OfflineQueue(makeRunner(sb), (_op, err) => setError(friendlyError(err)));
      queueRef.current = queue;
      queue.subscribe((n) => {
        setPendingSync(n);
        if (n === 0) scheduleReload();
      });

      // Votes expirés, retards et planning des 14 jours (côté base)
      if (navigator.onLine) await sb.rpc("refresh_household").then(() => {}, () => {});
      await queue.flush();
      await reload();

      channel = sb.channel(`coloc-${uid}`);
      for (const table of ["messages", "message_reactions", "events", "event_rsvps", "event_items", "task_assignments", "proofs", "proof_votes", "absences", "notifications", "profiles"]) {
        channel.on("postgres_changes", { event: "*", schema: "public", table }, scheduleReload);
      }
      channel.subscribe();
    })();

    const online = () => void queueRef.current?.flush();
    const visible = () => document.visibilityState === "visible" && scheduleReload();
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    const { data: authSub } = sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") router.replace("/login");
    });
    return () => {
      alive = false;
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
      authSub.subscription.unsubscribe();
      if (channel) void sb.removeChannel(channel);
    };
  }, [sb, router, reload, scheduleReload]);

  const scores = useMemo(() => (snap ? computeScores(snap.state, today) : []), [snap, today]);

  const value: StoreValue | null = useMemo(() => {
    if (!snap) return null;
    const me = snap.me;
    const hid = snap.householdId;
    const queue = () => queueRef.current!;
    const send = (kind: string, payload: Record<string, unknown>, blobs?: Record<string, Blob>) => {
      // Compté tout de suite : un rechargement (temps réel) ne doit pas effacer l'action avant son enregistrement
      inflight.current++;
      void queue()
        .enqueue(kind, payload, blobs)
        .catch((e) => setError(friendlyError(e)))
        .finally(() => inflight.current--);
    };
    /** Photo → Blob ; en cas d'échec on prévient au lieu de perdre la preuve en silence. */
    const photoBlob = (dataUrl: string) => {
      try {
        return dataUrlToBlob(dataUrl);
      } catch (e) {
        setError(friendlyError(e));
        return null;
      }
    };
    /** Applique tout de suite le changement à l'écran. */
    const local = (fn: (s: LiveSnapshot) => LiveSnapshot) => setSnap((s) => (s ? fn(s) : s));
    const setState = (fn: (st: HouseholdState) => HouseholdState) => local((s) => ({ ...s, state: fn(s.state) }));
    const setEvents = (fn: (e: CollocEvent[]) => CollocEvent[]) => local((s) => ({ ...s, events: fn(s.events) }));
    const nowIso = () => new Date().toISOString();

    return {
      ready: true,
      mode: "live",
      pendingSync,
      today,
      householdName: snap.householdName,
      inviteCode: snap.inviteCode,
      state: snap.state,
      proofs: snap.proofs,
      scores,
      me,
      notifications: snap.notifications,
      events: snap.events,
      messages: snap.messages,
      signOut: () => void sb.auth.signOut(),

      sendMessage: (text) => {
        const body = text.trim().slice(0, 1000);
        if (!body) return;
        const id = crypto.randomUUID();
        const msg: ChatMessage = { id, authorId: me, text: body, createdAt: Date.now(), reactions: {}, pending: true };
        local((s) => ({ ...s, messages: [...s.messages, msg] }));
        send("insert", { table: "messages", values: { id, household_id: hid, author_id: me, body } });
      },
      react: (messageId, emoji) => {
        const m = snap.messages.find((x) => x.id === messageId);
        const mine = m?.reactions[emoji]?.includes(me);
        local((s) => ({
          ...s,
          messages: s.messages.map((x) => {
            if (x.id !== messageId) return x;
            const list = x.reactions[emoji] ?? [];
            const next = mine ? list.filter((i) => i !== me) : [...list, me];
            const reactions = { ...x.reactions, [emoji]: next };
            if (!next.length) delete reactions[emoji];
            return { ...x, reactions };
          }),
        }));
        if (mine) send("delete", { table: "message_reactions", match: { message_id: messageId, profile_id: me, emoji } });
        else send("insert", { table: "message_reactions", values: { message_id: messageId, profile_id: me, emoji } });
      },
      createEvent: (input) => {
        const id = crypto.randomUUID();
        const cleanupId = input.cleanup ? crypto.randomUUID() : null;
        const tone = (["ember", "night", "olive"] as const)[snap.events.length % 3];
        const items = input.items.map((l) => l.trim()).filter(Boolean).map((label) => ({ id: crypto.randomUUID(), label: label.slice(0, 60), memberId: null }));
        setEvents((evs) => [
          ...evs,
          { id, title: input.title.trim(), date: input.date, time: input.time, place: input.place.trim(), description: input.description.trim(), hostId: me, rsvps: { [me]: "yes" }, items, cleanupTaskId: cleanupId, tone, createdAt: Date.now() },
        ]);
        if (cleanupId) {
          send("insert", {
            table: "tasks",
            values: { id: cleanupId, household_id: hid, title: `Rangement · ${input.title.trim()}`.slice(0, 80), kind: "chore", points: CLEANUP_POINTS, one_off_date: addDays(input.date, 1), grace_days: 1 },
          });
        }
        send("insert", {
          table: "events",
          values: { id, household_id: hid, host_id: me, title: input.title.trim(), event_date: input.date, event_time: input.time, place: input.place.trim() || null, description: input.description.trim() || null, tone, cleanup_task_id: cleanupId },
        });
        if (items.length) send("insert", { table: "event_items", values: items.map((i) => ({ id: i.id, event_id: id, label: i.label })) });
        send("upsert", { table: "event_rsvps", values: { event_id: id, profile_id: me, answer: "yes" }, onConflict: "event_id,profile_id" });
        // Le rangement du lendemain est réparti par l'algorithme (côté base)
        if (cleanupId) send("rpc", { fn: "refresh_household", args: {} });
        return id;
      },
      rsvp: (eventId, r) => {
        setEvents((evs) => evs.map((e) => (e.id === eventId ? { ...e, rsvps: { ...e.rsvps, [me]: r } } : e)));
        send("upsert", { table: "event_rsvps", values: { event_id: eventId, profile_id: me, answer: r, updated_at: nowIso() }, onConflict: "event_id,profile_id" });
      },
      claimItem: (eventId, itemId) => {
        const it = snap.events.find((e) => e.id === eventId)?.items.find((i) => i.id === itemId);
        if (!it || (it.memberId && it.memberId !== me)) return;
        const next = it.memberId === me ? null : me;
        setEvents((evs) => evs.map((e) => (e.id !== eventId ? e : { ...e, items: e.items.map((i) => (i.id === itemId ? { ...i, memberId: next } : i)) })));
        // Condition sur l'état actuel : si quelqu'un l'a pris entre-temps, rien ne change
        send("update", { table: "event_items", values: { claimed_by: next }, match: { id: itemId, claimed_by: next ? null : me } });
      },
      addItem: (eventId, label) => {
        const l = label.trim().slice(0, 60);
        if (!l) return;
        const id = crypto.randomUUID();
        setEvents((evs) => evs.map((e) => (e.id === eventId ? { ...e, items: [...e.items, { id, label: l, memberId: null }] } : e)));
        send("insert", { table: "event_items", values: { id, event_id: eventId, label: l } });
      },
      setMe: () => {},
      submitProof: (assignmentId, photoUrl, takenAt) => {
        const proofId = crypto.randomUUID();
        const t = takenAt.toISOString();
        const photo = photoBlob(photoUrl);
        if (!photo) return;
        setState((st) => ({ ...st, assignments: st.assignments.map((a) => (a.id === assignmentId ? { ...a, status: "done", completedBy: me, completedAt: today, proofStatus: "pending" } : a)) }));
        local((s) => ({ ...s, proofs: [{ id: proofId, assignmentId, authorId: me, photoUrl, takenAt: t, deadline: takenAt.getTime() + 24 * 3600_000, votes: [], status: "pending" }, ...s.proofs] }));
        send("proof", { proofId, assignmentId, householdId: hid, authorId: me, takenAt: t, path: `${hid}/${proofId}.jpg` }, { photo });
      },
      submitBonus: (title, basePoints, photoUrl, takenAt) => {
        const assignmentId = crypto.randomUUID();
        const proofId = crypto.randomUUID();
        const t = takenAt.toISOString();
        const points = Math.round(basePoints * (1 + (snap.state.config?.bonusRate ?? 0.2)));
        const photo = photoBlob(photoUrl);
        if (!photo) return;
        const a: Assignment = { id: assignmentId, taskId: null, title, memberId: me, dueDate: today, points, status: "done", isBonus: true, completedBy: me, completedAt: today, proofStatus: "pending", assignedReason: "bonus" };
        setState((st) => ({ ...st, assignments: [...st.assignments, a] }));
        local((s) => ({ ...s, proofs: [{ id: proofId, assignmentId, authorId: me, photoUrl, takenAt: t, deadline: takenAt.getTime() + 24 * 3600_000, votes: [], status: "pending" }, ...s.proofs] }));
        send(
          "proof",
          {
            proofId,
            assignmentId,
            householdId: hid,
            authorId: me,
            takenAt: t,
            path: `${hid}/${proofId}.jpg`,
            bonus: { id: assignmentId, household_id: hid, title, assignee_id: me, due_date: today, points, is_bonus: true, assigned_reason: "bonus" },
          },
          { photo },
        );
      },
      vote: (proofId, v, extra) => {
        local((s) => ({
          ...s,
          proofs: s.proofs.map((p) =>
            p.id !== proofId ? p : { ...p, votes: [...p.votes.filter((x) => x.voterId !== me), { voterId: me, vote: v, comment: extra?.comment, photoUrl: extra?.photoUrl, photoTakenAt: extra?.photoTakenAt }] },
          ),
        }));
        const payload = { proofId, voterId: me, vote: v, comment: extra?.comment ?? null, path: `${hid}/contest-${crypto.randomUUID()}.jpg`, photoTakenAt: extra?.photoTakenAt ?? nowIso() };
        const photo = v === "contest" && extra?.photoUrl ? photoBlob(extra.photoUrl) : null;
        send("vote", payload, photo ? { photo } : undefined);
      },
      declareAbsence: (start, end, reason) => {
        // Validation et aperçu immédiats avec le moteur ; la base fait la même répartition
        const res = engineDeclareAbsence(snap.state, { id: crypto.randomUUID(), memberId: me, startDate: start, endDate: end, reason });
        setState((st) => ({ ...st, absences: res.absences, assignments: res.assignments }));
        send("rpc", { fn: "declare_absence", args: { p_start: start, p_end: end, p_reason: reason } });
        return res.notifications;
      },
      cancelAbsence: (id) => {
        setState((st) => ({ ...st, absences: st.absences.filter((a) => a.id !== id) }));
        send("rpc", { fn: "cancel_absence", args: { p_id: id } });
      },
      markNotificationsRead: () => {
        if (!snap.notifications.some((n) => !n.read)) return;
        local((s) => ({ ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
        send("update", { table: "notifications", values: { read_at: nowIso() }, match: { profile_id: me, read_at: null } });
      },
      resetDemo: () => {},
      previewLeave: () => {
        try {
          return computeLeave({ state: snap.state, events: snap.events }, me, today).preview;
        } catch {
          return null;
        }
      },
      leave: () => {
        // Action lourde et définitive : jamais en différé, il faut le réseau
        if (!navigator.onLine) {
          setError("Il faut être connecté pour quitter la coloc.");
          return;
        }
        void sb.rpc("leave_household").then(({ error: e }) => (e ? setError(friendlyError(e)) : router.replace("/onboarding")));
      },
      rejoin: () => {},
    };
  }, [snap, scores, today, pendingSync, sb, router]);

  if (!value) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-8 text-center text-muted">
        {error ? (
          <>
            <p className="text-[15px]">{error}</p>
            <button onClick={() => void reload()} className="h-11 rounded-full border border-border px-5 text-[14px] font-medium text-foreground">
              Réessayer
            </button>
          </>
        ) : (
          <div className="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        )}
      </div>
    );
  }

  return (
    <StoreContext.Provider value={value}>
      {children}
      {error && (
        <div role="alert" className="fixed inset-x-4 top-[calc(0.75rem+env(safe-area-inset-top))] z-[80] mx-auto flex max-w-md items-start gap-3 rounded-2xl bg-danger px-4 py-3 text-[13.5px] text-white shadow-lg">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} className="font-semibold" aria-label="Fermer le message">
            OK
          </button>
        </div>
      )}
    </StoreContext.Provider>
  );
}
