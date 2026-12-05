/**
 * Quoi envoyer, et à qui, pour chaque nouvelle ligne de la base (webhook Supabase).
 * Fonction pure : testée dans pushMessages.test.ts.
 */
export interface PushMessage {
  to: string[]; // profils destinataires
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface PushLookup {
  name: (profileId: string) => string;
  /** Colocs actuels de la coloc. */
  members: (householdId: string) => string[];
  assignmentTitle: (assignmentId: string) => string;
}

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));

const day = (iso: unknown) =>
  typeof iso === "string" && iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "";

export function buildPushMessage(table: string, r: Row, lk: PushLookup): PushMessage | null {
  if (table === "notifications") {
    const p = (r.payload ?? {}) as Row;
    const to = [s(r.profile_id)];
    switch (r.kind) {
      case "task_reassigned":
        return { to, title: "Nouvelle tâche pour toi", body: `${s(p.title) || "Une tâche"}, ${day(p.due_date)}`, url: "/", tag: `task-${s(p.assignment_id)}` };
      case "task_missed":
        return { to, title: "Tâche manquée", body: `« ${lk.assignmentTitle(s(p.assignment_id))} » n'a pas été faite à temps.`, url: "/", tag: `missed-${s(p.assignment_id)}` };
      case "proof_contested":
        return { to, title: "Preuve contestée", body: `${lk.name(s(p.by))} conteste ta preuve${p.comment ? ` : « ${s(p.comment)} »` : "."}`, url: "/?tab=proofs", tag: `proof-${s(p.proof_id)}` };
      case "proof_rejected":
        return { to, title: "Preuve refusée", body: `La coloc a refusé ta preuve pour « ${lk.assignmentTitle(s(p.assignment_id))} ».`, url: "/?tab=proofs", tag: `proof-${s(p.proof_id)}` };
      default:
        return null;
    }
  }
  if (table === "messages") {
    // Les messages automatiques (preuve envoyée…) ne sonnent pas : seuls les vrais messages
    if (!r.author_id) return null;
    const to = lk.members(s(r.household_id)).filter((id) => id !== r.author_id);
    const body = s(r.body);
    return { to, title: lk.name(s(r.author_id)), body: body.length > 140 ? `${body.slice(0, 137)}…` : body, url: "/?tab=chat", tag: "chat" };
  }
  if (table === "events") {
    const to = lk.members(s(r.household_id)).filter((id) => id !== r.host_id);
    return { to, title: `${lk.name(s(r.host_id))} organise « ${s(r.title)} »`, body: `${day(r.event_date)} à ${s(r.event_time).slice(0, 5)}. Tu viens ?`, url: "/?tab=events", tag: `event-${s(r.id)}` };
  }
  return null;
}
