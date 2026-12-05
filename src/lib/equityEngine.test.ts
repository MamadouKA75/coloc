import { describe, expect, it } from "vitest";
import {
  type Assignment,
  type HouseholdState,
  type Member,
  type Task,
  cancelAbsence,
  completeAssignment,
  computeScores,
  countPresenceDays,
  createBonusAssignment,
  declareAbsence,
  isPresent,
  mergeRanges,
  occurrencesBetween,
  pickAssignee,
  planAssignments,
  processOverdue,
  reassignUnavailable,
  leaveHousehold,
  rejoinHousehold,
  replanFrom,
  resolveProof,
} from "./equityEngine";

const alex: Member = { id: "alex", name: "Alex", joinedAt: "2026-01-01" };
const sam: Member = { id: "sam", name: "Sam", joinedAt: "2026-01-01" };
const lea: Member = { id: "lea", name: "Léa", joinedAt: "2026-01-01" };

const trashYellow: Task = {
  id: "t-yellow",
  title: "Poubelle jaune",
  kind: "trash",
  points: 10,
  schedule: { type: "weekly", weekdays: [2] }, // mardi
};
const kitchen: Task = {
  id: "t-kitchen",
  title: "Cuisine",
  kind: "chore",
  points: 25,
  schedule: { type: "weekly", weekdays: [6] }, // samedi
  graceDays: 1,
};

function done(id: string, memberId: string, points: number, date: string, proof: Assignment["proofStatus"] = "validated"): Assignment {
  return { id, taskId: null, title: "x", memberId, dueDate: date, points, status: "done", completedBy: memberId, completedAt: date, proofStatus: proof };
}

describe("dates & présence", () => {
  it("fusionne les absences qui se chevauchent", () => {
    expect(mergeRanges([["2026-01-05", "2026-01-10"], ["2026-01-08", "2026-01-12"], ["2026-01-13", "2026-01-14"]])).toEqual([
      ["2026-01-05", "2026-01-14"],
    ]);
  });

  it("compte les jours de présence sans double compter les absences", () => {
    const absences = [
      { memberId: "alex", startDate: "2026-01-05", endDate: "2026-01-10" },
      { memberId: "alex", startDate: "2026-01-08", endDate: "2026-01-12" },
    ];
    // 31 jours en janvier − 8 jours d'absence (5→12)
    expect(countPresenceDays(alex, absences, "2026-01-31")).toBe(23);
  });

  it("ignore les absences avant l'arrivée et après le départ", () => {
    const m: Member = { id: "x", name: "X", joinedAt: "2026-03-10", leftAt: "2026-03-20" };
    const absences = [{ memberId: "x", startDate: "2026-03-01", endDate: "2026-03-11" }];
    expect(countPresenceDays(m, absences, "2026-12-31")).toBe(9); // 11 jours − 2 absents
  });

  it("le statut PRÉSENT tient compte de l'arrivée, du départ et des absences", () => {
    const m: Member = { id: "x", name: "X", joinedAt: "2026-03-10", leftAt: "2026-03-20" };
    expect(isPresent(m, [], "2026-03-09")).toBe(false);
    expect(isPresent(m, [], "2026-03-10")).toBe(true);
    expect(isPresent(m, [], "2026-03-21")).toBe(false);
    expect(isPresent(m, [{ memberId: "x", startDate: "2026-03-12", endDate: "2026-03-12" }], "2026-03-12")).toBe(false);
  });

  it("génère les occurrences hebdomadaires", () => {
    // Mardis de janvier 2026 : 6, 13, 20, 27
    expect(occurrencesBetween(trashYellow, "2026-01-01", "2026-01-31")).toEqual(["2026-01-06", "2026-01-13", "2026-01-20", "2026-01-27"]);
  });

  it("refuse les dates invalides", () => {
    expect(() => countPresenceDays({ ...alex, joinedAt: "2026-02-30" }, [], "2026-03-01")).toThrow();
  });
});

