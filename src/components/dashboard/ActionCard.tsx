"use client";

import { motion } from "framer-motion";
import { ArrowUpRight, Camera, Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Assignment } from "@/lib/equityEngine";
import { isAbsent } from "@/lib/equityEngine";
import { useStore } from "@/lib/store";
import { TaskIcon } from "./TaskIcon";

const DEADLINE_HOUR = 21;

function useCountdown(active: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, [active]);
  const end = new Date(now);
  end.setHours(DEADLINE_HOUR, 0, 0, 0);
  const ms = end.getTime() - now.getTime();
  if (ms <= 0) return "Délai dépassé";
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")} restantes` : `${m} min restantes`;
}

/** Bloc « Action immédiate » en tête d'accueil. */
export function ActionCard({ onTakeProof, onBonus }: { onTakeProof: (a: Assignment) => void; onBonus: () => void }) {
  const { state, me, today } = useStore();
  const mine = state.assignments
    .filter((a) => a.memberId === me && a.status === "pending" && a.dueDate <= today)
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
  const away = isAbsent(me, state.absences, today);
  const task = mine[0];
  const countdown = useCountdown(!!task);

  if (away || !task) {
    return (
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", damping: 26, stiffness: 260 }}
        className="relative overflow-hidden rounded-[28px] border border-border bg-card p-6"
      >
        <Sun />
        <p className="eyebrow">{away ? "Tu es absent·e" : "Aujourd'hui"}</p>
        <h2 className="mt-3 max-w-[14ch] font-serif text-[44px] leading-[0.95]">
          {away ? (
            <>
              Bon <em>voyage</em>.
            </>
          ) : (
            <>
              Journée <em>libre</em>.
            </>
          )}
        </h2>
        <p className="mt-3 max-w-[30ch] text-[14px] leading-relaxed text-muted">
          {away ? "Tes tâches ont été confiées aux colocs présents. Rien ne t'attend au retour." : "Rien ne t'est attribué aujourd'hui. Tu peux prendre de l'avance pour alléger les prochains jours."}
        </p>
        {!away && (
          <button onClick={onBonus} className="group mt-5 inline-flex items-center gap-1.5 text-[14px] font-medium">
            <span className="border-b border-foreground/30 pb-0.5 transition group-hover:border-foreground">Prendre de l&apos;avance</span>
            <ArrowUpRight className="size-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </button>
        )}
      </motion.section>
    );
  }

  const late = task.dueDate < today;
  return (
    <motion.section
      layout
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", damping: 26, stiffness: 260 }}
      className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-ink-foreground"
    >
      {/* Grand chiffre en filigrane */}
      <span aria-hidden className="pointer-events-none absolute -right-3 -top-10 select-none font-serif text-[190px] leading-none text-ink-foreground/[0.06]">
        {task.points}
      </span>

      <div className="relative">
        <div className="flex items-center gap-2">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-70" />
            <span className="relative inline-flex size-2 rounded-full bg-primary" />
          </span>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-foreground/60">{late ? "En retard" : "À toi de jouer"}</p>
        </div>

        <h2 className="mt-4 max-w-[13ch] font-serif text-[46px] leading-[0.92]">{task.title}</h2>

        <div className="mt-5 flex items-center gap-3">
          <TaskIcon taskId={task.taskId} size="sm" className={task.taskId?.startsWith("t-") && !["t-yellow", "t-black", "t-glass"].includes(task.taskId) ? "bg-ink-foreground/10 text-ink-foreground" : ""} />
          <div className="text-[13px] leading-tight">
            <p className="font-semibold tabular">+{task.points} points</p>
            <p className="flex items-center gap-1 text-ink-foreground/60">
              <Clock className="size-3" /> {late ? "à rattraper aujourd'hui" : `avant ${DEADLINE_HOUR}:00 · ${countdown}`}
            </p>
          </div>
        </div>

        <Button size="lg" className="mt-6 w-full" onClick={() => onTakeProof(task)}>
          <Camera /> Prendre la photo preuve
        </Button>
        {mine.length > 1 && (
          <p className="mt-3 text-center text-[12px] text-ink-foreground/50">
            puis {mine.length - 1} autre{mine.length > 2 ? "s" : ""} tâche{mine.length > 2 ? "s" : ""} aujourd&apos;hui
          </p>
        )}
      </div>
    </motion.section>
  );
}

/** Petit soleil dessiné, rotation lente. */
function Sun() {
  return (
    <motion.svg
      aria-hidden
      viewBox="0 0 100 100"
      className="pointer-events-none absolute -right-6 -top-6 size-36 text-primary"
      animate={{ rotate: 360 }}
      transition={{ duration: 80, repeat: Infinity, ease: "linear" }}
    >
      <circle cx="50" cy="50" r="17" fill="currentColor" />
      {Array.from({ length: 12 }).map((_, i) => (
        <rect key={i} x="49" y="12" width="2" height="12" rx="1" fill="currentColor" transform={`rotate(${i * 30} 50 50)`} />
      ))}
    </motion.svg>
  );
}
