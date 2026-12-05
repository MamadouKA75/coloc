/**
 * Mode « live » : lecture de la coloc dans Supabase et conversion vers les types de l'app,
 * plus l'exécution des actions de la file hors ligne.
 * Les fonctions `map*` sont pures (testées dans live.test.ts).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Absence, AbsenceReason, Assignment, HouseholdState, Member, Task } from "../equityEngine";
import type { Proof, ProofVote } from "../mockData";
import type { QueuedOp } from "../offlineQueue";
import type { ChatMessage, CollocEvent, Rsvp } from "../social";
import type { AppNotification } from "../store";

// ---------------------------------------------------------------------------
// Lignes Supabase (sous-ensemble utilisé)
// ---------------------------------------------------------------------------
export interface ProfileRow { id: string; display_name: string; joined_at: string | null; left_at: string | null }
export interface TaskRow { id: string; title: string; kind: "trash" | "chore"; points: number; trash_color: string | null; weekdays: number[]; one_off_date: string | null; grace_days: number; active: boolean }
export interface AssignmentRow {
  id: string; task_id: string | null; title: string; assignee_id: string | null; due_date: string; points: number;
  status: Assignment["status"]; is_bonus: boolean; penalty_points: number; completed_by: string | null; completed_at: string | null;
  assigned_reason: string | null; previous_assignee_id: string | null;
}
export interface AbsenceRow { id: string; profile_id: string; start_date: string; end_date: string; reason: AbsenceReason }
export interface VoteRow { voter_id: string; vote: "approve" | "contest"; comment: string | null; photo_path: string | null; photo_taken_at: string | null }
export interface ProofRow { id: string; assignment_id: string; author_id: string; photo_path: string; taken_at: string; status: Proof["status"]; review_deadline: string; proof_votes?: VoteRow[] }
export interface EventRow {
  id: string; host_id: string; title: string; event_date: string; event_time: string; place: string | null; description: string | null;
  tone: CollocEvent["tone"]; cleanup_task_id: string | null; created_at: string;
  event_rsvps?: Array<{ profile_id: string; answer: Rsvp }>;
  event_items?: Array<{ id: string; label: string; claimed_by: string | null; created_at: string }>;
}
export interface MessageRow { id: string; author_id: string | null; body: string; ref_kind: "event" | "proof" | null; ref_id: string | null; created_at: string; message_reactions?: Array<{ profile_id: string; emoji: string }> }
export interface NotificationRow { id: string; kind: string; payload: Record<string, unknown>; read_at: string | null; created_at: string }

export interface LiveSnapshot {
  householdId: string;
  householdName: string;
  inviteCode: string;
  me: string;
  state: HouseholdState;
  proofs: Proof[];
  events: CollocEvent[];
  messages: ChatMessage[];
  notifications: AppNotification[];
}

// ---------------------------------------------------------------------------
// Conversion (pure)
// ---------------------------------------------------------------------------
/** Date locale (YYYY-MM-DD) d'un horodatage. */
export function localDate(ts: string): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const mapMember = (r: ProfileRow): Member => ({ id: r.id, name: r.display_name, joinedAt: r.joined_at!, leftAt: r.left_at });

export const mapTask = (r: TaskRow): Task => ({
  id: r.id,
  title: r.title,
  kind: r.kind,
  points: r.points,
  schedule: r.weekdays?.length ? { type: "weekly", weekdays: r.weekdays } : { type: "once", date: r.one_off_date! },
  graceDays: r.grace_days,
  trashColor: r.trash_color ?? undefined,
});

export function mapAssignment(r: AssignmentRow, proofStatus: Map<string, Proof["status"]>): Assignment {
  return {
    id: r.id,
    taskId: r.task_id,
    title: r.title,
    memberId: r.assignee_id,
    dueDate: r.due_date,
    points: r.points,
    status: r.status,
    isBonus: r.is_bonus,
    completedBy: r.completed_by,
    completedAt: r.completed_at ? localDate(r.completed_at) : null,
    proofStatus: proofStatus.get(r.id) ?? null,
    penaltyPoints: r.penalty_points,
    assignedReason: (r.assigned_reason ?? undefined) as Assignment["assignedReason"],
    previousMemberId: r.previous_assignee_id,
  };
}

export const mapAbsence = (r: AbsenceRow): Absence => ({ id: r.id, memberId: r.profile_id, startDate: r.start_date, endDate: r.end_date, reason: r.reason });

export function mapProof(r: ProofRow, url: (path: string | null) => string): Proof {
  return {
    id: r.id,
    assignmentId: r.assignment_id,
    authorId: r.author_id,
    photoUrl: url(r.photo_path),
    takenAt: r.taken_at,
    deadline: Date.parse(r.review_deadline),
    status: r.status,
    votes: (r.proof_votes ?? []).map(
      (v): ProofVote => ({
        voterId: v.voter_id,
        vote: v.vote,
        comment: v.comment ?? undefined,
        photoUrl: v.photo_path ? url(v.photo_path) : undefined,
        photoTakenAt: v.photo_taken_at ?? undefined,
      }),
    ),
  };
}