describe("score d'équité", () => {
  it("S = points / jours de présence", () => {
    const state: HouseholdState = { members: [alex, sam], absences: [], tasks: [], assignments: [done("1", "alex", 100, "2026-01-05")] };
    const s = computeScores(state, "2026-01-10");
    expect(s.find((x) => x.memberId === "alex")!.effortScore).toBe(10);
    expect(s.find((x) => x.memberId === "sam")!.effortScore).toBe(0);
  });

  it("nouveau colocataire le 1er jour → score = moyenne (pas de division par zéro)", () => {
    const newbie: Member = { id: "new", name: "Nouveau", joinedAt: "2026-06-11" };
    const state: HouseholdState = {
      members: [alex, sam, newbie],
      absences: [{ memberId: "new", startDate: "2026-06-11", endDate: "2026-06-11" }], // 0 jour de présence
      tasks: [],
      assignments: [done("1", "alex", 100, "2026-01-05"), done("2", "sam", 50, "2026-01-06")],
    };
    const s = computeScores(state, "2026-06-11");
    const nb = s.find((x) => x.memberId === "new")!;
    expect(nb.presenceDays).toBe(0);
    expect(nb.usedAverageFallback).toBe(true);
    expect(Number.isFinite(nb.effortScore)).toBe(true);
    const avg = (s[0].effortScore + s[1].effortScore) / 2;
    expect(nb.effortScore).toBeCloseTo(avg, 1);
  });

  it("personne n'a de point → tout le monde à 100 %", () => {
    const s = computeScores({ members: [alex, sam], absences: [], tasks: [], assignments: [] }, "2026-01-10");
    expect(s.every((x) => x.equityPercent === 100)).toBe(true);
  });

  it("preuve rejetée = 0 point ; tâche ratée = pénalité", () => {
    const state: HouseholdState = {
      members: [alex],
      absences: [],
      tasks: [],
      assignments: [
        done("1", "alex", 30, "2026-01-02", "rejected"),
        { id: "2", taskId: null, title: "x", memberId: "alex", dueDate: "2026-01-03", points: 10, status: "missed", penaltyPoints: 5 },
      ],
    };
    expect(computeScores(state, "2026-01-05")[0].earnedPoints).toBe(-5);
  });

  it("preuve en attente : comptée par défaut, ignorée si countPendingProofs=false", () => {
    const base: HouseholdState = { members: [alex], absences: [], tasks: [], assignments: [done("1", "alex", 30, "2026-01-02", "pending")] };
    expect(computeScores(base, "2026-01-05")[0].earnedPoints).toBe(30);
    expect(computeScores({ ...base, config: { countPendingProofs: false } }, "2026-01-05")[0].earnedPoints).toBe(0);
  });
});

