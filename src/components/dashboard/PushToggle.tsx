"use client";

import { BellOff, BellRing, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { type PushState, disablePush, enablePush, getPushState } from "@/lib/push";
import { friendlyError } from "@/lib/utils";

/** Activer / couper les notifications push sur cet appareil. */
export function PushToggle() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void getPushState().then(setState);
  }, []);

  if (!state || state === "unsupported") return null;

  if (state === "needs-install") {
    return (
      <p className="mb-4 flex items-start gap-2.5 rounded-2xl bg-foreground/[0.04] p-3 text-[13px] leading-relaxed text-muted">
        <Smartphone className="mt-0.5 size-4 shrink-0" />
        Pour recevoir les notifications sur iPhone, ajoute d&apos;abord l&apos;app à l&apos;écran d&apos;accueil (Partager → Sur l&apos;écran d&apos;accueil), puis ouvre-la depuis l&apos;icône.
      </p>
    );
  }

  const on = state === "on";
  const toggle = async () => {
    setBusy(true);
    setError("");
    try {
      setState(on ? await disablePush() : await enablePush());
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 rounded-2xl border border-border p-3">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">{on ? <BellRing className="size-4" /> : <BellOff className="size-4" />}</span>
        <span className="min-w-0 flex-1 text-[13.5px] leading-snug">
          <span className="block font-medium">Notifications sur ce téléphone</span>
          <span className="text-muted">
            {state === "denied" ? "Bloquées : autorise-les dans les réglages du navigateur." : on ? "Activées : tâches, preuves, messages, fêtes." : "Sois prévenu même app fermée."}
          </span>
        </span>
        {state !== "denied" && (
          <button
            role="switch"
            aria-checked={on}
            aria-label="Notifications sur ce téléphone"
            disabled={busy}
            onClick={toggle}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-primary" : "bg-foreground/20"}`}
          >
            <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}
