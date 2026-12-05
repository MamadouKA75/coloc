"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { Card, SectionHeader } from "@/components/ui/card";
import { addDays, isAbsent } from "@/lib/equityEngine";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";
import { TaskIcon } from "./TaskIcon";

const WD = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];

/** Planning : bande des 7 jours + détail du jour sélectionné. */
export function Upcoming() {
  const { state, today, me } = useStore();
  const [selected, setSelected] = useState(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const name = (id: string | null | undefined) => state.members.find((m) => m.id === id)?.name ?? "—";

  const tasksOn = (d: string) =>
    state.assignments
      .filter((a) => a.taskId && a.dueDate === d && (a.status === "pending" || a.status === "skipped" || a.status === "done"))
      .sort((a, b) => b.points - a.points);

  const list = tasksOn(selected);

  return (
    <Card>
      <SectionHeader eyebrow="Planning" title="La semaine" />

      <div className="-mx-1 grid grid-cols-7 gap-1">
        {days.map((d) => {
          const n = tasksOn(d);
          const mineCount = n.filter((a) => a.memberId === me).length;
          const active = d === selected;
          const dt = new Date(`${d}T00:00:00Z`);
          return (
            <button
              key={d}
              onClick={() => setSelected(d)}
              aria-pressed={active}
              aria-label={`${new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(dt)} : ${n.length} tâche${n.length > 1 ? "s" : ""}${mineCount ? `, dont ${mineCount} pour toi` : ""}`}
              className={cn("relative flex flex-col items-center rounded-2xl py-2.5 transition-colors", active ? "text-ink-foreground" : "hover:bg-foreground/[0.04]")}
            >
              {active && <motion.span layoutId="day-pill" className="absolute inset-0 rounded-2xl bg-ink" transition={{ type: "spring", damping: 28, stiffness: 380 }} />}
              <span className={cn("relative text-[10px] font-semibold uppercase tracking-wider", active ? "text-ink-foreground/60" : "text-muted")}>
                {d === today ? "auj." : WD[dt.getUTCDay()]}
              </span>
              <span className="relative mt-0.5 font-serif text-[22px] leading-none">{dt.getUTCDate()}</span>
              <span className="relative mt-1.5 flex h-1 gap-0.5">
                {mineCount > 0 ? <span className="size-1 rounded-full bg-primary" /> : n.length > 0 ? <span className={cn("size-1 rounded-full", active ? "bg-ink-foreground/40" : "bg-foreground/25")} /> : null}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 min-h-[64px]">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.ul key={selected} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="divide-y divide-border">
            {list.length === 0 && <li className="py-5 text-center text-[13px] text-muted">Rien de prévu ce jour-là.</li>}
            {list.map((a) => {
              const away = a.memberId ? isAbsent(a.memberId, state.absences, a.dueDate) : false;
              return (
                <li key={a.id} className="flex items-center gap-3 py-3">
                  <TaskIcon taskId={a.taskId} />
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-[14px] font-medium", a.status === "done" && "text-muted line-through decoration-foreground/30")}>{a.title}</p>
                    <p className="text-[12px] text-muted">
                      {a.points} pts
                      {a.assignedReason === "absence_reassign" && <span className="text-warning"> · remplace {name(a.previousMemberId)}</span>}
                      {a.assignedReason === "missed_reassign" && <span className="text-danger"> · rattrapage</span>}
                      {a.status === "skipped" && " · personne n'est là"}
                      {a.status === "done" && " · fait"}
                    </p>
                  </div>
                  {a.memberId && !away ? (
                    <div className="flex items-center gap-2">
                      <span className={cn("text-[12px]", a.memberId === me ? "font-semibold text-primary" : "text-muted")}>{a.memberId === me ? "toi" : name(a.memberId)}</span>
                      <Avatar id={a.memberId} name={name(a.memberId)} size="sm" />
                    </div>
                  ) : (
                    <span className="rounded-full border border-dashed border-border px-2.5 py-1 text-[11px] text-muted">personne</span>
                  )}
                </li>
              );
            })}
          </motion.ul>
        </AnimatePresence>
      </div>
    </Card>
  );
}