export function mapEvent(r: EventRow): CollocEvent {
  return {
    id: r.id,
    title: r.title,
    date: r.event_date,
    time: r.event_time.slice(0, 5),
    place: r.place ?? "",
    description: r.description ?? "",
    hostId: r.host_id,
    rsvps: Object.fromEntries((r.event_rsvps ?? []).map((x) => [x.profile_id, x.answer])),
    items: [...(r.event_items ?? [])].sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).map((i) => ({ id: i.id, label: i.label, memberId: i.claimed_by })),
    cleanupTaskId: r.cleanup_task_id,
    tone: r.tone,
    createdAt: Date.parse(r.created_at),
  };
}

export function mapMessage(r: MessageRow): ChatMessage {
  const reactions: Record<string, string[]> = {};
  for (const x of r.message_reactions ?? []) (reactions[x.emoji] ??= []).push(x.profile_id);
  return {
    id: r.id,
    authorId: r.author_id,
    text: r.body,
    createdAt: Date.parse(r.created_at),
    reactions,
    ref: r.ref_kind && r.ref_id ? { kind: r.ref_kind, id: r.ref_id } : undefined,
  };
}

const fmtDay = (iso: unknown) =>
  typeof iso === "string" ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "";

/** Notification de la base → texte lisible. */
export function mapNotification(r: NotificationRow, me: string, ctx: { name: (id: string) => string; title: (assignmentId: string) => string }): AppNotification {
  const p = r.payload ?? {};
  const assignmentId = String(p.assignment_id ?? "");
  let kind: AppNotification["kind"] = "task_reassigned";
  let message: string;
  switch (r.kind) {
    case "task_reassigned": {
      const why = p.reason === "member_left" ? "départ d'un coloc" : p.reason === "absence_reassign" ? "absence d'un coloc" : "réattribution";
      message = `« ${p.title ?? "Une tâche"} » ${fmtDay(p.due_date)} est pour toi (${why})`;
      break;
    }
    case "task_missed":
      kind = "task_missed";
      message = `« ${ctx.title(assignmentId)} » n'a pas été faite à temps : pénalité appliquée`;
      break;
    case "proof_contested":
      kind = "proof_contested";
      message = `${ctx.name(String(p.by ?? ""))} conteste ta preuve${p.has_photo ? " avec une photo" : ""}${p.comment ? ` : « ${p.comment} »` : ""}`;
      break;
    case "proof_rejected":
      kind = "proof_rejected";
      message = `Ta preuve pour « ${ctx.title(assignmentId)} » a été refusée par la coloc`;
      break;
    default:
      message = "Nouvelle activité dans la coloc";
  }
  return { id: r.id, memberId: me, kind, assignmentId, message, createdAt: Date.parse(r.created_at), read: !!r.read_at };
}

