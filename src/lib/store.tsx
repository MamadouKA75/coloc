"use client";

/**
 * Store de l'app (mode démo, 100 % local) : tout passe par equityEngine.ts.
 * En production, chaque action correspond à une écriture Supabase (cf. supabase/schema.sql
 * et src/lib/supabase/proofs.ts) ; la logique d'équité reste identique.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { isSupabaseConfigured } from "./supabase/client";
import { LiveStoreProvider } from "./liveStore";
import {
  type Absence,
  type AbsenceReason,
  type Assignment,
  type HouseholdState,
  type MemberScore,
  type Notification,
  type Task,
  addDays,
  cancelAbsence as engineCancelAbsence,
  completeAssignment,
  computeScores,
  createBonusAssignment,
  type DepartureSummary,
  declareAbsence as engineDeclareAbsence,
  leaveHousehold,
  rejoinHousehold,
  replanFrom,
  isMemberActive,
  planAssignments,
  processOverdue,
  resolveProof,
  todayISO,
} from "./equityEngine";
import { type DemoData, type Proof, buildDemoData } from "./mockData";
import { type ChatMessage, type CollocEvent, type Rsvp, buildSocialData } from "./social";

const STORAGE_KEY = "coloc-demo-v3";
export const CLEANUP_POINTS = 40;

export interface NewEventInput {
  title: string;
  date: string;
  time: string;
  place: string;
  description: string;
  items: string[];
  cleanup: boolean;
}
export const PLAN_HORIZON_DAYS = 14;

export interface AppNotification extends Omit<Notification, "kind"> {
  kind: Notification["kind"] | "proof_contested" | "proof_rejected";
  id: string;
  createdAt: number;
  read: boolean;
}

interface PersistedState extends DemoData {
  events: CollocEvent[];
  messages: ChatMessage[];
  currentMemberId: string;
  notifications: AppNotification[];
  seededFor: string;
}

export interface LeavePreview extends DepartureSummary {
  /** Objets « qui apporte quoi » libérés sur les fêtes à venir. */
  releasedItems: Array<{ eventTitle: string; label: string }>;
  /** Fêtes à venir qu'il organisait → nouvel organisateur. */
  handedOver: Array<{ eventTitle: string; toMemberId: string }>;
  /** Plus personne d'autre dans la coloc. */
  lastOne: boolean;
}

/** Calcule le départ complet : tâches (moteur d'équité) + fêtes à venir. */
export function computeLeave(d: Pick<PersistedState, "state" | "events">, memberId: string, today: string) {
  const res = leaveHousehold(d.state, memberId, today);
  const remaining = res.members.filter((m) => m.id !== memberId && isMemberActive(m, today));
  const heir = [...remaining].sort((a, b) => (a.joinedAt < b.joinedAt ? -1 : a.joinedAt > b.joinedAt ? 1 : a.id < b.id ? -1 : 1))[0];
  const releasedItems: LeavePreview["releasedItems"] = [];
  const handedOver: LeavePreview["handedOver"] = [];
  const events = d.events.map((e) => {
    if (e.date < today) return e; // l'historique ne bouge pas
    const items = e.items.map((it) => {
      if (it.memberId !== memberId) return it;
      releasedItems.push({ eventTitle: e.title, label: it.label });
      return { ...it, memberId: null };
    });
    const rsvps = { ...e.rsvps };
    delete rsvps[memberId];
    let hostId = e.hostId;
    if (hostId === memberId && heir) {
      hostId = heir.id;
      handedOver.push({ eventTitle: e.title, toMemberId: heir.id });
    }
    return { ...e, items, rsvps, hostId };
  });
  const preview: LeavePreview = { ...res.summary, releasedItems, handedOver, lastOne: remaining.length === 0 };
  return { res, events, preview, nextMe: heir?.id ?? null };
}

