import { describe, expect, it } from "vitest";
import { OfflineQueue } from "../offlineQueue";
import { dataUrlToBlob, mapAssignment, mapEvent, mapMessage, mapNotification, mapProof, mapTask } from "./live";

describe("conversion Supabase → app", () => {
  it("tâche hebdo et tâche ponctuelle", () => {
    const base = { id: "t", title: "Verre", kind: "trash" as const, points: 8, trash_color: "green", grace_days: 0, active: true };
    expect(mapTask({ ...base, weekdays: [0], one_off_date: null }).schedule).toEqual({ type: "weekly", weekdays: [0] });
    expect(mapTask({ ...base, weekdays: [], one_off_date: "2026-12-12" }).schedule).toEqual({ type: "once", date: "2026-12-12" });
  });

  it("assignation : statut de preuve et date locale de réalisation", () => {
    const a = mapAssignment(
      {
        id: "a1", task_id: "t", title: "Verre", assignee_id: "u1", due_date: "2026-12-05", points: 8, status: "done", is_bonus: false,
        penalty_points: 0, completed_by: "u1", completed_at: "2026-12-05T10:00:00Z", assigned_reason: "lowest_score", previous_assignee_id: null,
      },
      new Map([["a1", "pending" as const]]),
    );
    expect(a).toMatchObject({ memberId: "u1", proofStatus: "pending", completedAt: "2026-12-05", assignedReason: "lowest_score" });
  });

  it("preuve avec contre-photo signée", () => {
    const p = mapProof(
      {
        id: "p", assignment_id: "a", author_id: "u1", photo_path: "h/p.jpg", taken_at: "2026-12-05T10:00:00Z", status: "pending",
        review_deadline: "2026-12-06T10:00:00Z", proof_votes: [{ voter_id: "u2", vote: "contest", comment: "Pas fait", photo_path: "h/c.jpg", photo_taken_at: "2026-12-05T11:00:00Z" }],
      },
      (path) => (path ? `https://signed/${path}` : ""),
    );
    expect(p.photoUrl).toBe("https://signed/h/p.jpg");
    expect(p.votes[0]).toMatchObject({ voterId: "u2", vote: "contest", photoUrl: "https://signed/h/c.jpg", comment: "Pas fait" });
    expect(p.deadline).toBe(Date.parse("2026-12-06T10:00:00Z"));
  });

  it("fête : réponses, objets triés, heure courte", () => {
    const e = mapEvent({
      id: "e", host_id: "u1", title: "Raclette", event_date: "2026-12-19", event_time: "20:00:00", place: null, description: null, tone: "night",
      cleanup_task_id: null, created_at: "2026-12-01T00:00:00Z",
      event_rsvps: [{ profile_id: "u1", answer: "yes" }, { profile_id: "u2", answer: "maybe" }],
      event_items: [{ id: "i2", label: "Vin", claimed_by: null, created_at: "2026-12-02T00:00:00Z" }, { id: "i1", label: "Fromage", claimed_by: "u2", created_at: "2026-12-01T00:00:00Z" }],
    });
    expect(e.time).toBe("20:00");
    expect(e.rsvps).toEqual({ u1: "yes", u2: "maybe" });
    expect(e.items.map((i) => i.label)).toEqual(["Fromage", "Vin"]);
    expect(e.place).toBe("");
  });

  it("message : réactions regroupées par emoji, lien vers une preuve", () => {
    const m = mapMessage({
      id: "m", author_id: null, body: "Sam a validé", ref_kind: "proof", ref_id: "p", created_at: "2026-12-05T10:00:00Z",
      message_reactions: [{ profile_id: "u1", emoji: "🔥" }, { profile_id: "u2", emoji: "🔥" }, { profile_id: "u2", emoji: "👀" }],
    });
    expect(m.reactions).toEqual({ "🔥": ["u1", "u2"], "👀": ["u2"] });
    expect(m.ref).toEqual({ kind: "proof", id: "p" });
  });

  it("notifications lisibles", () => {
    const ctx = { name: (id: string) => (id === "u2" ? "Sam" : "?"), title: () => "Verre" };
    const n = (kind: string, payload: Record<string, unknown>) => mapNotification({ id: "n", kind, payload, read_at: null, created_at: "2026-12-05T10:00:00Z" }, "u1", ctx);
    expect(n("proof_contested", { by: "u2", has_photo: true, comment: "Bof" }).message).toBe("Sam conteste ta preuve avec une photo : « Bof »");
    expect(n("task_reassigned", { title: "Verre", due_date: "2026-12-06", reason: "member_left" }).message).toContain("départ d'un coloc");
    expect(n("proof_rejected", { assignment_id: "a" }).message).toContain("« Verre »");
  });
});

describe("photo de preuve", () => {
  it("convertit la photo sans requête réseau (la CSP bloque fetch sur data:)", async () => {
    const fetchSpy = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error("fetch interdit");
    }) as typeof fetch;
    try {
      const blob = dataUrlToBlob(`data:image/jpeg;base64,${btoa("\xff\xd8\xff\xe0JPEG")}`);
      expect(blob.type).toBe("image/jpeg");
      expect(Array.from(new Uint8Array(await blob.arrayBuffer())).slice(0, 3)).toEqual([0xff, 0xd8, 0xff]);
    } finally {
      globalThis.fetch = fetchSpy;
    }
  });

  it("refuse une photo illisible au lieu de l'envoyer vide", () => {
    expect(() => dataUrlToBlob("pas une photo")).toThrow("Photo illisible");
  });
});

describe("file hors ligne", () => {
  const setOnline = (v: boolean) => Object.defineProperty(globalThis, "navigator", { value: { onLine: v }, configurable: true });

  it("garde les actions sans réseau puis les envoie dans l'ordre au retour", async () => {
    setOnline(false);
    const sent: string[] = [];
    const q = new OfflineQueue(async (op) => void sent.push(String(op.payload.n)));
    await q.enqueue("insert", { n: 1 });
    await q.enqueue("insert", { n: 2 });
    expect(sent).toEqual([]);
    expect(await q.count()).toBe(2);
    setOnline(true);
    await q.flush();
    expect(sent).toEqual(["1", "2"]);
    expect(await q.count()).toBe(0);
  });

  it("erreur réseau : on s'arrête et on garde l'ordre", async () => {
    setOnline(true);
    let fail = true;
    const sent: number[] = [];
    const q = new OfflineQueue(async (op) => {
      if (fail && op.payload.n === 1) throw new TypeError("Failed to fetch");
      sent.push(op.payload.n as number);
    });
    await q.enqueue("insert", { n: 1 });
    await q.enqueue("insert", { n: 2 });
    expect(sent).toEqual([]); // la 2 n'est pas passée devant la 1
    fail = false;
    await q.flush();
    expect(sent).toEqual([1, 2]);
  });

  it("erreur métier : l'action est retirée et signalée, les suivantes passent", async () => {
    setOnline(true);
    const dropped: unknown[] = [];
    const sent: number[] = [];
    const q = new OfflineQueue(
      async (op) => {
        if (op.payload.n === 1) throw Object.assign(new Error("new row violates row-level security policy"), { code: "42501" });
        sent.push(op.payload.n as number);
      },
      (_op, err) => dropped.push(err),
    );
    await q.enqueue("insert", { n: 1 });
    await q.enqueue("insert", { n: 2 });
    expect(dropped).toHaveLength(1);
    expect(sent).toEqual([2]);
  });
});
