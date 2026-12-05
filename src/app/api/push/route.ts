/**
 * Envoi des notifications push.
 * Appelé par un « Database Webhook » Supabase (INSERT sur notifications, messages, events),
 * protégé par un secret partagé. Lit les abonnements avec la clé service (jamais exposée au client).
 */
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import { buildPushMessage } from "@/lib/pushMessages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameSecret(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(req: Request) {
  const { PUSH_WEBHOOK_SECRET, SUPABASE_SERVICE_ROLE_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!PUSH_WEBHOOK_SECRET || !SUPABASE_SERVICE_ROLE_KEY || !VAPID_PRIVATE_KEY || !publicKey || !url) {
    return Response.json({ error: "push_not_configured" }, { status: 503 });
  }
  if (!sameSecret(req.headers.get("x-webhook-secret") ?? "", PUSH_WEBHOOK_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { type?: string; table?: string; record?: Record<string, unknown> } | null;
  if (!body || body.type !== "INSERT" || !body.table || !body.record) return Response.json({ skipped: true });

  const sb = createClient(url, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const hid = String(body.record.household_id ?? "");
  const [{ data: profiles }, { data: assignment }] = await Promise.all([
    sb.from("profiles").select("id, display_name, left_at").eq("household_id", hid),
    body.record.payload && (body.record.payload as Record<string, unknown>).assignment_id
      ? sb.from("task_assignments").select("title").eq("id", String((body.record.payload as Record<string, unknown>).assignment_id)).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const msg = buildPushMessage(body.table, body.record, {
    name: (id) => profiles?.find((p) => p.id === id)?.display_name ?? "Quelqu'un",
    members: () => (profiles ?? []).filter((p) => !p.left_at || p.left_at >= today).map((p) => p.id),
    assignmentTitle: () => (assignment as { title?: string } | null)?.title ?? "une tâche",
  });
  if (!msg || msg.to.length === 0) return Response.json({ sent: 0 });

  const { data: subs } = await sb.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("profile_id", msg.to);
  webpush.setVapidDetails(VAPID_SUBJECT || "mailto:admin@example.com", publicKey, VAPID_PRIVATE_KEY);
  const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url, tag: msg.tag });

  let sent = 0;
  const expired: string[] = [];
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 24 * 3600, urgency: "normal" });
        sent++;
      } catch (e) {
        // Abonnement révoqué (appli désinstallée, permission retirée) : on nettoie
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) expired.push(s.id);
      }
    }),
  );
  if (expired.length) await sb.from("push_subscriptions").delete().in("id", expired);
  return Response.json({ sent, expired: expired.length });
}
