"use client";

import { friendlyError } from "@/lib/utils";

import { KeyRound, Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

/**
 * Connexion par e-mail (Supabase Auth) : lien magique, valable quel que soit le navigateur qui l'ouvre.
 * Saisie d'un code à 6 chiffres en option : utile si le modèle d'e-mail Supabase contient {{ .Token }}
 * (SMTP personnalisé), par exemple pour se connecter directement dans l'app installée sur iPhone.
 */
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const next = typeof window !== "undefined" ? (new URLSearchParams(window.location.search).get("next") ?? "/onboarding") : "/onboarding";
  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}${next}` : undefined;

  if (!isSupabaseConfigured) {
    return (
      <Shell>
        <CardTitle>Mode démo</CardTitle>
        <CardDescription className="mt-1">
          Supabase n&apos;est pas configuré (fichier <code>.env.local</code>). Tu peux tester toute l&apos;app avec des données fictives.
        </CardDescription>
        <Button asChild className="mt-4 w-full">
          <Link href="/">Ouvrir la démo</Link>
        </Button>
      </Shell>
    );
  }

  const sendMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("sending");
    const { error } = await getSupabase()!.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
    if (error) {
      // Supabase n'envoie que quelques e-mails par heure sans serveur mail dédié
      setError(
        /rate limit|too many/i.test(error.message) ? "Trop d'e-mails envoyés pour l'instant. Utilise « Continuer avec Google », ou réessaie dans une heure." : friendlyError(error),
      );
      setState("error");
    } else setState("sent");
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = code.replace(/\D/g, "");
    if (token.length < 6) return;
    setVerifying(true);
    setCodeError("");
    const { error } = await getSupabase()!.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    if (error) {
      setCodeError(/expired|invalid/i.test(error.message) ? "Code incorrect ou expiré. Vérifie le dernier e-mail reçu, ou redemande un code." : friendlyError(error));
      setVerifying(false);
    } else router.replace(next);
  };

  const google = async () => {
    setGoogleLoading(true);
    const { error } = await getSupabase()!.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) {
      setError(friendlyError(error));
      setState("error");
      setGoogleLoading(false);
    }
  };

  return (
    <Shell>
      <CardTitle>Connexion</CardTitle>
      <CardDescription className="mt-1">Le plus simple : ton compte Google, en un geste.</CardDescription>
      <Button className="mt-4 h-12 w-full" onClick={google} disabled={googleLoading}>
        {googleLoading ? (
          <Loader2 className="animate-spin" />
        ) : (
          <span className="flex size-6 items-center justify-center rounded-full bg-white">
            <svg viewBox="0 0 24 24" aria-hidden className="size-4">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.1 14.7 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-1.7H12z"
              />
            </svg>
          </span>
        )}
        Continuer avec Google
      </Button>
      <div className="my-4 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" /> ou par e-mail <span className="h-px flex-1 bg-border" />
      </div>
      {state === "sent" ? (
        <div className="mt-4 space-y-3">
          <p className="rounded-xl bg-success/10 p-3 text-sm leading-relaxed text-success">
            📬 E-mail envoyé à {email}. Touche <b>le lien</b> qu&apos;il contient : tu seras connecté et ramené ici. Pense aux spams.
          </p>
          {!showCode ? (
            <button type="button" className="text-sm font-medium text-primary underline-offset-2 hover:underline" onClick={() => setShowCode(true)}>
              L&apos;e-mail contient un code ? Le saisir
            </button>
          ) : (
            <form onSubmit={verifyCode} className="space-y-3">
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="Code reçu par e-mail"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, "").slice(0, 12))}
                placeholder="123456"
                className="h-14 w-full rounded-xl border border-border bg-background px-4 text-center text-2xl font-semibold tracking-[0.4em] outline-none focus:ring-2 focus:ring-primary/40"
              />
              <Button type="submit" className="h-12 w-full" disabled={verifying || code.replace(/\D/g, "").length < 6}>
                {verifying ? <Loader2 className="animate-spin" /> : <KeyRound />} Valider le code
              </Button>
              {codeError && <p className="text-sm text-danger">{codeError}</p>}
            </form>
          )}
          <button
            type="button"
            className="text-sm font-medium text-primary underline-offset-2 hover:underline"
            onClick={() => {
              setState("idle");
              setCode("");
              setCodeError("");
              setShowCode(false);
            }}
          >
            Changer d&apos;e-mail ou renvoyer le lien
          </button>
        </div>
      ) : (
        <form onSubmit={sendMagicLink} className="mt-4 space-y-3">
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ton@email.fr"
            className="h-12 w-full rounded-xl border border-border bg-background px-4 outline-none focus:ring-2 focus:ring-primary/40"
          />
          <Button type="submit" variant="outline" className="h-12 w-full" disabled={state === "sending"}>
            {state === "sending" ? <Loader2 className="animate-spin" /> : <Mail />} Recevoir le lien
          </Button>
        </form>
      )}
      {state === "error" && <p className="mt-3 text-sm text-danger">{error}</p>}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4">
      <div className="mb-6 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon.svg" alt="" className="mx-auto size-16" />
        <h1 className="mt-3 text-2xl font-bold">Coloc</h1>
        <p className="text-sm text-muted">Les tâches, équitablement.</p>
      </div>
      <Card className="p-5">{children}</Card>
    </div>
  );
}
