"use client";

import { motion } from "framer-motion";
import { useState } from "react";
import { Card, SectionHeader } from "@/components/ui/card";
import { equityLabel, isMemberActive } from "@/lib/equityEngine";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";

const RANGE = 20; // l'axe va de 80 % à 120 %

/**
 * Jauge d'équité « écart à la moyenne » : la ligne centrale = 100 %.
 * À droite on en fait plus que sa part, à gauche moins.
 */
export function EquityGauge() {
  const { scores, state, me, today } = useStore();
  const [explain, setExplain] = useState(false);
  const active = scores.filter((s) => {
    const m = state.members.find((mm) => mm.id === s.memberId);
    return m && isMemberActive(m, today);
  });
  const sorted = [...active].sort((a, b) => b.equityPercent - a.equityPercent);

  return (
    <Card>
      <SectionHeader
        eyebrow="Pondéré par la présence"
        title="Qui en fait combien"
        action={
          <button onClick={() => setExplain((v) => !v)} aria-expanded={explain} className="-my-2 -mr-2 px-2 py-3 text-[12.5px] font-medium text-muted underline decoration-border underline-offset-4 hover:text-foreground">
            {explain ? "Fermer" : "Comment ?"}
          </button>
        }
      />
      {explain && (
        <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="mb-4 text-[13px] leading-relaxed text-muted">
          Chaque point compte rapporté au nombre de jours où tu étais là. Les absences ne pèsent pas : en rentrant, tu récupères les
          prochaines tâches jusqu&apos;à revenir à la moyenne. La ligne verticale, c&apos;est 100 %.
        </motion.p>
      )}

      <div className="relative">
        {/* Axe central */}
        <div className="absolute inset-y-0 left-[calc(50%+24px)] w-px -translate-x-1/2 bg-foreground/15" />
        <ul className="space-y-5">
          {sorted.map((s, i) => {
            const delta = Math.max(-RANGE, Math.min(RANGE, s.equityPercent - 100));
            const width = (Math.abs(delta) / RANGE) * 50; // % de la piste
            const label = equityLabel(s, active);
            const next = label === "Prochain sur la liste";
            return (
              <li key={s.memberId} className="flex items-center gap-3">
                <Avatar id={s.memberId} name={s.name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <p className="truncate text-[14px] font-medium">
                      {s.name}
                      {s.memberId === me && <span className="font-normal text-muted"> · toi</span>}
                    </p>
                    <p className="font-serif text-[22px] leading-none tabular">{s.equityPercent}%</p>
                  </div>
                  <div className="relative h-1.5 rounded-full bg-foreground/[0.06]">
                    <motion.div
                      className={cn("absolute top-0 h-full rounded-full", delta >= 0 ? "left-1/2 bg-foreground" : "right-1/2", delta < -10 ? "bg-danger" : delta < 0 && "bg-warning")}
                      initial={{ width: 0 }}
                      animate={{ width: `${width}%` }}
                      transition={{ type: "spring", damping: 20, stiffness: 90, delay: 0.1 + i * 0.07 }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11.5px] text-muted">
                    <span className={cn(next && "font-medium text-primary")}>{next ? "→ prochain sur la liste" : label.toLowerCase()}</span>
                    <span className="tabular">
                      {s.earnedPoints} pts · {s.presenceDays} j{s.usedAverageFallback && " · moyenne"}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
