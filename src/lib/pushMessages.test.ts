import { describe, expect, it } from "vitest";
import { buildPushMessage } from "./pushMessages";

const lk = {
  name: (id: string) => ({ u1: "Alex", u2: "Sam", u3: "Léa" })[id] ?? "?",
  members: () => ["u1", "u2", "u3"],
  assignmentTitle: () => "Poubelle jaune",
};

describe("notifications push", () => {
  it("message de discussion : tout le monde sauf l'auteur", () => {
    const m = buildPushMessage("messages", { household_id: "h", author_id: "u2", body: "Raclette ce soir ?" }, lk)!;
    expect(m.to).toEqual(["u1", "u3"]);
    expect(m.title).toBe("Sam");
    expect(m.url).toBe("/?tab=chat");
  });

  it("messages automatiques : pas de push (évite le bruit)", () => {
    expect(buildPushMessage("messages", { household_id: "h", author_id: null, body: "Sam a validé…" }, lk)).toBeNull();
  });

  it("long message tronqué", () => {
    const m = buildPushMessage("messages", { household_id: "h", author_id: "u1", body: "x".repeat(300) }, lk)!;
    expect(m.body.length).toBe(138);
  });

  it("nouvelle fête : invités = les autres", () => {
    const m = buildPushMessage("events", { id: "e", household_id: "h", host_id: "u1", title: "Raclette", event_date: "2026-12-19", event_time: "20:00:00" }, lk)!;
    expect(m.to).toEqual(["u2", "u3"]);
    expect(m.title).toBe("Alex organise « Raclette »");
    expect(m.body).toContain("20:00");
  });

  it("notification personnelle : seul le destinataire", () => {
    const m = buildPushMessage("notifications", { profile_id: "u3", kind: "proof_contested", payload: { by: "u1", proof_id: "p", comment: "Bof" } }, lk)!;
    expect(m.to).toEqual(["u3"]);
    expect(m.body).toBe("Alex conteste ta preuve : « Bof »");
    expect(buildPushMessage("notifications", { profile_id: "u3", kind: "task_missed", payload: { assignment_id: "a" } }, lk)!.body).toContain("Poubelle jaune");
  });

  it("type inconnu : rien", () => {
    expect(buildPushMessage("notifications", { profile_id: "u3", kind: "autre", payload: {} }, lk)).toBeNull();
    expect(buildPushMessage("absences", {}, lk)).toBeNull();
  });
});
