"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Bell, CalendarOff, Camera, Check, CircleHelp, Copy, DoorOpen, LogOut, Home, MessageCircle, PartyPopper, RotateCcw, Share2, Undo2, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { ProofCamera } from "@/components/ProofCamera";
import { Card, SectionHeader } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { type Assignment, isMemberActive } from "@/lib/equityEngine";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Absences } from "./Absences";
import { ActionCard } from "./ActionCard";
import { Avatar } from "./Avatar";
import { BonusSheet } from "./BonusSheet";
import { Chat } from "./Chat";
import { EquityGauge } from "./EquityGauge";
import { InstallCard } from "./InstallCard";
import { LeaveSheet } from "./LeaveSheet";
import { Events } from "./Events";
import { ProofFeed } from "./ProofFeed";
import { PushToggle } from "./PushToggle";
import { Upcoming } from "./Upcoming";
import { WELCOME_KEY, WelcomeGuide } from "./WelcomeGuide";

type Tab = "home" | "proofs" | "events" | "chat" | "absences";

const TABS: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }> = [
  { id: "home", label: "Accueil", icon: Home },
  { id: "proofs", label: "Preuves", icon: Camera },
  { id: "events", label: "Fêtes", icon: PartyPopper },
  { id: "chat", label: "Discussion", icon: MessageCircle },
  { id: "absences", label: "Absences", icon: CalendarOff },
];

const TITLES: Record<Exclude<Tab, "home">, { eyebrow: string; title: string }> = {
  proofs: { eyebrow: "24 h pour réagir", title: "Preuves" },
  events: { eyebrow: "Vie de coloc", title: "Fêtes" },
  chat: { eyebrow: "Toute la coloc", title: "Discussion" },
  absences: { eyebrow: "Calendrier", title: "Absences" },
};

