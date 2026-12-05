"use client";

import { friendlyError } from "@/lib/utils";

import { Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

/** Connexion : Magic Link par e-mail ou Google (Supabase Auth). */
export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  const next = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("next") ?? "/onboarding" : "/onboarding";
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
      setError(friendlyError(error));
      setState("error");
    } else setState("sent");
  };

  const google = () => getSupabase()!.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });

  return (
    <Shell>
      <CardTitle>Connexion</CardTitle>
      <CardDescription className="mt-1">Pas de mot de passe : on t&apos;envoie un lien magique.</CardDescription>
      {state === "sent" ? (
        <p className="mt-4 rounded-xl bg-success/10 p-3 text-sm text-success">📬 Lien envoyé à {email}. Ouvre-le sur ce téléphone.</p>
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
          <Button type="submit" className="h-12 w-full" disabled={state === "sending"}>
            {state === "sending" ? <Loader2 className="animate-spin" /> : <Mail />} Recevoir le lien
          </Button>
          {state === "error" && <p className="text-sm text-danger">{error}</p>}
        </form>
      )}
      <div className="my-4 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" /> ou <span className="h-px flex-1 bg-border" />
      </div>
      <Button variant="outline" className="h-12 w-full" onClick={google}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.1 14.7 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-1.7H12z" />
        </svg>
        Continuer avec Google
      </Button>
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
