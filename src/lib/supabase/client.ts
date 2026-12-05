"use client";

import { type SupabaseClient, createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** true si les variables d'environnement Supabase sont renseignées (.env.local). */
export const isSupabaseConfigured = Boolean(url && anonKey);

let client: SupabaseClient | null = null;

/**
 * Client Supabase navigateur (singleton). null en mode démo.
 * Flux « implicit » pour le lien magique : le lien marche quel que soit le navigateur qui l'ouvre
 * (appli mail, WhatsApp…). Le flux PKCE exige le même navigateur que celui qui a demandé le lien,
 * ce qui cassait les invitations sur téléphone. L'app n'a aucun rendu serveur authentifié.
 */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(url!, anonKey!, {
      auth: { flowType: "implicit", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "coloc-auth" },
    });
  }
  return client;
}
