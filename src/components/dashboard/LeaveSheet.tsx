"use client";

import { motion } from "framer-motion";
import { ArrowRight, DoorOpen, Gift, PartyPopper } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";

const VERDICT = {
  plus: { tone: "text-success", line: (p: number) => `Tu pars à ${p} % : tu en as fait plus que ta part. La coloc te doit une bière.` },
  juste: { tone: "text-foreground", line: (p: number) => `Tu pars à ${p} % : pile ta part. Départ propre.` },
  moins: { tone: "text-warning", line: (p: number) => `Tu pars à ${p} % : un peu en dessous de ta part. Rien de grave, mais tes colocs le verront.` },
  court: { tone: "text-muted", line: () => "Séjour trop court pour un bilan : moins d'une semaine de présence." },
} as const;

const fmtDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Quitter la coloc : bilan d'équité, tâches redistribuées (calculées par l'algorithme),
 * fêtes à venir libérées, puis confirmation en deux temps.
 */
export function LeaveSheet({ open, onClose, onLeft }: { open: boolean; onClose: () => void; onLeft: (msg: string) => void }) {
  const store = useStore();
  const { state, me } = store;
  const [confirming, setConfirming] = useState(false);
  // Recalculé à chaque ouverture : l'aperçu correspond exactement à ce qui sera appliqué
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const preview = useMemo(() => (open ? store.previewLeave() : null), [open, me, state]);
  const name = (id: string | null) => (id ? (state.members.find((m) => m.id === id)?.name ?? "?") : "personne");
  const meName = name(me);

  const close = () => {
    setConfirming(false);
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title="Quitter la coloc" eyebrow="Départ">
      {!preview ? (
        <p className="text-[14px] text-muted">Impossible de calculer ton départ pour l&apos;instant.</p>
      ) : (
        <div className="space-y-6">
          {/* Bilan */}
          <section>
            <p className="eyebrow">Ton bilan</p>
            <div className="mt-2 flex items-end gap-3">
              <motion.span
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn("font-serif text-[64px] leading-[0.85] tabular", VERDICT[preview.verdict].tone)}
              >
                {preview.verdict === "court" ? (
                  "—"
                ) : (
                  <>
                    {preview.equityPercent}
                    <span className="text-[32px]">%</span>
                  </>
                )}
              </motion.span>
              <span className="pb-1 text-[12.5px] leading-snug text-muted">
                <span className="tabular">{preview.earnedPoints}</span> pts gagnés
                <br />
                <span className="tabular">{preview.presenceDays}</span> jour{preview.presenceDays > 1 ? "s" : ""} de présence
              </span>
            </div>
            <p className="mt-3 text-[14.5px] leading-relaxed">{VERDICT[preview.verdict].line(preview.equityPercent)}</p>
          </section>

          {/* Tâches */}
          <section>
            <p className="eyebrow">Tes tâches à venir</p>
            {preview.reassigned.length === 0 ? (
              <p className="mt-2 text-[13.5px] text-muted">Aucune : rien à redistribuer.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border border-y border-border">
                {preview.reassigned.map((r, i) => (
                  <motion.li
                    key={r.assignmentId}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.05 + i * 0.04 }}
                    className="flex items-center gap-3 py-2.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{r.title}</span>
                      <span className="text-[12px] text-muted">
                        {fmtDay(r.dueDate)} · <span className="tabular">{r.points} pts</span>
                      </span>
                    </span>
                    <ArrowRight className="size-4 shrink-0 text-muted" />
                    {r.toMemberId ? (
                      <span className="flex items-center gap-1.5 text-[13px] font-medium">
                        <Avatar id={r.toMemberId} name={name(r.toMemberId)} size="sm" />
                        {name(r.toMemberId)}
                      </span>
                    ) : (
                      <span className="text-[12.5px] text-muted">personne de présent</span>
                    )}
                  </motion.li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[12px] leading-relaxed text-muted">Répartition faite par l&apos;algorithme d&apos;équité, comme pour une absence.</p>
          </section>

          {/* Fêtes */}
          {(preview.releasedItems.length > 0 || preview.handedOver.length > 0) && (
            <section className="space-y-2">
              <p className="eyebrow">Fêtes à venir</p>
              {preview.handedOver.map((h) => (
                <p key={h.eventTitle} className="flex items-start gap-2 text-[13.5px]">
                  <PartyPopper className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    « {h.eventTitle} » sera organisée par <span className="font-medium">{name(h.toMemberId)}</span>
                  </span>
                </p>
              ))}
              {preview.releasedItems.map((it) => (
                <p key={it.eventTitle + it.label} className="flex items-start gap-2 text-[13.5px]">
                  <Gift className="mt-0.5 size-4 shrink-0 text-muted" />
                  <span>
                    {it.label} <span className="text-muted">({it.eventTitle})</span> redevient libre
                  </span>
                </p>
              ))}
            </section>
          )}

          {preview.lastOne ? (
            <p className="rounded-2xl bg-foreground/[0.05] p-3 text-[13px] text-muted">Tu es le dernier coloc : il n&apos;y a personne à qui transmettre la coloc.</p>
          ) : !confirming ? (
            <Button variant="outline" className="w-full border-danger/40 text-danger" onClick={() => setConfirming(true)}>
              <DoorOpen className="size-4" /> Quitter la coloc
            </Button>
          ) : (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
              <p className="text-center text-[13px] text-muted">Tu ne verras plus les tâches, preuves ni la discussion. Tu pourras revenir avec le code d&apos;invitation.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirming(false)}>
                  Annuler
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    const n = preview.reassigned.length;
                    store.leave();
                    close();
                    onLeft(`${meName} a quitté la coloc${n ? ` · ${n} tâche${n > 1 ? "s" : ""} redistribuée${n > 1 ? "s" : ""}` : ""}`);
                  }}
                >
                  Confirmer
                </Button>
              </div>
            </motion.div>
          )}
        </div>
      )}
    </Sheet>
  );
}