describe("attribution", () => {
  it("choisit le score le plus bas parmi les présents", () => {
    const state: HouseholdState = {
      members: [alex, sam, lea],
      absences: [{ memberId: "lea", startDate: "2026-01-10", endDate: "2026-01-20" }],
      tasks: [],
      assignments: [done("1", "alex", 100, "2026-01-02"), done("2", "sam", 50, "2026-01-03")],
    };
    // Léa a 0 point mais est absente le 15
    expect(pickAssignee(state, "2026-01-15").memberId).toBe("sam");
    expect(pickAssignee(state, "2026-01-25").memberId).toBe("lea");
  });

  it("égalité → celui qui n'a rien fait depuis le plus longtemps", () => {
    const state: HouseholdState = {
      members: [alex, sam],
      absences: [],
      tasks: [],
      assignments: [done("1", "alex", 10, "2026-01-02"), done("2", "sam", 10, "2026-01-08")],
    };
    const r = pickAssignee(state, "2026-01-10");
    expect(r.memberId).toBe("alex");
    expect(r.reason).toBe("tie_last_completed");
  });

  it("égalité parfaite → ordre stable par id (déterministe)", () => {
    const r = pickAssignee({ members: [sam, alex], absences: [], tasks: [], assignments: [] }, "2026-01-10");
    expect(r.memberId).toBe("alex");
    expect(r.reason).toBe("tie_stable_order");
  });

  it("tout le monde absent → aucune attribution", () => {
    const state: HouseholdState = {
      members: [alex, sam],
      absences: [
        { memberId: "alex", startDate: "2026-08-01", endDate: "2026-08-31" },
        { memberId: "sam", startDate: "2026-08-10", endDate: "2026-08-20" },
      ],
      tasks: [trashYellow],
      assignments: [],
    };
    const r = pickAssignee(state, "2026-08-11");
    expect(r.memberId).toBeNull();
    expect(r.reason).toBe("no_one_present");

    const plan = planAssignments(state, "2026-08-10", "2026-08-20");
    expect(plan.assignments.every((a) => a.status === "skipped" && a.memberId === null)).toBe(true);
    expect(plan.notifications.some((n) => n.kind === "no_one_present")).toBe(true);
  });

  it("la planification répartit équitablement (points engagés pris en compte)", () => {
    const state: HouseholdState = { members: [alex, sam], absences: [], tasks: [trashYellow], assignments: [] };
    const { assignments } = planAssignments(state, "2026-01-01", "2026-02-28"); // 8 mardis
    const count = (id: string) => assignments.filter((a) => a.memberId === id).length;
    expect(count("alex")).toBe(4);
    expect(count("sam")).toBe(4);
  });

  it("la planification est idempotente", () => {
    const state: HouseholdState = { members: [alex, sam], absences: [], tasks: [trashYellow, kitchen], assignments: [] };
    const first = planAssignments(state, "2026-01-01", "2026-01-31");
    const second = planAssignments({ ...state, assignments: first.assignments }, "2026-01-01", "2026-01-31");
    expect(second.assignments.length).toBe(first.assignments.length);
  });

  it("retour de vacances : le colocataire récupère les tâches jusqu'au rééquilibrage", () => {
    // Alex et Sam présents depuis le 1er janvier, ont fait 140 pts chacun en 28 jours.
    // Léa revient de 14 jours de vacances avec 70 pts sur 14 jours de présence → même ratio (5/j).
    // Puis Léa repart en vacances 14 jours sans points : son ratio tombe.
    const state: HouseholdState = {
      members: [alex, sam, lea],
      absences: [{ memberId: "lea", startDate: "2026-01-29", endDate: "2026-02-11" }],
      tasks: [trashYellow],
      assignments: [done("1", "alex", 140, "2026-01-28"), done("2", "sam", 140, "2026-01-28"), done("3", "lea", 70, "2026-01-28")],
    };
    // Pendant l'absence (mardi 3 et 10 février) : Alex et Sam se partagent
    const plan = planAssignments(state, "2026-02-01", "2026-03-10");
    const during = plan.assignments.filter((a) => a.dueDate <= "2026-02-11" && a.taskId);
    expect(during.every((a) => a.memberId !== "lea")).toBe(true);
    // Juste après son retour : c'est Léa qui est la première sur la liste
    const firstAfter = plan.assignments.filter((a) => a.dueDate > "2026-02-11" && a.taskId)[0];
    expect(firstAfter.memberId).toBe("lea");
  });

  it("nouveau colocataire en cours d'année : n'hérite pas de la dette historique", () => {
    const newbie: Member = { id: "zoe", name: "Zoé", joinedAt: "2026-06-01" };
    const state: HouseholdState = {
      members: [alex, sam, newbie],
      absences: [],
      tasks: [],
      assignments: [done("1", "alex", 750, "2026-05-30"), done("2", "sam", 750, "2026-05-30")],
    };
    const scores = computeScores(state, "2026-06-10");
    const z = scores.find((s) => s.memberId === "zoe")!;
    expect(z.presenceDays).toBe(10);
    // Elle est prioritaire (0 pt) mais dès qu'elle a fait ~sa part, le relais passe
    expect(pickAssignee(state, "2026-06-10").memberId).toBe("zoe");
    const afterWork = { ...state, assignments: [...state.assignments, done("3", "zoe", 50, "2026-06-09")] };
    expect(pickAssignee(afterWork, "2026-06-10").memberId).not.toBe("zoe");
  });
});