export interface StoreValue {
  ready: boolean;
  /** "demo" : données fictives locales ; "live" : Supabase (vrais colocs, temps réel). */
  mode: "demo" | "live";
  /** Actions faites hors ligne, en attente d'envoi. */
  pendingSync: number;
  /** Déconnexion (mode live). */
  signOut?: () => void;
  today: string;
  householdName: string;
  inviteCode: string;
  state: HouseholdState;
  proofs: Proof[];
  scores: MemberScore[];
  me: string;
  notifications: AppNotification[];
  events: CollocEvent[];
  messages: ChatMessage[];
  sendMessage: (text: string) => void;
  react: (messageId: string, emoji: string) => void;
  createEvent: (input: NewEventInput) => string;
  rsvp: (eventId: string, r: Rsvp) => void;
  claimItem: (eventId: string, itemId: string) => void;
  addItem: (eventId: string, label: string) => void;
  setMe: (id: string) => void;
  submitProof: (assignmentId: string, photoUrl: string, takenAt: Date) => void;
  submitBonus: (title: string, basePoints: number, photoUrl: string, takenAt: Date) => void;
  vote: (proofId: string, vote: "approve" | "contest", extra?: { comment?: string; photoUrl?: string; photoTakenAt?: string }) => void;
  declareAbsence: (start: string, end: string, reason: AbsenceReason) => Notification[];
  cancelAbsence: (id: string) => void;
  markNotificationsRead: () => void;
  resetDemo: () => void;
  /** Aperçu du départ du coloc courant (rien n'est modifié). null si impossible. */
  previewLeave: () => LeavePreview | null;
  /** Le coloc courant quitte la coloc. */
  leave: () => void;
  /** Retour d'un ancien coloc (repart de zéro). */
  rejoin: (memberId: string) => void;
}

export const StoreContext = createContext<StoreValue | null>(null);

function uid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
}

function toAppNotifications(list: Notification[]): AppNotification[] {
  const now = Date.now();
  return list.map((n) => ({ ...n, id: uid(), createdAt: now, read: false }));
}

/** Passe de maintenance : retards, preuves expirées, planification glissante. */
function maintain(p: PersistedState, today: string): PersistedState {
  let state = p.state;
  let notifications = p.notifications;

  // 1. Preuves dont les 24h sont écoulées
  const now = Date.now();
  let proofs = p.proofs;
  const expired = proofs.filter((pr) => pr.status === "pending" && now >= pr.deadline);
  for (const pr of expired) ({ state, proofs } = applyVoteOutcome(state, proofs, pr.id, today, true));

  // 2. Tâches non faites à temps
  const overdue = processOverdue(state, today);
  state = { ...state, assignments: overdue.assignments };
  notifications = [...toAppNotifications(overdue.notifications), ...notifications];

  // 3. Planning glissant
  state = { ...state, assignments: planAssignments(state, today, addDays(today, PLAN_HORIZON_DAYS)).assignments };

  return { ...p, state, proofs, notifications: notifications.slice(0, 50) };
}

function eligibleVoters(state: HouseholdState, authorId: string, today: string) {
  return state.members.filter((m) => m.id !== authorId && isMemberActive(m, today)).length;
}

function applyVoteOutcome(
  state: HouseholdState,
  proofs: Proof[],
  proofId: string,
  today: string,
  forceDeadline = false,
): { state: HouseholdState; proofs: Proof[] } {
  const proof = proofs.find((p) => p.id === proofId);
  if (!proof || proof.status !== "pending") return { state, proofs };
  const outcome = resolveProof(proof.votes, eligibleVoters(state, proof.authorId, today), forceDeadline || Date.now() >= proof.deadline);
  if (outcome === "pending") return { state, proofs };

  const assignments = state.assignments.map((a): Assignment => {
    if (a.id !== proof.assignmentId) return a;
    if (outcome === "validated") return { ...a, proofStatus: "validated" };
    // Contestée : 0 point. Bonus → annulé ; tâche planifiée → à refaire (ou ratée si la date est passée)
    if (a.isBonus) return { ...a, status: "cancelled", proofStatus: "rejected" };
    return a.dueDate >= today
      ? { ...a, status: "pending", proofStatus: "rejected", completedAt: null, completedBy: null }
      : { ...a, status: "done", proofStatus: "rejected" };
  });
  return {
    state: { ...state, assignments },
    proofs: proofs.map((p) => (p.id === proofId ? { ...p, status: outcome } : p)),
  };
}

function cleanupTask(ev: { id: string; title: string; date: string }): Task {
  return {
    id: `t-party-${ev.id}`,
    title: `Rangement · ${ev.title}`,
    kind: "chore",
    points: CLEANUP_POINTS,
    schedule: { type: "once", date: addDays(ev.date, 1) },
    graceDays: 1,
  };
}

function systemMessage(text: string, ref?: ChatMessage["ref"]): ChatMessage {
  return { id: `m-${uid()}`, authorId: null, text, createdAt: Date.now(), reactions: {}, ref };
}

