"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useInstall } from "@/lib/install";

const SNOOZE_KEY = "coloc-install-snooze";
const SNOOZE_DAYS = 14;

/**
 * Carte « Installer l'app » sur l'accueil (uniquement dans le navigateur, jamais une fois installée).
 * Android : ouvre la boîte d'installation. iPhone : montre les 2 gestes dans Safari.
 * « Plus tard » la cache 14 jours.
 */
export function InstallCard() {
  const { mode, install } = useInstall();
  const [snoozed, setSnoozed] = useState(true);
  const [howTo, setHowTo] = useState(false);

  useEffect(() => {
    try {
      const until = Number(localStorage.getItem(SNOOZE_KEY) ?? 0);
      setSnoozed(Date.now() < until);
    } catch {
      setSnoozed(false);
    }
  }, []);

  const visible = !snoozed && (mode === "prompt" || mode === "ios-safari" || mode === "ios-other");

  const later = () => {
    try {
      localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 86400_000));
    } catch {
      /* stockage indisponible */
    }
    setSnoozed(true);
  };

  return (
    <>
      <AnimatePresence initial={false}>
        {visible && (
          <motion.section
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
            aria-label="Installer l'app"
          >
            <div className="relative flex items-center gap-3.5 rounded-[22px] border border-primary/25 bg-primary/[0.07] p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-192.png" alt="" className="size-12 shrink-0 rounded-[13px] shadow-sm" />
              <div className="min-w-0 flex-1 pr-6">
                <p className="text-[14.5px] font-semibold leading-tight">Installe l&apos;app sur ton téléphone</p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-muted">Icône sur l&apos;écran d&apos;accueil, plein écran, notifications.</p>
                <Button
                  size="sm"
                  className="mt-2.5 h-9"
                  onClick={async () => {
                    if (mode === "prompt") await install();
                    else setHowTo(true);
                  }}
                >
                  <Download className="size-4" /> {mode === "prompt" ? "Installer" : "Comment faire"}
                </Button>
              </div>
              <button onClick={later} className="absolute right-1.5 top-1.5 flex size-10 items-center justify-center rounded-full text-muted hover:bg-foreground/5" aria-label="Plus tard">
                <X className="size-4" />
              </button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <Sheet open={howTo} onClose={() => setHowTo(false)} title="Ajouter à l'écran d'accueil" eyebrow="iPhone · iPad">
        {mode === "ios-other" ? (
          <p className="rounded-2xl bg-warning/15 p-3 text-[14px] leading-relaxed">
            Sur iPhone, l&apos;installation ne marche que depuis <b>Safari</b>. Copie le lien de cette page, ouvre-le dans Safari, puis suis les 2 étapes ci-dessous.
          </p>
        ) : null}
        <ol className="mt-4 space-y-4">
          <Step n={1} icon={<Share className="size-5" />}>
            Touche le bouton <b>Partager</b> en bas de Safari (le carré avec une flèche vers le haut).
          </Step>
          <Step n={2} icon={<SquarePlus className="size-5" />}>
            Fais défiler et choisis <b>« Sur l&apos;écran d&apos;accueil »</b>, puis <b>Ajouter</b>.
          </Step>
        </ol>
        <p className="mt-5 text-[13px] leading-relaxed text-muted">
          Ouvre ensuite Coloc depuis sa nouvelle icône : c&apos;est là que les notifications fonctionnent.
        </p>
        <Button className="mt-5 w-full" variant="secondary" onClick={() => setHowTo(false)}>
          Compris
        </Button>
      </Sheet>
    </>
  );
}

function Step({ n, icon, children }: { n: number; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-foreground/[0.06] text-primary">{icon}</span>
      <span className="pt-0.5 text-[14.5px] leading-relaxed">
        <span className="eyebrow block">Étape {n}</span>
        {children}
      </span>
    </li>
  );
}