describe("absences & réassignation", () => {
  it("une absence déclarée réattribue immédiatement les tâches et notifie", () => {
    const base: HouseholdState = { members: [alex, sam, lea], absences: [], tasks: [trashYellow, kitchen], assignments: [] };
    const planned = planAssignments(base, "2026-03-01", "2026-03-31");
    const alexTasks = planned.assignments.filter((a) => a.memberId === "alex" && a.dueDate >= "2026-03-10" && a.dueDate <= "2026-03-20");
    expect(alexTasks.length).toBeGreaterThan(0);

    const res = declareAbsence(
      { ...base, assignments: planned.assignments },
      { memberId: "alex", startDate: "2026-03-10", endDate: "2026-03-20", reason: "vacances" },
    );
    for (const t of alexTasks) {
      const updated = res.assignments.find((a) => a.id === t.id)!;
      expect(updated.memberId).not.toBe("alex");
      expect(updated.memberId).not.toBeNull();
      expect(updated.previousMemberId).toBe("alex");
      expect(updated.assignedReason).toBe("absence_reassign");
    }
    expect(res.notifications.filter((n) => n.kind === "task_reassigned").length).toBe(alexTasks.length);
    // Les tâches hors période ne bougent pas
    const outside = planned.assignments.filter((a) => a.dueDate < "2026-03-10" || a.dueDate > "2026-03-20");
    for (const t of outside) expect(res.assignments.find((a) => a.id === t.id)!.memberId).toBe(t.memberId);
  });

  it("absence de tout le monde → tâches sautées ; annulation → tâches rétablies", () => {
    const base: HouseholdState = { members: [alex, sam], absences: [], tasks: [trashYellow], assignments: [] };
    const planned = planAssignments(base, "2026-03-01", "2026-03-31");
    const r1 = declareAbsence({ ...base, assignments: planned.assignments }, { id: "abs1", memberId: "alex", startDate: "2026-03-01", endDate: "2026-03-31" });
    const r2 = declareAbsence(
      { ...base, absences: r1.absences, assignments: r1.assignments },
      { id: "abs2", memberId: "sam", startDate: "2026-03-15", endDate: "2026-03-31" },
    );
    const late = r2.assignments.filter((a) => a.dueDate >= "2026-03-15");
    expect(late.every((a) => a.status === "skipped" && a.memberId === null)).toBe(true);

    const r3 = cancelAbsence({ ...base, absences: r2.absences, assignments: r2.assignments }, "abs2");
    const restored = r3.assignments.filter((a) => a.dueDate >= "2026-03-15");
    expect(restored.every((a) => a.status === "pending" && a.memberId === "sam")).toBe(true);
  });

  it("refuse une absence incohérente", () => {
    const base: HouseholdState = { members: [alex], absences: [], tasks: [], assignments: [] };
    expect(() => declareAbsence(base, { memberId: "alex", startDate: "2026-03-10", endDate: "2026-03-01" })).toThrow();
    expect(() => declareAbsence(base, { memberId: "ghost", startDate: "2026-03-10", endDate: "2026-03-11" })).toThrow();
  });

  it("départ d'un colocataire : ses tâches futures sont redistribuées", () => {
    const base: HouseholdState = { members: [alex, sam], absences: [], tasks: [trashYellow], assignments: [] };
    const planned = planAssignments(base, "2026-03-01", "2026-03-31");
    const leaving = { members: [{ ...alex, leftAt: "2026-03-15" }, sam], absences: [], tasks: [trashYellow], assignments: planned.assignments };
    const res = reassignUnavailable(leaving);
    const after = res.assignments.filter((a) => a.dueDate > "2026-03-15");
    expect(after.every((a) => a.memberId === "sam")).toBe(true);
    expect(after.some((a) => a.assignedReason === "member_left")).toBe(true);
  });
});