function seed(today: string): PersistedState {
  const demo = buildDemoData(today);
  const social = buildSocialData(today);
  const party = social.events.find((e) => e.cleanupTaskId);
  const state = party ? { ...demo.state, tasks: [...demo.state.tasks, cleanupTask(party)] } : demo.state;
  // Utilisateur par défaut : celui qui a une tâche aujourd'hui (pour montrer la carte « À toi de jouer »)
  const todayTask = state.assignments.find((a) => a.dueDate === today && a.status === "pending" && a.memberId);
  return { ...demo, state, ...social, currentMemberId: todayTask?.memberId ?? "sam", notifications: [], seededFor: today };
}

/** Données Supabase si l'app est configurée (.env.local), sinon mode démo local. */
export function StoreProvider({ children }: { children: React.ReactNode }) {
  return isSupabaseConfigured ? <LiveStoreProvider>{children}</LiveStoreProvider> : <DemoStoreProvider>{children}</DemoStoreProvider>;
}

function DemoStoreProvider({ children }: { children: React.ReactNode }) {
  const [today, setToday] = useState(() => todayISO());
  const [data, setData] = useState<PersistedState | null>(null);

  // Chargement (localStorage) côté client uniquement
  useEffect(() => {
    let loaded: PersistedState | null = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) loaded = JSON.parse(raw);
    } catch {
      /* stockage indisponible : on repart des données fictives */
    }
    const t = todayISO();
    setToday(t);
    setData(maintain(loaded ?? seed(t), t));
  }, []);

  // Sauvegarde
  useEffect(() => {
    if (!data) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* quota dépassé (photos) : on garde l'état en mémoire */
    }
  }, [data]);

  // Maintenance toutes les minutes (changement de jour, expiration des votes)
  useEffect(() => {
    const id = setInterval(() => {
      const t = todayISO();
      setToday(t);
      setData((d) => (d ? maintain(d, t) : d));
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const update = useCallback((fn: (d: PersistedState) => PersistedState) => setData((d) => (d ? fn(d) : d)), []);

  const scores = useMemo(() => (data ? computeScores(data.state, today) : []), [data, today]);

  const value: StoreValue | null = useMemo(() => {
    if (!data) return null;
    const me = data.currentMemberId;
    return {
      ready: true,
      mode: "demo",
      pendingSync: 0,
      today,
      householdName: data.householdName,
      inviteCode: data.inviteCode,
      state: data.state,
      proofs: data.proofs,
      scores,
      me,
      notifications: data.notifications.filter((n) => n.memberId === me),
      events: data.events,
      messages: data.messages,
      sendMessage: (text) =>
        update((d) => {
          const t = text.trim();
          if (!t) return d;
          return { ...d, messages: [...d.messages, { id: `m-${uid()}`, authorId: d.currentMemberId, text: t.slice(0, 1000), createdAt: Date.now(), reactions: {} }] };
        }),
      react: (messageId, emoji) =>
        update((d) => ({
          ...d,
          messages: d.messages.map((m) => {
            if (m.id !== messageId) return m;
            const list = m.reactions[emoji] ?? [];
            const has = list.includes(d.currentMemberId);
            const next = has ? list.filter((x) => x !== d.currentMemberId) : [...list, d.currentMemberId];
            const reactions = { ...m.reactions, [emoji]: next };
            if (next.length === 0) delete reactions[emoji];
            return { ...m, reactions };
          }),
        })),
      createEvent: (input) => {
        const id = `ev-${uid()}`;
        update((d) => {
          const ev: CollocEvent = {
            id,
            title: input.title.trim(),
            date: input.date,
            time: input.time,
            place: input.place.trim(),
            description: input.description.trim(),
            hostId: d.currentMemberId,
            rsvps: { [d.currentMemberId]: "yes" },
            items: input.items.filter((x) => x.trim()).map((label) => ({ id: `i-${uid()}`, label: label.trim(), memberId: null })),
            cleanupTaskId: input.cleanup ? `t-party-${id}` : null,
            tone: (["ember", "night", "olive"] as const)[d.events.length % 3],
            createdAt: Date.now(),
          };
          const who = d.state.members.find((m) => m.id === d.currentMemberId)?.name ?? "Quelqu'un";
          let next: PersistedState = {
            ...d,
            events: [...d.events, ev],
            messages: [...d.messages, systemMessage(`${who} a créé l'événement « ${ev.title} »`, { kind: "event", id })],
          };
          if (input.cleanup) {
            // Le rangement du lendemain est une vraie tâche, répartie par l'algorithme d'équité
            next = maintain({ ...next, state: { ...next.state, tasks: [...next.state.tasks, cleanupTask(ev)] } }, today);
          }
          return next;
        });
        return id;
      },
      rsvp: (eventId, r) =>
        update((d) => ({
          ...d,
          events: d.events.map((e) => (e.id === eventId ? { ...e, rsvps: { ...e.rsvps, [d.currentMemberId]: r } } : e)),
        })),
      claimItem: (eventId, itemId) =>
        update((d) => ({
          ...d,
          events: d.events.map((e) =>
            e.id !== eventId
              ? e
              : {
                  ...e,
                  items: e.items.map((it) =>
                    it.id !== itemId ? it : { ...it, memberId: it.memberId === d.currentMemberId ? null : it.memberId ?? d.currentMemberId },
                  ),
                },
          ),
        })),
      addItem: (eventId, label) =>
        update((d) => ({
          ...d,
          events: d.events.map((e) =>
            e.id === eventId && label.trim() ? { ...e, items: [...e.items, { id: `i-${uid()}`, label: label.trim().slice(0, 60), memberId: null }] } : e,
          ),
        })),
      setMe: (id) => update((d) => ({ ...d, currentMemberId: id })),
      submitProof: (assignmentId, photoUrl, takenAt) =>
        update((d) => {
          const assignments = completeAssignment(d.state, assignmentId, d.currentMemberId, today);
          const proof: Proof = {
            id: `proof-${uid()}`,
            assignmentId,
            authorId: d.currentMemberId,
            photoUrl,
            takenAt: takenAt.toISOString(),
            deadline: takenAt.getTime() + 24 * 3600_000,
            votes: [],
            status: "pending",
          };
          const who = d.state.members.find((m) => m.id === d.currentMemberId)?.name ?? "Quelqu'un";
          const title = d.state.assignments.find((a) => a.id === assignmentId)?.title ?? "une tâche";
          let next = {
            ...d,
            state: { ...d.state, assignments },
            proofs: [proof, ...d.proofs],
            messages: [...d.messages, systemMessage(`${who} a validé « ${title} » avec une photo`, { kind: "proof", id: proof.id })],
          };
          // Coloc d'une personne → validée tout de suite
          const r = applyVoteOutcome(next.state, next.proofs, proof.id, today);
          next = { ...next, ...r };
          return next;
        }),
      submitBonus: (title, basePoints, photoUrl, takenAt) =>
        update((d) => {
          const bonus = createBonusAssignment(d.state, { title, basePoints, memberId: d.currentMemberId, on: today });
          const proof: Proof = {
            id: `proof-${uid()}`,
            assignmentId: bonus.id,
            authorId: d.currentMemberId,
            photoUrl,
            takenAt: takenAt.toISOString(),
            deadline: takenAt.getTime() + 24 * 3600_000,
            votes: [],
            status: "pending",
          };
          let state: HouseholdState = { ...d.state, assignments: [...d.state.assignments, bonus] };
          let proofs = [proof, ...d.proofs];
          ({ state, proofs } = applyVoteOutcome(state, proofs, proof.id, today));
          const who = d.state.members.find((m) => m.id === d.currentMemberId)?.name ?? "Quelqu'un";
          const messages = [...d.messages, systemMessage(`${who} a pris de l'avance : « ${title} » (+${bonus.points} pts)`, { kind: "proof", id: proof.id })];
          return { ...d, state, proofs, messages };
        }),
      vote: (proofId, v, extra) =>
        update((d) => {
          const proofs = d.proofs.map((p) => {
            if (p.id !== proofId || p.authorId === d.currentMemberId || p.status !== "pending") return p;
            const mine = v === "contest" ? { voterId: d.currentMemberId, vote: v, ...(extra ?? {}) } : { voterId: d.currentMemberId, vote: v };
            const votes = [...p.votes.filter((x) => x.voterId !== d.currentMemberId), mine];
            return { ...p, votes };
          });
          const proof = proofs.find((p) => p.id === proofId)!;
          const r = applyVoteOutcome(d.state, proofs, proofId, today);
          let notifications = d.notifications;
          if (v === "contest") {
            const voter = d.state.members.find((m) => m.id === d.currentMemberId)?.name ?? "Quelqu'un";
            notifications = [
              {
                id: uid(),
                createdAt: Date.now(),
                read: false,
                memberId: proof.authorId,
                kind: "task_reassigned",
                assignmentId: proof.assignmentId,
                message: `${voter} conteste ta preuve${extra?.photoUrl ? " avec une photo" : ""}${extra?.comment ? ` : « ${extra.comment} »` : ""}`,
              },
              ...notifications,
            ];
          }
          const title = d.state.assignments.find((a) => a.id === proof.assignmentId)?.title ?? "une tâche";
          const voterName = d.state.members.find((m) => m.id === d.currentMemberId)?.name ?? "Quelqu'un";
          const messages =
            v === "contest"
              ? [...d.messages, systemMessage(`${voterName} conteste « ${title} »${extra?.photoUrl ? " avec une contre-photo" : ""}`, { kind: "proof", id: proofId })]
              : d.messages;
          // Une tâche rejetée redevient à faire : on relance une passe de maintenance
          return maintain({ ...d, ...r, notifications, messages }, today);
        }),
      declareAbsence: (start, end, reason) => {
        // Calcul synchrone sur l'état courant (lève une erreur si l'absence est invalide)
        const absence: Absence = { id: `abs-${uid()}`, memberId: data.currentMemberId, startDate: start, endDate: end, reason };
        const res = engineDeclareAbsence(data.state, absence);
        const who = data.state.members.find((m) => m.id === data.currentMemberId)?.name ?? "Quelqu'un";
        const fmt = (x: string) => new Date(`${x}T00:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
        setData({
          ...data,
          state: { ...data.state, absences: res.absences, assignments: res.assignments },
          notifications: [...toAppNotifications(res.notifications), ...data.notifications].slice(0, 50),
          messages: [
            ...data.messages,
            systemMessage(
              `${who} sera absent·e du ${fmt(start)} au ${fmt(end)}` +
                (res.notifications.filter((n) => n.kind === "task_reassigned").length ? " · tâches redistribuées" : ""),
            ),
          ],
        });
        return res.notifications;
      },
      cancelAbsence: (id) =>
        update((d) => {
          const res = engineCancelAbsence(d.state, id);
          return {
            ...d,
            state: { ...d.state, absences: res.absences, assignments: res.assignments },
            notifications: [...toAppNotifications(res.notifications), ...d.notifications].slice(0, 50),
          };
        }),
      markNotificationsRead: () =>
        update((d) => ({ ...d, notifications: d.notifications.map((n) => (n.memberId === d.currentMemberId ? { ...n, read: true } : n)) })),
      previewLeave: () => {
        try {
          return computeLeave(data, data.currentMemberId, today).preview;
        } catch {
          return null;
        }
      },
      leave: () =>
        update((d) => {
          const { res, events, preview, nextMe } = computeLeave(d, d.currentMemberId, today);
          if (preview.lastOne || !nextMe) return d; // on ne vide pas la coloc de démo
          const who = d.state.members.find((m) => m.id === d.currentMemberId)?.name ?? "Quelqu'un";
          const n = preview.reassigned.length;
          return {
            ...d,
            state: { ...d.state, members: res.members, assignments: res.assignments },
            events,
            notifications: [...toAppNotifications(res.notifications), ...d.notifications].slice(0, 50),
            messages: [...d.messages, systemMessage(`${who} a quitté la coloc${n ? ` · ${n} tâche${n > 1 ? "s" : ""} redistribuée${n > 1 ? "s" : ""}` : ""}`)],
            currentMemberId: nextMe,
          };
        }),
      rejoin: (memberId) =>
        update((d) => {
          const m = d.state.members.find((x) => x.id === memberId);
          if (!m || isMemberActive(m, today)) return d;
          const members = rejoinHousehold(d.state, memberId, today);
          // Il reprend sa part dès demain : le planning déjà rempli est re-réparti
          const replanned = replanFrom({ ...d.state, members }, addDays(today, 1), addDays(today, PLAN_HORIZON_DAYS));
          const next: PersistedState = {
            ...d,
            state: { ...d.state, members, assignments: replanned.assignments },
            notifications: [...toAppNotifications(replanned.notifications), ...d.notifications].slice(0, 50),
            messages: [...d.messages, systemMessage(`${m.name} est de retour dans la coloc`)],
            currentMemberId: memberId,
          };
          return maintain(next, today);
        }),
      resetDemo: () => {
        const t = todayISO();
        setData(maintain(seed(t), t));
      },
    };
  }, [data, today, scores, update]);

  if (!value) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted">
        <div className="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore doit être utilisé dans <StoreProvider>");
  return ctx;
}
