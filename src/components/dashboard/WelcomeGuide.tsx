"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CalendarOff, Camera, Scale } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";

const STEPS = [
  {
    Icon: Scale,
    title: "Les tâches se répartissent toutes seules",
    body: "Chaque tâche va au coloc qui en a fait le moins, rapporté à son temps de présence. Personne n'a à faire le planning, et personne n'est lésé.",
  },
  {
    Icon: Camera,
    title: "Une photo, et c'est validé",
    body: "Quand tu as fini, prends une photo depuis l'app : elle est datée et signée. Les autres ont 24 h pour la contester. Sans réaction, tu gagnes tes points.",
  },
  {
    Icon: CalendarOff,
    title: "Tu pars ? Déclare-le",
    body: "Indique tes absences dans l'onglet Absences : tes tâches passent automatiquement aux colocs présents, sans pénalité pour toi.",
  },
] as const;

export const WELCOME_KEY = "coloc-welcome-v1";

/** Guide de démarrage en 3 écrans (affiché à la première visite, rouvrable via « ? »). */
export function WelcomeGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;
  const S = STEPS[step];

  const close = () => {
    try {
      localStorage.setItem(WELCOME_KEY, "1");
    } catch {
      /* stockage indisponible */
    }
    setStep(0);
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title="Comment ça marche" eyebrow={`${step + 1} sur ${STEPS.length}`}>
      <div className="min-h-[210px]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }}>
            <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <S.Icon className="size-6" />
            </span>
            <h3 className="mt-4 font-serif text-[26px] leading-tight">{S.title}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{S.body}</p>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="mt-4 flex justify-center gap-1.5" aria-hidden>
        {STEPS.map((_, i) => (
          <span key={i} className={i === step ? "h-1.5 w-5 rounded-full bg-primary transition-all" : "size-1.5 rounded-full bg-foreground/20 transition-all"} />
        ))}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={step === 0 ? close : () => setStep(step - 1)}>
          {step === 0 ? "Passer" : "Retour"}
        </Button>
        <Button onClick={last ? close : () => setStep(step + 1)}>{last ? "C'est parti" : "Suivant"}</Button>
      </div>
    </Sheet>
  );
}
