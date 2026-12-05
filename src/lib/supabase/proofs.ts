"use client";

import { getSupabase } from "./client";

/**
 * Upload d'une preuve vers Supabase Storage (bucket privé 'proofs')
 * puis création de la ligne `proofs` et passage de la tâche en 'done'.
 * Le chemin <household_id>/<uuid>.jpg est imposé par les politiques RLS.
 */
export async function uploadProof(params: {
  householdId: string;
  assignmentId: string;
  blob: Blob;
  takenAt: Date;
}): Promise<{ proofId: string; signedUrl: string }> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase n'est pas configuré");

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Non connecté");

  const path = `${params.householdId}/${crypto.randomUUID()}.jpg`;
  const { error: upErr } = await supabase.storage.from("proofs").upload(path, params.blob, {
    contentType: "image/jpeg",
    cacheControl: "31536000",
    upsert: false,
  });
  if (upErr) throw upErr;

  const { data: proof, error: insErr } = await supabase
    .from("proofs")
    .insert({
      household_id: params.householdId,
      assignment_id: params.assignmentId,
      author_id: auth.user.id,
      photo_path: path,
      taken_at: params.takenAt.toISOString(),
    })
    .select("id")
    .single();
  if (insErr) {
    await supabase.storage.from("proofs").remove([path]); // pas de fichier orphelin
    throw insErr;
  }

  const { error: updErr } = await supabase
    .from("task_assignments")
    .update({ status: "done", completed_by: auth.user.id, completed_at: new Date().toISOString() })
    .eq("id", params.assignmentId);
  if (updErr) throw updErr;

  const { data: signed } = await supabase.storage.from("proofs").createSignedUrl(path, 60 * 60);
  return { proofId: proof.id, signedUrl: signed?.signedUrl ?? "" };
}

/**
 * Vote 👍 / 🚩 — la résolution (majorité) est faite par le trigger SQL.
 * Une contestation peut joindre une contre-photo, rangée dans le dossier de la coloc.
 */
export async function voteOnProof(
  proofId: string,
  vote: "approve" | "contest",
  opts: { comment?: string; householdId?: string; photo?: Blob; photoTakenAt?: Date } = {},
) {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase n'est pas configuré");
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Non connecté");

  let photoPath: string | null = null;
  if (vote === "contest" && opts.photo) {
    if (!opts.householdId) throw new Error("householdId requis pour la contre-photo");
    photoPath = `${opts.householdId}/contest-${crypto.randomUUID()}.jpg`;
    const { error: upErr } = await supabase.storage.from("proofs").upload(photoPath, opts.photo, { contentType: "image/jpeg", upsert: false });
    if (upErr) throw upErr;
  }

  const { error } = await supabase.from("proof_votes").upsert(
    {
      proof_id: proofId,
      voter_id: auth.user.id,
      vote,
      comment: opts.comment ?? null,
      photo_path: photoPath,
      photo_taken_at: photoPath ? (opts.photoTakenAt ?? new Date()).toISOString() : null,
    },
    { onConflict: "proof_id,voter_id" },
  );
  if (error) {
    if (photoPath) await supabase.storage.from("proofs").remove([photoPath]);
    throw error;
  }
}
