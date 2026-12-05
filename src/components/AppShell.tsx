"use client";

import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
// Écoute « beforeinstallprompt » dès le chargement (sinon l'événement peut être perdu)
import "@/lib/install";

/**
 * Enveloppe client commune :
 *  - les animations Framer Motion respectent « réduire les animations » du système ;
 *  - un bandeau prévient quand on est hors ligne (la PWA reste utilisable).
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {offline && (
          <motion.div
            role="status"
            initial={{ y: -40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -40, opacity: 0 }}
            className="fixed inset-x-0 top-[calc(0.5rem+env(safe-area-inset-top))] z-[70] mx-auto flex w-fit items-center gap-2 rounded-full bg-ink px-4 py-2 text-[12.5px] font-medium text-ink-foreground shadow-lg"
          >
            <WifiOff className="size-3.5" /> Hors ligne · tes actions seront envoyées au retour du réseau
          </motion.div>
        )}
      </AnimatePresence>
      {children}
    </MotionConfig>
  );
}