export function Dashboard() {
  const store = useStore();
  const { state, me, householdName, inviteCode, notifications, proofs, events, messages, today } = store;
  // Ouverture depuis une notification push : /?tab=chat, /?tab=proofs…
  const [tab, setTab] = useState<Tab>(() => {
    const t = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null;
    return t && TABS.some((x) => x.id === t) ? (t as Tab) : "home";
  });
  const [cameraFor, setCameraFor] = useState<{ assignment?: Assignment; bonus?: { title: string; points: number } } | null>(null);
  const [bonusOpen, setBonusOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  // Guide affiché automatiquement à la toute première visite
  useEffect(() => {
    try {
      if (!localStorage.getItem(WELCOME_KEY)) setHelpOpen(true);
    } catch {
      /* stockage indisponible */
    }
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [chatSeenAt, setChatSeenAt] = useState(() => Date.now() - 3600_000);

  const meMember = state.members.find((m) => m.id === me)!;
  const live = store.mode === "live";
  const unread = notifications.filter((n) => !n.read).length;
  const pendingVotes = proofs.filter((p) => p.status === "pending" && p.authorId !== me && !p.votes.some((v) => v.voterId === me)).length;
  const unreadChat = tab === "chat" ? 0 : messages.filter((m) => m.authorId && m.authorId !== me && m.createdAt > chatSeenAt).length;
  const nextEvent = [...events].filter((e) => e.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1))[0];

  const go = (t: Tab) => {
    if (tab === "chat") setChatSeenAt(Date.now());
    if (t === "chat") setChatSeenAt(Date.now());
    setTab(t);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  };

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const onPhoto = (url: string, takenAt: Date) => {
    if (cameraFor?.assignment) {
      store.submitProof(cameraFor.assignment.id, url, takenAt);
      flash(`+${cameraFor.assignment.points} pts · en attente de validation`);
    } else if (cameraFor?.bonus) {
      store.submitBonus(cameraFor.bonus.title, cameraFor.bonus.points, url, takenAt);
      flash("Bonus enregistré");
    }
    go("proofs");
  };

  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Bonne nuit" : hour < 18 ? "Bonjour" : "Bonsoir";
  const dateLabel = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`));
  const inviteLink = typeof window !== "undefined" ? `${window.location.origin}/join/${inviteCode}` : "";

  return (
    <div className={cn("mx-auto min-h-dvh max-w-md overflow-x-clip", tab === "chat" ? "pb-0" : "pb-32")}>
      {/* En-tête */}
      <header className="sticky top-0 z-30 bg-background/85 px-5 pb-3 pt-[calc(0.9rem+env(safe-area-inset-top))] backdrop-blur-xl">
        <div className="flex items-center gap-3">
          {/* Nom de la coloc en entier (sur 2 lignes si besoin), date en dessous */}
          <p className="eyebrow min-w-0 flex-1 leading-[1.35]">
            <span className="line-clamp-2 break-words" title={householdName}>
              {householdName}
            </span>
            <span className="block font-medium normal-case tracking-normal text-[11.5px]">{dateLabel}</span>
          </p>
          <button
            onClick={() => {
              setNotifOpen(true);
              store.markNotificationsRead();
            }}
            className="relative -mr-1 flex size-11 items-center justify-center rounded-full text-foreground/80 transition hover:bg-foreground/5 hover:text-foreground"
            aria-label={unread > 0 ? `Notifications, ${unread} non lue${unread > 1 ? "s" : ""}` : "Notifications"}
          >
            <Bell className="size-[18px]" strokeWidth={1.8} />
            {unread > 0 && <span className="absolute right-2.5 top-2.5 size-2 rounded-full bg-primary ring-2 ring-background" />}
          </button>
          <button
            onClick={() => setHelpOpen(true)}
            className="-mr-1 flex size-11 items-center justify-center rounded-full text-foreground/80 transition hover:bg-foreground/5 hover:text-foreground"
            aria-label="Comment ça marche"
          >
            <CircleHelp className="size-[18px]" strokeWidth={1.8} />
          </button>
          <button onClick={() => setMembersOpen(true)} aria-label={`Profil de ${meMember.name} : changer de coloc ou quitter`} className="flex size-11 items-center justify-center rounded-full transition active:scale-95">
            <Avatar id={me} name={meMember.name} size="sm" />
          </button>
        </div>
        {store.pendingSync > 0 && (
          <p role="status" className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-2.5 py-1 text-[11.5px] font-medium text-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-warning" />
            {store.pendingSync} action{store.pendingSync > 1 ? "s" : ""} en attente d&apos;envoi
          </p>
        )}
        <AnimatePresence mode="wait" initial={false}>
          <motion.h1
            key={tab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="mt-1 font-serif text-[40px] leading-[1.02]"
          >
            {tab === "home" ? (
              <>
                {greeting}, <em className="text-primary">{meMember.name}</em>.
              </>
            ) : (
              TITLES[tab].title
            )}
          </motion.h1>
        </AnimatePresence>
      </header>

      <main className={cn("px-5", tab === "chat" ? "pt-1" : "pt-3")}>
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            {tab === "home" && (
              <>
                <ActionCard onTakeProof={(a) => setCameraFor({ assignment: a })} onBonus={() => setBonusOpen(true)} />
                <InstallCard />

                <div className="grid grid-cols-2 gap-3">
                  <Tile onClick={() => setBonusOpen(true)} eyebrow="Bonus +20 %" title="Prendre de l'avance" icon={<Zap className="size-4" />} />
                  {nextEvent ? (
                    <Tile
                      onClick={() => go("events")}
                      eyebrow={new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${nextEvent.date}T00:00:00Z`))}
                      title={nextEvent.title}
                      icon={<PartyPopper className="size-4" />}
                      accent
                    />
                  ) : (
                    <Tile onClick={() => go("events")} eyebrow="Rien de prévu" title="Organiser une fête" icon={<PartyPopper className="size-4" />} accent />
                  )}
                </div>

                <EquityGauge />
                <Upcoming />

                <Card>
                  <SectionHeader eyebrow="Inviter" title="Code de la coloc" />
                  <div className="flex gap-1.5">
                    {inviteCode.split("").map((c, i) => (
                      <span key={i} className="flex h-14 flex-1 items-center justify-center rounded-xl bg-foreground/[0.05] font-mono text-[22px] font-semibold">
                        {c}
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 text-[13px] leading-relaxed text-muted">Envoie ce code ou le lien à tes colocs : ils rejoignent la coloc en un clic.</p>
                  <button
                    onClick={async () => {
                      // Sur téléphone : feuille de partage native ; sinon copie dans le presse-papiers
                      if (navigator.share) {
                        try {
                          await navigator.share({ title: householdName, text: `Rejoins la coloc « ${householdName} » (code ${inviteCode})`, url: inviteLink });
                          return;
                        } catch (e) {
                          if ((e as Error).name === "AbortError") return;
                        }
                      }
                      try {
                        await navigator.clipboard.writeText(inviteLink);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      } catch {
                        flash(`Copie impossible : ${inviteLink}`);
                      }
                    }}
                    className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-border text-[13.5px] font-medium transition hover:bg-foreground/[0.04]"
                  >
                    {copied ? <Check className="size-4 text-success" /> : typeof navigator !== "undefined" && "share" in navigator ? <Share2 className="size-4" /> : <Copy className="size-4" />}
                    {copied ? "Lien copié" : typeof navigator !== "undefined" && "share" in navigator ? "Partager le lien d'invitation" : "Copier le lien d'invitation"}
                  </button>
                </Card>

                {live ? null : !confirmReset ? (
                  <button onClick={() => setConfirmReset(true)} className="mx-auto flex h-11 items-center gap-1.5 px-3 text-[12.5px] text-muted transition hover:text-foreground">
                    <RotateCcw className="size-3.5" /> Réinitialiser la démo
                  </button>
                ) : (
                  <div className="flex flex-col items-center gap-2 py-1" role="alert">
                    <p className="text-[13px] text-muted">Toutes les données de démo seront effacées.</p>
                    <div className="flex gap-2">
                      <button onClick={() => setConfirmReset(false)} className="h-10 rounded-full border border-border px-4 text-[13px] font-medium">
                        Annuler
                      </button>
                      <button
                        onClick={() => {
                          store.resetDemo();
                          setConfirmReset(false);
                          flash("Démo réinitialisée");
                        }}
                        className="h-10 rounded-full bg-danger px-4 text-[13px] font-medium text-white"
                      >
                        Tout effacer
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            {tab === "proofs" && <ProofFeed />}
            {tab === "events" && <Events />}
            {tab === "chat" && <Chat />}
            {tab === "absences" && <Absences />}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Navigation flottante */}
      <nav className="fixed inset-x-0 bottom-[calc(14px+env(safe-area-inset-bottom))] z-40 flex justify-center px-4">
        <div className="flex items-center gap-0.5 rounded-full bg-ink p-1.5 shadow-[0_18px_40px_-12px_rgba(20,15,5,0.55)]">
          {TABS.map((t) => {
            const active = tab === t.id;
            const badge = t.id === "proofs" ? pendingVotes : t.id === "chat" ? unreadChat : 0;
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                aria-label={badge > 0 ? `${t.label} (${badge} nouveau${badge > 1 ? "x" : ""})` : t.label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-[52px] w-[62px] flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-medium transition-colors",
                  active ? "text-primary-foreground" : "text-ink-foreground/60 hover:text-ink-foreground",
                )}
              >
                {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-primary" transition={{ type: "spring", damping: 30, stiffness: 400 }} />}
                <Icon className="relative size-[19px]" strokeWidth={active ? 2.1 : 1.8} />
                <span className="relative leading-none">{t.label === "Discussion" ? "Chat" : t.label}</span>
                {badge > 0 && !active && (
                  <span className="absolute right-2.5 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular text-primary-foreground">
                    {badge > 9 ? "9+" : badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16 }}
            role="status"
            aria-live="polite"
            className="fixed inset-x-0 bottom-28 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-2 rounded-full bg-ink px-5 py-3 text-[13px] font-medium text-ink-foreground shadow-xl"
          >
            <Check className="size-4 text-primary" /> {toast}
          </motion.div>
        )}
      </AnimatePresence>

      <ProofCamera
        open={!!cameraFor}
        onClose={() => setCameraFor(null)}
        taskTitle={cameraFor?.assignment?.title ?? cameraFor?.bonus?.title ?? ""}
        memberName={meMember.name}
        assignmentId={cameraFor?.assignment?.id}
        onDone={onPhoto}
      />

      <BonusSheet
        open={bonusOpen}
        onClose={() => setBonusOpen(false)}
        onPick={(t) => {
          setBonusOpen(false);
          setCameraFor({ bonus: t });
        }}
      />

      <Sheet open={notifOpen} onClose={() => setNotifOpen(false)} title="Notifications" eyebrow="Pour toi">
        {live && <PushToggle />}
        {notifications.length === 0 ? (
          <p className="py-8 text-center text-[14px] text-muted">Rien de neuf pour l&apos;instant.</p>
        ) : (
          <ul className="divide-y divide-border">
            {notifications.map((n) => (
              <li key={n.id} className="flex gap-3 py-3 text-[14px] leading-snug">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                {n.message}
              </li>
            ))}
          </ul>
        )}
      </Sheet>

      <WelcomeGuide open={helpOpen} onClose={() => setHelpOpen(false)} />

      <LeaveSheet open={leaveOpen} onClose={() => setLeaveOpen(false)} onLeft={flash} />

      <Sheet open={membersOpen} onClose={() => setMembersOpen(false)} title={live ? "Ma coloc" : "Voir en tant que…"} eyebrow={live ? householdName : "Mode démo"}>
        {!live && <p className="mb-4 text-[13px] leading-relaxed text-muted">Change de colocataire pour tester les votes, les absences, les RSVP et la discussion.</p>}
        <ul className="divide-y divide-border border-y border-border">
          {[...state.members]
            .sort((a, b) => Number(!isMemberActive(a, today)) - Number(!isMemberActive(b, today)))
            .map((m) => {
              const gone = !isMemberActive(m, today);
              const fmt = (x: string) => new Date(`${x}T00:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
              return (
                <li key={m.id} className="flex items-center gap-3 py-3">
                  <button
                    disabled={gone || live}
                    onClick={() => {
                      store.setMe(m.id);
                      setMembersOpen(false);
                    }}
                    className={cn("flex min-w-0 flex-1 items-center gap-3 text-left", gone && "opacity-45 grayscale")}
                  >
                    <Avatar id={m.id} name={m.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">{m.name}</span>
                      <span className="text-[12px] text-muted">{gone && m.leftAt ? `parti·e le ${fmt(m.leftAt)}` : `arrivé·e le ${fmt(m.joinedAt)}`}</span>
                    </span>
                    {m.id === me && <Check className="size-4 text-primary" />}
                  </button>
                  {gone && !live && (
                    <button
                      onClick={() => {
                        store.rejoin(m.id);
                        setMembersOpen(false);
                        flash(`${m.name} est de retour · repart de zéro`);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[12.5px] font-medium hover:bg-foreground/[0.04]"
                    >
                      <Undo2 className="size-3.5" /> Revenir
                    </button>
                  )}
                </li>
              );
            })}
        </ul>
        <button
          onClick={() => {
            setMembersOpen(false);
            setLeaveOpen(true);
          }}
          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-[13.5px] font-medium text-danger hover:bg-danger/[0.06]"
        >
          <DoorOpen className="size-4" /> Quitter la coloc{live ? "" : ` (${meMember.name})`}
        </button>
        {live && store.signOut && (
          <button onClick={store.signOut} className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-[13.5px] font-medium text-muted hover:bg-foreground/[0.04]">
            <LogOut className="size-4" /> Se déconnecter
          </button>
        )}
      </Sheet>
    </div>
  );
}

function Tile({ eyebrow, title, icon, onClick, accent }: { eyebrow: string; title: string; icon: React.ReactNode; onClick: () => void; accent?: boolean }) {
  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      onClick={onClick}
      className={cn(
        "group flex min-h-[124px] flex-col justify-between rounded-[22px] border p-4 text-left transition-colors",
        accent ? "border-primary/25 bg-primary/[0.08] hover:bg-primary/[0.12]" : "border-border bg-card hover:bg-foreground/[0.03]",
      )}
    >
      <span className="flex w-full items-center justify-between">
        <span className={cn("flex size-8 items-center justify-center rounded-full", accent ? "bg-primary text-primary-foreground" : "bg-foreground/[0.07]")}>{icon}</span>
        <ArrowUpRight className="size-4 text-muted transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
      </span>
      <span>
        <span className="eyebrow block">{eyebrow}</span>
        <span className="mt-1 block font-serif text-[21px] leading-[1.05]">{title}</span>
      </span>
    </motion.button>
  );
}
