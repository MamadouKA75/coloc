"use client";

/**
 * Installation de l'app sur l'écran d'accueil (PWA).
 *  - Android / Chrome / Edge : le navigateur fournit `beforeinstallprompt` → vraie boîte d'installation.
 *  - iPhone / iPad : pas d'API, on explique les 2 gestes dans Safari (Partager → Sur l'écran d'accueil).
 *  - Déjà installée (lancée depuis l'icône) : on n'affiche rien.
 * L'événement peut arriver avant l'affichage de l'écran : on l'écoute dès le chargement du module.
 */
import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallMode =
  | "installed" // déjà sur l'écran d'accueil
  | "prompt" // Android/Chrome : bouton qui ouvre la boîte d'installation
  | "ios-safari" // iPhone dans Safari : instructions
  | "ios-other" // iPhone dans Chrome/Firefox… : il faut passer par Safari
  | "unavailable"; // navigateur sans installation possible

let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // on garde la main : l'app propose l'installation au bon moment
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installedNow = true;
    emit();
  });
}

/** Détection pure (testée) à partir de l'agent utilisateur. */
export function detectInstallMode(env: { ua: string; standalone: boolean; hasPrompt: boolean; maxTouchPoints?: number; platform?: string }): InstallMode {
  if (env.standalone) return "installed";
  // iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile
  const ios = /iPhone|iPad|iPod/i.test(env.ua) || (env.platform === "MacIntel" && (env.maxTouchPoints ?? 0) > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(env.ua) ? "ios-other" : "ios-safari";
  if (env.hasPrompt) return "prompt";
  return "unavailable";
}

function currentMode(): InstallMode {
  if (typeof window === "undefined") return "unavailable";
  if (installedNow) return "installed";
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return detectInstallMode({ ua: navigator.userAgent, standalone, hasPrompt: !!deferred, maxTouchPoints: navigator.maxTouchPoints, platform: navigator.platform });
}

export function useInstall() {
  const [mode, setMode] = useState<InstallMode>("unavailable");
  useEffect(() => {
    const update = () => setMode(currentMode());
    update();
    listeners.add(update);
    return () => void listeners.delete(update);
  }, []);

  /** Ouvre la boîte d'installation du navigateur (Android). true si acceptée. */
  const install = async () => {
    if (!deferred) return false;
    const ev = deferred;
    deferred = null; // l'événement ne sert qu'une fois
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    if (outcome === "accepted") installedNow = true;
    emit();
    return outcome === "accepted";
  };

  return { mode, install };
}
