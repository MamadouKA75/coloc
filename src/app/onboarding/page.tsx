"use client";

import { friendlyError } from "@/lib/utils";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

const DAYS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
const DEFAULT_TRASH = [
  { title: "Poubelle jaune", color: "yellow", weekday: 2, points: 10 },
  { title: "Poubelle noire", color: "black", weekday: 4, points: 10 },
  { title: "Verre", color: "green", weekday: 0, points: 8 },
];
const DEFAULT_CHORES = [
  { title: "Nettoyer la cuisine", weekday: 6, points: 25 },
  { title: "Salle de bain", weekday: 3, points: 30 },
  { title: "Aspirateur salon", weekday: 1, points: 15 },
];

/**
 * Onboarding : créer une coloc (+ jours de collecte) ou en rejoindre une
 * avec le code à 6 caractères. Appelle les RPC SQL create_household / join_household.
 */
export default function OnboardingPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"choose" | "create" | "join">("choose");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [trash, setTrash] = useState(DEFAULT_TRASH);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ code: string; token: string } | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) router.replace("/");
    else getSupabase()!.auth.getUser().then(({ data }) => !data.user && router.replace("/login"));
  }, [router]);

  const create = async () => {
    setBusy(true);
    setError("");
    const sb = getSupabase()!;
    const { data: h, error } = await sb.rpc("create_household", { p_name: name, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (error) {
      setError(friendlyError(error));
      setBusy(false);
      return;
    }
    const rows = [
      ...trash.map((t) => ({ household_id: h.id, title: t.title, kind: "trash", trash_color: t.color, points: t.points, weekdays: [t.weekday], due_time: "21:00", grace_days: 0 })),
      ...DEFAULT_CHORES.map((c) => ({ household_id: h.id, title: c.title, kind: "chore", points: c.points, weekdays: [c.weekday], due_time: "20:00", grace_days: 1 })),
    ];
    const { error: tErr } = await sb.from("tasks").insert(rows);
    if (tErr) setError(friendlyError(tErr));
    setCreated({ code: h.invite_code, token: h.invite_token });
    setBusy(false);
  };

  const join = async () => {
    setBusy(true);
    setError("");
    const { error } = await getSupabase()!.rpc("join_household", { p_code_or_token: code });
    if (error) setError(friendlyError(error));
    else router.replace("/");
    setBusy(false);
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
      {mode === "choose" && (
        <>
          <h1 className="text-2xl font-bold">Bienvenue 👋</h1>
          <Button size="lg" onClick={() => setMode("create")}>Créer une coloc</Button>
          <Button size="lg" variant="outline" onClick={() => setMode("join")}>J&apos;ai un code</Button>
        </>
      )}

      {mode === "join" && (
        <Card className="space-y-3 p-5">
          <CardTitle>Rejoindre une coloc</CardTitle>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
            placeholder="K7XQ2M"
            className="h-14 w-full rounded-xl border border-border bg-background text-center font-mono text-2xl tracking-[0.4em] outline-none focus:ring-2 focus:ring-primary/40"
          />
          <Button className="h-12 w-full" disabled={code.length !== 6 || busy} onClick={join}>
            {busy && <Loader2 className="animate-spin" />} Rejoindre
          </Button>
        </Card>
      )}

      {mode === "create" && !created && (
        <Card className="space-y-4 p-5">
          <CardTitle>Nouvelle coloc</CardTitle>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nom (ex : Coloc Belleville)"
            className="h-12 w-full rounded-xl border border-border bg-background px-4 outline-none focus:ring-2 focus:ring-primary/40"
          />
          <div>
            <CardDescription className="mb-2">Jours où sortir les poubelles (la veille au soir de la collecte)</CardDescription>
            {trash.map((t, i) => (
              <div key={t.title} className="mb-2 flex items-center gap-2">
                <span className="flex-1 text-sm">{t.title}</span>
                <select
                  value={t.weekday}
                  onChange={(e) => setTrash(trash.map((x, j) => (j === i ? { ...x, weekday: Number(e.target.value) } : x)))}
                  className="h-9 rounded-lg border border-border bg-background px-2 text-sm"
                >
                  {DAYS.map((d, n) => (
                    <option key={n} value={n}>{d}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <Button className="h-12 w-full" disabled={!name.trim() || busy} onClick={create}>
            {busy && <Loader2 className="animate-spin" />} Créer
          </Button>
        </Card>
      )}

      {created && (
        <Card className="space-y-3 p-5 text-center">
          <CardTitle>Coloc créée 🎉</CardTitle>
          <CardDescription>Partage ce code avec tes colocs :</CardDescription>
          <p className="font-mono text-3xl font-bold tracking-[0.3em]">{created.code}</p>
          <p className="break-all text-xs text-muted">{`${window.location.origin}/join/${created.token}`}</p>
          <Button className="w-full" onClick={() => router.replace("/")}>Continuer</Button>
        </Card>
      )}

      {error && <p className="text-center text-sm text-danger">{error}</p>}
    </div>
  );
}
