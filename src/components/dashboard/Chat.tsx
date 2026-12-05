"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, Camera, Flag, PartyPopper, Plane } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { REACTIONS, type ChatMessage } from "@/lib/social";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";

const GROUP_GAP_MS = 5 * 60_000;

function dayKey(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (dayKey(ts) === dayKey(now.getTime())) return "Aujourd'hui";
  if (dayKey(ts) === dayKey(y.getTime())) return "Hier";
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(d);
}

const time = (ts: number) => new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(new Date(ts));

/** Discussion de groupe : bulles groupées, réactions, messages système de l'app. */
export function Chat() {
  const { messages, me, state, sendMessage, react } = useStore();
  const [text, setText] = useState("");
  const [picker, setPicker] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const names = Object.fromEntries(state.members.map((m) => [m.id, m.name]));

  // Défile tout en bas : immédiatement, puis après l'animation d'entrée de l'onglet
  useLayoutEffect(() => {
    const behavior: ScrollBehavior = first.current ? "instant" : "smooth";
    const toBottom = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
    toBottom();
    const t = setTimeout(toBottom, first.current ? 320 : 60);
    first.current = false;
    return () => clearTimeout(t);
  }, [messages.length]);

  useEffect(() => {
    if (!picker) return;
    const close = () => setPicker(null);
    window.addEventListener("scroll", close, { passive: true });
    return () => window.removeEventListener("scroll", close);
  }, [picker]);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    sendMessage(text);
    setText("");
  };

  const sorted = [...messages].sort((a, b) => a.createdAt - b.createdAt);

  return (
    <div className="pb-[calc(150px+env(safe-area-inset-bottom))]">
      <ul className="space-y-0.5">
        {sorted.map((m, i) => {
          const prev = sorted[i - 1];
          const next = sorted[i + 1];
          const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
          const sameAsPrev = !newDay && prev && prev.authorId === m.authorId && m.createdAt - prev.createdAt < GROUP_GAP_MS;
          const sameAsNext = next && next.authorId === m.authorId && dayKey(next.createdAt) === dayKey(m.createdAt) && next.createdAt - m.createdAt < GROUP_GAP_MS;
          return (
            <li key={m.id}>
              {newDay && (
                <div className="my-5 flex items-center gap-3">
                  <span className="h-px flex-1 bg-border" />
                  <span className="eyebrow">{dayLabel(m.createdAt)}</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              )}
              {m.authorId === null ? (
                <SystemLine m={m} />
              ) : (
                <Bubble
                  m={m}
                  mine={m.authorId === me}
                  name={names[m.authorId] ?? "?"}
                  showName={!sameAsPrev && m.authorId !== me}
                  showAvatar={!sameAsNext && m.authorId !== me}
                  tail={!sameAsNext}
                  topGap={!sameAsPrev}
                  me={me}
                  pickerOpen={picker === m.id}
                  onTogglePicker={() => setPicker(picker === m.id ? null : m.id)}
                  onReact={(e) => {
                    react(m.id, e);
                    setPicker(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      <div ref={endRef} />

      {/* Zone de saisie, au-dessus de la navigation */}
      <form onSubmit={send} className="fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md px-4">
        <div className="flex items-end gap-2 rounded-[26px] border border-border bg-card/95 p-1.5 pl-4 shadow-[0_10px_30px_-12px_rgba(20,15,5,0.35)] backdrop-blur-xl">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(e);
              }
            }}
            rows={1}
            placeholder="Écrire à la coloc…"
            className="max-h-28 min-h-[40px] flex-1 resize-none bg-transparent py-2.5 text-[15px] outline-none placeholder:text-muted"
            aria-label="Message"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.9 }}
            disabled={!text.trim()}
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition disabled:bg-foreground/10 disabled:text-muted"
            aria-label="Envoyer"
          >
            <ArrowUp className="size-[18px]" strokeWidth={2.4} />
          </motion.button>
        </div>
      </form>
    </div>
  );
}

function SystemLine({ m }: { m: ChatMessage }) {
  const Icon = m.ref?.kind === "event" ? PartyPopper : m.text.includes(" conteste ") ? Flag : m.ref?.kind === "proof" ? Camera : Plane;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="my-3 flex justify-center">
      <span className="inline-flex max-w-[90%] items-center gap-2 rounded-2xl border border-dashed border-border px-3.5 py-1.5 text-[12px] leading-snug text-muted">
        <Icon className="size-3.5 shrink-0" />
        <span>{m.text}</span>
        <span className="shrink-0 opacity-60">{time(m.createdAt)}</span>
      </span>
    </motion.div>
  );
}

function Bubble({
  m,
  mine,
  name,
  showName,
  showAvatar,
  tail,
  topGap,
  me,
  pickerOpen,
  onTogglePicker,
  onReact,
}: {
  m: ChatMessage;
  mine: boolean;
  name: string;
  showName: boolean;
  showAvatar: boolean;
  tail: boolean;
  topGap: boolean;
  me: string;
  pickerOpen: boolean;
  onTogglePicker: () => void;
  onReact: (emoji: string) => void;
}) {
  const reactions = Object.entries(m.reactions).filter(([, ids]) => ids.length > 0);
  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", damping: 26, stiffness: 320 }}
      className={cn("flex items-end gap-2", mine ? "justify-end" : "justify-start", topGap && "mt-3")}
    >
      {!mine && <span className="w-7 shrink-0">{showAvatar && <Avatar id={m.authorId!} name={name} size="sm" />}</span>}
      <div className={cn("relative flex max-w-[78%] flex-col", mine ? "items-end" : "items-start")}>
        {showName && <span className="mb-1 ml-3 text-[11.5px] font-medium text-muted">{name}</span>}
        <button
          onClick={onTogglePicker}
          className={cn(
            "rounded-[20px] px-3.5 py-2 text-left text-[15px] leading-snug transition active:scale-[0.98]",
            mine ? "bg-ink text-ink-foreground" : "bg-card text-foreground ring-1 ring-border",
            tail && (mine ? "rounded-br-md" : "rounded-bl-md"),
          )}
        >
          {m.text}
          <span title={m.pending ? "Sera envoyé au retour du réseau" : undefined} className={cn("ml-2 inline-block translate-y-0.5 text-[10.5px]", mine ? "text-ink-foreground/45" : "text-muted")}>{m.pending ? "envoi…" : time(m.createdAt)}</span>
        </button>

        <AnimatePresence>
          {pickerOpen && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className={cn("absolute -top-11 z-10 flex gap-0.5 rounded-full border border-border bg-card p-1 shadow-lg", mine ? "right-0" : "left-0")}
            >
              {REACTIONS.map((e) => (
                <motion.button key={e} whileHover={{ scale: 1.25 }} whileTap={{ scale: 0.9 }} onClick={() => onReact(e)} className="flex size-8 items-center justify-center rounded-full text-[18px]">
                  {e}
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {reactions.length > 0 && (
          <div className={cn("-mt-1.5 flex gap-1", mine ? "mr-2" : "ml-2")}>
            {reactions.map(([e, ids]) => (
              <button
                key={e}
                onClick={() => onReact(e)}
                className={cn("flex items-center gap-1 rounded-full border bg-card px-1.5 py-0.5 text-[11px] tabular shadow-sm", ids.includes(me) ? "border-primary/50" : "border-border")}
              >
                <span className="text-[12px]">{e}</span>
                {ids.length > 1 && ids.length}
              </button>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
