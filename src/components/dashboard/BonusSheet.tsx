"use client";

import { ArrowRight } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { DEFAULT_CONFIG } from "@/lib/equityEngine";
import { useStore } from "@/lib/store";
import { TaskIcon } from "./TaskIcon";

/** Mode « J'ai pris de l'avance » : choix d'une tâche hors planning. */
export function BonusSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (t: { title: string; points: number }) => void }) {
  const { state } = useStore();
  const rate = state.config?.bonusRate ?? DEFAULT_CONFIG.bonusRate;
  const options = [
    { id: "t-yellow", title: "Vider la poubelle pleine", points: 10 },
    ...state.tasks.filter((t) => t.schedule.type === "weekly").map((t) => ({ id: t.id, title: t.title, points: t.points })),
  ];
  return (
    <Sheet open={open} onClose={onClose} title="Prendre de l'avance" eyebrow={`Bonus +${Math.round(rate * 100)} %`}>
      <p className="mb-5 text-[14px] leading-relaxed text-muted">
        Une tâche hors planning rapporte un bonus. Ton score monte, donc l&apos;algorithme t&apos;en confiera moins ensuite.
      </p>
      <ul className="divide-y divide-border border-y border-border">
        {options.map((o, i) => (
          <li key={`${o.id}-${i}`}>
            <button onClick={() => onPick({ title: o.title, points: o.points })} className="group flex w-full items-center gap-3 py-3.5 text-left">
              <TaskIcon taskId={o.id} size="sm" />
              <span className="flex-1 text-[14px] font-medium">{o.title}</span>
              <span className="font-serif text-[20px] tabular">+{Math.round(o.points * (1 + rate))}</span>
              <ArrowRight className="size-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground" />
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
