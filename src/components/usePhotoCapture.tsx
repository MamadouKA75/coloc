"use client";

import { useCallback, useRef, useState } from "react";
import { type ProcessedPhoto, StalePhotoError, assertFreshPhoto, watermarkPhoto } from "@/lib/watermark";

export type CapturePhase = "idle" | "processing" | "preview" | "error";

/**
 * Capture photo partagée (preuve ET contestation) :
 * caméra arrière, refus des photos anciennes, filigrane horodaté, compression.
 * Retourne l'<input> caché à monter dans le composant.
 */
export function usePhotoCapture(opts: { memberName: string; taskTitle: string; kind: "proof" | "contest" }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<CapturePhase>("idle");
  const [photo, setPhoto] = useState<ProcessedPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setPhase("idle");
    setPhoto(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const open = useCallback(() => {
    if (inputRef.current) inputRef.current.value = "";
    inputRef.current?.click();
  }, []);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhase("processing");
    setError(null);
    try {
      assertFreshPhoto(file);
      const processed = await watermarkPhoto(file, { memberName: opts.memberName, taskTitle: opts.taskTitle, takenAt: new Date(), kind: opts.kind });
      setPhoto(processed);
      setPhase("preview");
    } catch (err) {
      setError(err instanceof StalePhotoError ? err.message : "Impossible de lire cette photo. Réessaie, ou prends-en une nouvelle.");
      setPhase("error");
    }
  }

  // capture="environment" : ouvre directement la caméra arrière sur mobile
  const input = <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />;

  return { input, open, reset, phase, photo, error, setError };
}
