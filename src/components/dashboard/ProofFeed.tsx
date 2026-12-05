"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Flag, ThumbsUp, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Proof, ProofVote } from "@/lib/mockData";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";
import { ContestSheet } from "./ContestSheet";
import { DuoPhotos, SinglePhoto } from "./DuoPhotos";

function timeLeft(deadline: number, now: number) {
  const ms = Math.max(0, deadline - now);
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
}

function ago(iso: string, now: number) {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} j`;
}

/** Anneau du temps restant pour voter (24 h). */
function Ring({ deadline, now }: { deadline: number; now: number }) {
  const left = Math.max(0, Math.min(1, (deadline - now) / (24 * 3600_000)));
  const c = 2 * Math.PI * 9;
  return (
    <svg viewBox="0 0 22 22" className="size-[22px] -rotate-90">
      <circle cx="11" cy="11" r="9" fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="2.5" />
      <circle cx="11" cy="11" r="9" fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - left)} />
    </svg>
  );
}

interface Viewer {
  title: string;
  shots: Array<{ url: string; label: string; tone: "proof" | "contest" }>;
}

/** Feed « Preuves » : 24 h pour valider ou contester (avec contre-photo en duo). */
export function ProofFeed() {
  const { proofs, state, me, vote } = useStore();
  const [now, setNow] = useState(() => Date.now());
  const [contesting, setContesting] = useState<Proof | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const name = (id: string) => state.members.find((m) => m.id === id)?.name ?? "?";
  const assignment = (id: string) => state.assignments.find((a) => a.id === id);
  const toReview = proofs.filter((p) => p.status === "pending" && p.authorId !== me && !p.votes.some((v) => v.voterId === me)).length;
  const meName = name(me);

  if (proofs.length === 0) return <p className="py-16 text-center font-serif text-[24px] text-muted">Aucune preuve pour l&apos;instant.</p>;

  return (
    <div className="space-y-5">
      {toReview > 0 && (
        <p className="text-[14px] text-muted">
          <span className="font-medium text-foreground">{toReview} preuve{toReview > 1 ? "s" : ""}</span> attend{toReview > 1 ? "ent" : ""} ton avis. Sans réaction en 24 h, c&apos;est validé.
        </p>
      )}
      {proofs.slice(0, 30).map((p, i) => {
        const a = assignment(p.assignmentId);
        const myVote = p.votes.find((v) => v.voterId === me)?.vote;
        const approvals = p.votes.filter((v) => v.vote === "approve").length;
        const contestVotes = p.votes.filter((v) => v.vote === "contest");
        const counter: ProofVote | undefined = [...contestVotes].reverse().find((v) => v.photoUrl);
        const comments = contestVotes.filter((v) => v.comment);
        const canVote = p.status === "pending" && p.authorId !== me && now < p.deadline;
        const authorName = p.authorId === me ? "Toi" : name(p.authorId);
        const shots: Viewer["shots"] = [
          { url: p.photoUrl, label: `Preuve · ${authorName}`, tone: "proof" },
          ...(counter?.photoUrl ? [{ url: counter.photoUrl, label: `Contestation · ${counter.voterId === me ? "toi" : name(counter.voterId)}`, tone: "contest" as const }] : []),
        ];

        return (
          <motion.article
            key={p.id}
            layout
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", damping: 26, stiffness: 240, delay: Math.min(i, 5) * 0.05 }}
            className={cn("overflow-hidden rounded-[26px] border bg-card", counter ? "border-danger/30" : "border-border")}
          >
            <header className="flex items-center gap-3 px-4 pb-3 pt-4">
              <Avatar id={p.authorId} name={name(p.authorId)} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px]">
                  <span className="font-semibold">{authorName}</span>
                  <span className="text-muted"> · {a?.title ?? "Tâche"}</span>
                </p>
                <p className="text-[12px] text-muted">
                  {ago(p.takenAt, now)} · <span className="tabular">+{a?.points ?? 0} pts</span>
                  {a?.isBonus && <span className="text-primary"> · bonus</span>}
                </p>
              </div>
              <StatusPill status={p.status} contested={!!counter || contestVotes.length > 0} />
            </header>

            {/* Photo seule, ou duo preuve / contestation */}
            <button onClick={() => setViewer({ title: a?.title ?? "Preuve", shots })} className="block w-full px-2 text-left" aria-label="Agrandir">
              {shots.length === 1 ? (
                <SinglePhoto url={p.photoUrl} alt={`Preuve : ${a?.title ?? ""}`} />
              ) : (
                <DuoPhotos shots={[shots[0], shots[1]]} />
              )}
            </button>

            {comments.length > 0 && (
              <ul className="mx-4 mt-3 space-y-1.5">
                {comments.map((c) => (
                  <li key={c.voterId} className="flex items-start gap-2 text-[13px] leading-snug">
                    <Flag className="mt-0.5 size-3.5 shrink-0 text-danger" />
                    <span>
                      <span className="font-medium">{c.voterId === me ? "Toi" : name(c.voterId)}</span>
                      <span className="text-muted"> — {c.comment}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <footer className="px-4 pb-4 pt-3">
              <div className="flex items-center gap-4 whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5 text-[13px] tabular text-muted">
                  <ThumbsUp className="size-4" strokeWidth={1.8} /> {approvals}
                </span>
                <span className={cn("inline-flex items-center gap-1.5 text-[13px] tabular", contestVotes.length ? "text-danger" : "text-muted")}>
                  <Flag className="size-4" strokeWidth={1.8} /> {contestVotes.length}
                </span>
                <span className="flex-1" />
                {p.status === "pending" && (
                  <span className="inline-flex items-center gap-1.5 text-[12px] tabular text-muted">
                    <Ring deadline={p.deadline} now={now} /> {timeLeft(p.deadline, now)}
                  </span>
                )}
                {p.authorId === me && p.status === "pending" && <span className="text-[12px] text-muted">· en vote</span>}
              </div>
              {canVote && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <VoteBtn active={myVote === "approve"} onClick={() => vote(p.id, "approve")} tone="good">
                    <ThumbsUp className="size-4" /> Validé
                  </VoteBtn>
                  <VoteBtn active={myVote === "contest"} onClick={() => setContesting(p)} tone="bad">
                    <Flag className="size-4" /> {myVote === "contest" ? "Contesté" : "Contester"}
                  </VoteBtn>
                </div>
              )}
            </footer>
          </motion.article>
        );
      })}

      <ContestSheet
        open={!!contesting}
        onClose={() => setContesting(null)}
        taskTitle={contesting ? (assignment(contesting.assignmentId)?.title ?? "Tâche") : ""}
        authorName={contesting ? name(contesting.authorId) : ""}
        originalUrl={contesting?.photoUrl ?? ""}
        memberName={meName}
        onSubmit={(c) => {
          if (contesting) vote(contesting.id, "contest", { comment: c.comment || undefined, photoUrl: c.photoUrl, photoTakenAt: c.takenAt?.toISOString() });
        }}
      />

      <PhotoViewer viewer={viewer} onClose={() => setViewer(null)} />
    </div>
  );
}

/** Plein écran : les photos l'une sous l'autre (ou seule). */
function PhotoViewer({ viewer, onClose }: { viewer: Viewer | null; onClose: () => void }) {
  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewer, onClose]);

  return (
    <AnimatePresence>
      {viewer && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[60] overflow-y-auto bg-[#0c0b09]/95 backdrop-blur" onClick={onClose}>
          <div className="mx-auto max-w-md px-4 pb-10 pt-[calc(1rem+env(safe-area-inset-top))]">
            <div className="mb-4 flex items-center justify-between text-white">
              <p className="font-serif text-[26px] leading-none">{viewer.title}</p>
              <button onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Fermer">
                <X className="size-5" />
              </button>
            </div>
            <div className="space-y-3">
              {viewer.shots.map((s, k) => (
                <motion.figure key={k} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: k * 0.08 }} onClick={(e) => e.stopPropagation()}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.url} alt={s.label} className={cn("w-full rounded-[18px]", s.tone === "contest" && "ring-2 ring-danger")} />
                  <figcaption className={cn("mt-2 text-[12px] font-semibold uppercase tracking-wider", s.tone === "contest" ? "text-[#f06352]" : "text-white/60")}>{s.label}</figcaption>
                </motion.figure>
              ))}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function VoteBtn({ active, onClick, tone, children }: { active: boolean; onClick: () => void; tone: "good" | "bad"; children: React.ReactNode }) {
  return (
    <motion.button
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center justify-center gap-2 rounded-full border px-3 text-[13.5px] font-medium transition-colors",
        active ? (tone === "good" ? "border-success bg-success text-white" : "border-danger bg-danger text-white") : "border-border hover:bg-foreground/[0.04]",
      )}
    >
      {children}
    </motion.button>
  );
}

function StatusPill({ status, contested }: { status: "pending" | "validated" | "rejected"; contested: boolean }) {
  const pendingContested = status === "pending" && contested;
  const cls = pendingContested
    ? "text-danger before:bg-danger"
    : { pending: "text-warning before:bg-warning", validated: "text-success before:bg-success", rejected: "text-danger before:bg-danger" }[status];
  const label = pendingContested ? "Contestée" : { pending: "En vote", validated: "Validée", rejected: "Refusée" }[status];
  return <span className={cn("inline-flex items-center gap-1.5 text-[11.5px] font-semibold before:size-1.5 before:rounded-full", cls)}>{label}</span>;
}
