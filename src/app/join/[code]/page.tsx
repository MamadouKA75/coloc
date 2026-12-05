"use client";

import { friendlyError } from "@/lib/utils";

import { Loader2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

/** Lien d'invitation : /join/<code ou jeton>. Connecte puis rejoint la coloc. */
export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isSupabaseConfigured) {
      router.replace("/");
      return;
    }
    const sb = getSupabase()!;
    sb.auth.getUser().then(async ({ data }) => {
      if (!data.user) {
        router.replace(`/login?next=${encodeURIComponent(`/join/${code}`)}`);
        return;
      }
      const { error } = await sb.rpc("join_household", { p_code_or_token: code });
      if (error) setError(friendlyError(error));
      else router.replace("/");
    });
  }, [code, router]);

  return (
    <div className="flex min-h-dvh items-center justify-center p-6 text-center">
      {error ? <p className="text-danger">{error}</p> : <Loader2 className="size-8 animate-spin text-primary" />}
    </div>
  );
}