describe("tâches non faites à temps", () => {
  it("poubelle ratée → missed + pénalité, pas de recréation", () => {
    const state: HouseholdState = {
      members: [alex, sam],
      absences: [],
      tasks: [trashYellow],
      assignments: [{ id: "p1", taskId: "t-yellow", title: "Poubelle jaune", memberId: "alex", dueDate: "2026-01-06", points: 10, status: "pending" }],
    };
    const res = processOverdue(state, "2026-01-07");
    expect(res.assignments.find((a) => a.id === "p1")).toMatchObject({ status: "missed", penaltyPoints: 5 });
    expect(res.assignments.length).toBe(1);
    expect(computeScores({ ...state, assignments: res.assignments }, "2026-01-07").find((s) => s.memberId === "alex")!.earnedPoints).toBe(-5);
  });

  it("ménage raté après tolérance → missed, recréé pour un autre colocataire", () => {
    const state: HouseholdState = {
      members: [alex, sam],
      absences: [],
      tasks: [kitchen],
      assignments: [{ id: "k1", taskId: "t-kitchen", title: "Cuisine", memberId: "alex", dueDate: "2026-01-03", points: 25, status: "pending" }],
    };
    // Tolérance 1 jour : le 4, toujours pending
    expect(processOverdue(state, "2026-01-04").assignments[0].status).toBe("pending");
    const res = processOverdue(state, "2026-01-05");
    expect(res.assignments[0].status).toBe("missed");
    const redo = res.assignments[1];
    expect(redo).toMatchObject({ memberId: "sam", dueDate: "2026-01-05", status: "pending", assignedReason: "missed_reassign" });
  });

  it("une tâche ratée ne peut plus être validée", () => {
    const state: HouseholdState = {
      members: [alex],
      absences: [],
      tasks: [],
      assignments: [{ id: "m", taskId: null, title: "x", memberId: "alex", dueDate: "2026-01-01", points: 10, status: "missed" }],
    };
    expect(() => completeAssignment(state, "m", "alex", "2026-01-02")).toThrow();
  });
});

describe("bonus & preuves", () => {
  it("« J'ai pris de l'avance » donne +20 % de points", () => {
    const state: HouseholdState = { members: [alex], absences: [], tasks: [], assignments: [] };
    const b = createBonusAssignment(state, { title: "Vider la poubelle pleine", basePoints: 10, memberId: "alex", on: "2026-01-05" });
    expect(b.points).toBe(12);
    expect(b.isBonus).toBe(true);
  });

  it("résolution des votes", () => {
    // 3 votants éligibles
    expect(resolveProof([], 3, false)).toBe("pending");
    expect(resolveProof([{ voterId: "a", vote: "contest" }, { voterId: "b", vote: "contest" }], 3, false)).toBe("rejected");
    expect(resolveProof([{ voterId: "a", vote: "approve" }, { voterId: "b", vote: "approve" }], 3, false)).toBe("validated");
    expect(resolveProof([{ voterId: "a", vote: "contest" }], 3, true)).toBe("rejected");
    expect(resolveProof([], 3, true)).toBe("validated"); // le silence vaut validation
    expect(resolveProof([], 0, false)).toBe("validated"); // coloc d'une personne
  });
});

