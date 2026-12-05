"use client";

import { motion } from "framer-motion";
import { Briefcase, CalendarDays, ChevronLeft, ChevronRight, Palmtree, Tent, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, SectionHeader } from "@/components/ui/card";
import { type AbsenceReason, type Notification, addDays, fromDayNumber, toDayNumber, weekday } from "@/lib/equityEngine";
import { useStore } from "@/lib/store";
import { cn, formatDay } from "@/lib/utils";
import { Avatar, memberHex } from "./Avatar";

const REASONS: Array<{ value: AbsenceReason; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { value: "vacances", label: "Vacances", Icon: Palmtree },
  { value: "week_end", label: "Week-end", Icon: Tent },
  { value: "deplacement", label: "Déplacement", Icon: Briefcase },
  { value: "autre", label: "Autre", Icon: CalendarDays },
];

/** Calendrier des absences : tap sur 2 dates pour sélectionner une plage. */
export function Absences() {
  const { state, me, today, declareAbsence, cancelAbsence } = useStore();
  const [month, setMonth] = useState(() => today.slice(0, 7)); // 'YYYY-MM'
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [reason, setReason] = useState<AbsenceReason>("vacances");
  const [result, setResult] = useState<Notification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toCancel, setToCancel] = useState<string | null>(null);

  const days = useMemo(() => {
    const first = `${month}-01`;
    const offset = (weekday(first) + 6) % 7; // semaine commençant lundi
    const [y, m] = month.split("-").map(Number);
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { offset, list: Array.from({ length: count }, (_, i) => fromDayNumber(toDayNumber(first) + i)) };
  }, [month]);

  const shiftMonth = (n: number) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  };

  const onDay = (d: string) => {
    if (d < today) return;
    setResult(null);
    setError(null);
    if (!start || end) {
      setStart(d);
      setEnd(null);
    } else if (d < start) {
      setStart(d);
    } else {
      setEnd(d);
    }
  };

  const inSel = (d: string) => start && (end ? d >= start && d <= end : d === start);
  const absentOn = (d: string) => state.absences.filter((a) => a.startDate <= d && d <= a.endDate);

  const submit = () => {
    if (!start) return;
    try {
      const notifs = declareAbsence(start, end ?? start, reason);
      setResult(notifs);
      setStart(null);
      setEnd(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const name = (id: string) => state.members.find((m) => m.id === id)?.name ?? "?";
  const mine = state.absences.filter((a) => a.memberId === me && a.endDate >= today).sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
  const others = state.absences.filter((a) => a.memberId !== me && a.endDate >= today);
  const monthLabel = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <Button variant="ghost" size="icon" onClick={() => shiftMonth(-1)} aria-label="Mois précédent">
            <ChevronLeft />
          </Button>
          <CardTitle className="capitalize">{monthLabel}</CardTitle>
          <Button variant="ghost" size="icon" onClick={() => shiftMonth(1)} aria-label="Mois suivant">
            <ChevronRight />
          </Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted">
          {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: days.offset }).map((_, i) => (
            <span key={`e${i}`} />
          ))}
          {days.list.map((d) => {
            const abs = absentOn(d);
            const past = d < today;
            return (
              <button
                key={d}
                onClick={() => onDay(d)}
                disabled={past}
                aria-pressed={!!inSel(d)}
                aria-label={`${formatDay(d, true)}${d === today ? ", aujourd'hui" : ""}${abs.length ? `, absent·e : ${abs.map((a) => name(a.memberId)).join(", ")}` : ""}`}
                className={cn(
                  "relative flex aspect-square flex-col items-center justify-center rounded-full font-serif text-[19px] transition",
                  past ? "text-muted/40" : "hover:bg-foreground/[0.06]",
                  d === today && !inSel(d) && "text-primary ring-1 ring-primary/40",
                  inSel(d) && "bg-ink text-ink-foreground hover:bg-ink",
                )}
              >
                {Number(d.slice(8))}
                <span className="absolute bottom-1 flex gap-0.5">
                  {abs.slice(0, 3).map((a) => (
                    <span key={a.id ?? a.memberId} className="size-1.5 rounded-full" style={{ backgroundColor: memberHex(a.memberId) }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        {!start && !result && (
          <p className="mt-3 flex items-center justify-center gap-2 rounded-2xl bg-foreground/[0.04] px-3 py-2.5 text-center text-[13px] text-muted">
            <CalendarDays className="size-4 shrink-0" /> Touche ton 1er jour d&apos;absence, puis le dernier.
          </p>
        )}

        {start && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-4 space-y-3 border-t border-border pt-4">
            <p className="text-sm">
              Absent·e du <b>{formatDay(start, true)}</b> au <b>{formatDay(end ?? start, true)}</b>
              {!end && <span className="text-muted"> — touche une 2e date pour une plage</span>}
            </p>
            <div className="grid grid-cols-4 gap-2">
              {REASONS.map((r) => (
                <button
                  key={r.value}
                  onClick={() => setReason(r.value)}
                  className={cn("flex flex-col items-center gap-1.5 rounded-2xl border p-2.5 text-[11.5px] font-medium transition", reason === r.value ? "border-ink bg-ink text-ink-foreground" : "border-border hover:bg-foreground/[0.04]")}
                >
                  <r.Icon className="size-[18px]" />
                  {r.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  setStart(null);
                  setEnd(null);
                }}
              >
                Annuler
              </Button>
              <Button variant="ink" size="lg" onClick={submit}>
                Déclarer l&apos;absence
              </Button>
            </div>
            <p className="text-center text-[12px] text-muted">Tes tâches sur cette période iront aux colocs présents, sans pénalité.</p>
          </motion.div>
        )}
        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        {result && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-2xl bg-success/10 p-4 text-[13px] leading-relaxed">
            <p className="font-serif text-[20px] text-success">Absence enregistrée.</p>
            {result.length === 0 ? (
              <p className="text-muted">Aucune de tes tâches n&apos;était prévue sur cette période.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {result.map((n, i) => (
                  <li key={i}>
                    → {n.kind === "no_one_present" ? "" : `${name(n.memberId)} : `}
                    {n.message}
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </Card>

      <Card>
        <SectionHeader eyebrow="Réattribution automatique" title="Mes absences" />
        {mine.length === 0 && <p className="text-sm text-muted">Aucune absence prévue. Sélectionne des dates dans le calendrier ci-dessus.</p>}
        <ul className="space-y-2">
          {mine.map((a) => (
            <li key={a.id} className="flex items-center gap-3 rounded-2xl bg-foreground/[0.04] p-2.5 pl-3 text-[14px]">
              {(() => {
                const R = REASONS.find((r) => r.value === a.reason) ?? REASONS[3];
                return (
                  <span className="flex size-9 items-center justify-center rounded-full bg-card">
                    <R.Icon className="size-4" />
                  </span>
                );
              })()}
              <span className="flex-1">
                {formatDay(a.startDate, true)} → {formatDay(a.endDate, true)}
              </span>
              {toCancel === a.id ? (
                <span className="flex items-center gap-1">
                  <button onClick={() => setToCancel(null)} className="h-9 rounded-full px-3 text-[12.5px] font-medium text-muted">
                    Garder
                  </button>
                  <button
                    onClick={() => {
                      if (a.id) cancelAbsence(a.id);
                      setToCancel(null);
                    }}
                    className="h-9 rounded-full bg-danger px-3 text-[12.5px] font-medium text-white"
                  >
                    Supprimer
                  </button>
                </span>
              ) : (
                <Button variant="ghost" size="icon" onClick={() => setToCancel(a.id ?? null)} aria-label={`Supprimer l'absence du ${formatDay(a.startDate, true)}`}>
                  <Trash2 className="text-danger" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {others.length > 0 && (
        <Card>
          <SectionHeader eyebrow="Qui sera où" title="Les autres" />
          <ul className="space-y-2">
            {others.map((a) => (
              <li key={a.id} className="flex items-center gap-3 text-sm">
                <Avatar id={a.memberId} name={name(a.memberId)} size="sm" />
                <span className="flex-1">
                  {name(a.memberId)} · {formatDay(a.startDate, true)} → {formatDay(addDays(a.endDate, 0), true)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