// ---------------------------------------------------------------------------
// Chargement
// ---------------------------------------------------------------------------
async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** null si l'utilisateur n'a pas (ou plus) de coloc. */
export async function loadSnapshot(sb: SupabaseClient, userId: string, today: string): Promise<LiveSnapshot | null> {
  const { data: meRow, error: meErr } = await sb.from("profiles").select("household_id, left_at").eq("id", userId).maybeSingle();
  if (meErr) throw meErr;
  if (!meRow?.household_id || (meRow.left_at && meRow.left_at < today)) return null;
  const hid: string = meRow.household_id;
  const since = new Date(Date.now() - 45 * 86400_000).toISOString();

  const [hh, profiles, tasks, assignments, absences, proofs, events, messages, notifs] = await Promise.all([
    sb.from("households").select("id, name, invite_code, bonus_rate, missed_penalty_rate").eq("id", hid).single(),
    sb.from("profiles").select("id, display_name, joined_at, left_at").eq("household_id", hid),
    sb.from("tasks").select("*").eq("household_id", hid),
    all<AssignmentRow>((f, t) => sb.from("task_assignments").select("*").eq("household_id", hid).order("due_date").range(f, t)),
    sb.from("absences").select("id, profile_id, start_date, end_date, reason").eq("household_id", hid),
    sb.from("proofs").select("*, proof_votes(*)").eq("household_id", hid).gte("created_at", since).order("created_at", { ascending: false }).limit(80),
    sb.from("events").select("*, event_rsvps(profile_id, answer), event_items(id, label, claimed_by, created_at)").eq("household_id", hid).gte("event_date", localDate(since)),
    sb.from("messages").select("*, message_reactions(profile_id, emoji)").eq("household_id", hid).order("created_at", { ascending: false }).limit(200),
    sb.from("notifications").select("id, kind, payload, read_at, created_at").order("created_at", { ascending: false }).limit(50),
  ]);
  for (const r of [hh, profiles, tasks, absences, proofs, events, messages, notifs]) if (r.error) throw r.error;

  // URLs signées (bucket privé) pour les photos et contre-photos
  const proofRows = (proofs.data ?? []) as ProofRow[];
  const paths = proofRows.flatMap((p) => [p.photo_path, ...(p.proof_votes ?? []).map((v) => v.photo_path)]).filter((x): x is string => !!x);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await sb.storage.from("proofs").createSignedUrls(paths, 6 * 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  const url = (p: string | null) => (p ? (urls.get(p) ?? "") : "");

  const proofStatus = new Map(proofRows.map((p) => [p.assignment_id, p.status]));
  const members = ((profiles.data ?? []) as ProfileRow[]).filter((p) => p.joined_at).map(mapMember);
  const mappedAssignments = assignments.map((a) => mapAssignment(a, proofStatus));
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "Quelqu'un";
  const title = (id: string) => mappedAssignments.find((a) => a.id === id)?.title ?? "une tâche";
  const h = hh.data!;

  return {
    householdId: hid,
    householdName: h.name,
    inviteCode: h.invite_code,
    me: userId,
    state: {
      members,
      tasks: ((tasks.data ?? []) as TaskRow[]).filter((t) => t.active).map(mapTask),
      assignments: mappedAssignments,
      absences: ((absences.data ?? []) as AbsenceRow[]).map(mapAbsence),
      config: { bonusRate: Number(h.bonus_rate), missedPenaltyRate: Number(h.missed_penalty_rate) },
    },
    proofs: proofRows.map((p) => mapProof(p, url)),
    events: ((events.data ?? []) as EventRow[]).map(mapEvent),
    messages: ((messages.data ?? []) as MessageRow[]).map(mapMessage).reverse(),
    notifications: ((notifs.data ?? []) as NotificationRow[]).map((n) => mapNotification(n, userId, { name, title })),
  };
}

// ---------------------------------------------------------------------------
// Exécution des actions (file hors ligne)
// ---------------------------------------------------------------------------
/** Doublon = l'action est déjà passée (renvoi après une coupure au mauvais moment). */
function ok(error: { code?: string; message?: string; statusCode?: string } | null) {
  if (!error) return;
  if (error.code === "23505" || /already exists|Duplicate/i.test(error.message ?? "")) return;
  throw error;
}

/**
 * Photo (data URL base64 du canvas) → Blob, sans fetch : la CSP n'autorise pas `data:` en connect-src,
 * un fetch("data:…") échouerait en production et la preuve ne partirait jamais.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  if (!dataUrl.startsWith("data:") || comma < 0) throw new Error("Photo illisible");
  const head = dataUrl.slice(5, comma);
  const mime = head.split(";")[0] || "image/jpeg";
  const body = dataUrl.slice(comma + 1);
  const bin = head.includes(";base64") ? atob(body) : decodeURIComponent(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function makeRunner(sb: SupabaseClient) {
  return async (op: QueuedOp) => {
    const p = op.payload as Record<string, never>;
    switch (op.kind) {
      case "insert":
        return ok((await sb.from(p.table).insert(p.values)).error);
      case "upsert":
        return ok((await sb.from(p.table).upsert(p.values, { onConflict: p.onConflict })).error);
      case "update": {
        let q = sb.from(p.table).update(p.values);
        for (const [k, v] of Object.entries(p.match as Record<string, unknown>)) q = v === null ? q.is(k, null) : q.eq(k, v as string);
        return ok((await q).error);
      }
      case "delete": {
        let q = sb.from(p.table).delete();
        for (const [k, v] of Object.entries(p.match as Record<string, unknown>)) q = q.eq(k, v as string);
        return ok((await q).error);
      }
      case "rpc":
        return ok((await sb.rpc(p.fn, p.args)).error);
      case "proof": {
        // Photo puis ligne `proofs` puis tâche faite. Chemin et id fixés à l'avance : renvoi sans doublon.
        const photo = op.blobs?.photo;
        if (!photo) throw new Error("photo manquante");
        ok((await sb.storage.from("proofs").upload(p.path, photo, { contentType: "image/jpeg", upsert: false })).error);
        if (p.bonus) ok((await sb.from("task_assignments").insert(p.bonus)).error);
        ok((await sb.from("proofs").insert({ id: p.proofId, household_id: p.householdId, assignment_id: p.assignmentId, author_id: p.authorId, photo_path: p.path, taken_at: p.takenAt })).error);
        return ok((await sb.from("task_assignments").update({ status: "done", completed_by: p.authorId, completed_at: p.takenAt }).eq("id", p.assignmentId)).error);
      }
      case "vote": {
        const photo = op.blobs?.photo;
        if (photo) ok((await sb.storage.from("proofs").upload(p.path, photo, { contentType: "image/jpeg", upsert: false })).error);
        return ok(
          (
            await sb.from("proof_votes").upsert(
              { proof_id: p.proofId, voter_id: p.voterId, vote: p.vote, comment: p.comment ?? null, photo_path: photo ? p.path : null, photo_taken_at: photo ? p.photoTakenAt : null },
              { onConflict: "proof_id,voter_id" },
            )
          ).error,
        );
      }
      default:
        throw new Error(`Action inconnue : ${op.kind}`);
    }
  };
}