describe("départ et retour", () => {
  const base = (): HouseholdState => ({ members: [alex, sam, lea], absences: [], tasks: [trashYellow, kitchen], assignments: [] });

  it("au départ, toutes ses tâches à venir sont redistribuées aux autres", () => {
    const planned = planAssignments(base(), "2026-03-01", "2026-03-31");
    const today = "2026-03-15";
    const res = leaveHousehold({ ...base(), assignments: planned.assignments }, "alex", today);

    const future = res.assignments.filter((a) => a.dueDate >= today && a.status === "pending");
    expect(future.length).toBeGreaterThan(0);
    expect(future.every((a) => a.memberId !== "alex")).toBe(true);
    // Le passé n'est pas réécrit
    for (const a of planned.assignments.filter((x) => x.dueDate < today)) {
      expect(res.assignments.find((x) => x.id === a.id)!.memberId).toBe(a.memberId);
    }
    // Le bilan liste chaque tâche et son nouveau responsable
    expect(res.summary.reassigned.length).toBe(planned.assignments.filter((a) => a.memberId === "alex" && a.dueDate >= today).length);
    expect(res.summary.reassigned.every((r) => r.toMemberId === "sam" || r.toMemberId === "lea")).toBe(true);
    expect(res.members.find((m) => m.id === "alex")!.leftAt).toBe("2026-03-14");
    expect(res.notifications.some((n) => n.kind === "task_reassigned")).toBe(true);
  });

  it("un coloc parti n'est plus jamais choisi", () => {
    const res = leaveHousehold(base(), "alex", "2026-03-15");
    const state = { ...base(), members: res.members };
    const plan = planAssignments(state, "2026-03-15", "2026-04-30");
    expect(plan.assignments.some((a) => a.memberId === "alex")).toBe(false);
  });

  it("bilan de départ : plus / juste / moins que sa part", () => {
    const st: HouseholdState = {
      ...base(),
      assignments: [done("1", "alex", 300, "2026-02-01"), done("2", "sam", 200, "2026-02-01"), done("3", "lea", 100, "2026-02-01")],
    };
    expect(leaveHousehold(st, "alex", "2026-03-01").summary.verdict).toBe("plus");
    expect(leaveHousehold(st, "sam", "2026-03-01").summary.verdict).toBe("juste");
    expect(leaveHousehold(st, "lea", "2026-03-01").summary.verdict).toBe("moins");
  });

  it("refuse un double départ", () => {
    const res = leaveHousehold(base(), "alex", "2026-03-15");
    expect(() => leaveHousehold({ ...base(), members: res.members }, "alex", "2026-03-20")).toThrow();
  });

  it("arrivé et parti le même jour : aucun crash, 0 jour de présence", () => {
    const zoe: Member = { id: "zoe", name: "Zoé", joinedAt: "2026-03-15" };
    const st: HouseholdState = { ...base(), members: [...base().members, zoe] };
    const res = leaveHousehold(st, "zoe", "2026-03-15");
    const scores = computeScores({ ...st, members: res.members }, "2026-03-20");
    expect(scores.find((s) => s.memberId === "zoe")!.presenceDays).toBe(0);
    expect(scores.every((s) => Number.isFinite(s.effortScore))).toBe(true);
    expect(res.summary.verdict).toBe("court"); // pas de « tu pars à 0 % » injuste
  });

  it("un coloc parti ne compte plus dans la moyenne", () => {
    const st: HouseholdState = {
      ...base(),
      assignments: [done("1", "alex", 900, "2026-02-01"), done("2", "sam", 100, "2026-02-01"), done("3", "lea", 100, "2026-02-01")],
    };
    const res = leaveHousehold(st, "alex", "2026-03-01");
    const scores = computeScores({ ...st, members: res.members }, "2026-03-10");
    // Sam et Léa sont pile dans la moyenne des colocs restants
    expect(scores.find((s) => s.memberId === "sam")!.equityPercent).toBe(100);
    expect(scores.find((s) => s.memberId === "lea")!.equityPercent).toBe(100);
  });

  it("retour d'un ancien coloc : ses anciens points ne gonflent pas son score", () => {
    // Alex a fait 1000 pts avant de partir, puis revient le 1er juin
    const st: HouseholdState = {
      ...base(),
      assignments: [done("1", "alex", 1000, "2026-02-01"), done("2", "sam", 500, "2026-05-30"), done("3", "lea", 500, "2026-05-30")],
    };
    const left = leaveHousehold(st, "alex", "2026-03-01");
    const back: HouseholdState = { ...st, members: rejoinHousehold({ ...st, members: left.members }, "alex", "2026-06-01") };
    const s = computeScores(back, "2026-06-05");
    const a = s.find((x) => x.memberId === "alex")!;
    expect(a.presenceDays).toBe(5);
    expect(a.earnedPoints).toBe(0); // les 1000 anciens points ne comptent plus
    // Il est donc le prochain sur la liste, comme un nouvel arrivant
    expect(pickAssignee(back, "2026-06-05").memberId).toBe("alex");
  });

  it("au retour, le planning déjà rempli est re-réparti pour l'inclure", () => {
    const st: HouseholdState = { members: [alex, sam], absences: [], tasks: [trashYellow], assignments: [] };
    // Planning sur 3 semaines avec Sam seul (Alex parti)
    const gone = { ...st, members: [{ ...alex, joinedAt: "2026-01-01", leftAt: "2026-02-28" }, sam] };
    const planned = planAssignments(gone, "2026-06-01", "2026-06-21").assignments;
    expect(planned.every((a) => a.memberId === "sam")).toBe(true);
    const back: HouseholdState = { ...gone, assignments: planned, members: rejoinHousehold(gone, "alex", "2026-06-01") };
    const res = replanFrom(back, "2026-06-02", "2026-06-21");
    const who = res.assignments.filter((a) => a.taskId).map((a) => a.memberId);
    expect(who).toContain("alex");
    expect(res.assignments.filter((a) => a.taskId)).toHaveLength(planned.length); // pas de doublon
    expect(res.notifications.every((n) => n.memberId === "alex" || n.kind !== "task_assigned")).toBe(true);
  });
});
