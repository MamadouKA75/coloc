import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const dayFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function formatDay(iso: string, short = false) {
  const d = new Date(`${iso}T00:00:00Z`);
  return (short ? shortFmt : dayFmt).format(d);
}

export function relativeDay(iso: string, today: string) {
  const diff = Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return "Demain";
  if (diff === -1) return "Hier";
  if (diff > 1 && diff < 7) return formatDay(iso).split(" ")[0].replace(/^./, (c) => c.toUpperCase());
  return formatDay(iso, true);
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const FRIENDLY_ERRORS: Array<[RegExp, string]> = [
  [/invalid_invite/, "Ce code ou ce lien d'invitation n'est plus valide. Demande un nouveau code à un coloc."],
  [/already_in_household/, "Tu fais déjà partie d'une coloc. Quitte-la d'abord pour en rejoindre une autre."],
  [/not_authenticated|JWT|session/i, "Ta session a expiré. Reconnecte-toi."],
  [/not_in_household/, "Tu ne fais plus partie de cette coloc."],
  [/forbidden|permission|row-level security/i, "Tu n'as pas le droit de faire ça."],
  [/rate limit|too many/i, "Trop de tentatives. Attends une minute et réessaie."],
  [/invalid.*email|email.*invalid/i, "Cette adresse e-mail ne semble pas valide."],
  [/Failed to fetch|NetworkError|network/i, "Pas de connexion. Vérifie ton réseau et réessaie."],
];

/** Traduit une erreur technique (Supabase, réseau…) en message clair pour l'utilisateur. */
export function friendlyError(err: unknown): string {
  const raw = typeof err === "string" ? err : err instanceof Error ? err.message : ((err as { message?: string })?.message ?? "");
  for (const [re, msg] of FRIENDLY_ERRORS) if (re.test(raw)) return msg;
  return "Un problème est survenu. Réessaie dans un instant.";
}
