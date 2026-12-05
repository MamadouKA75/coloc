/**
 * Données fictives réalistes : 4 colocataires, 6 tâches, 4 mois d'historique
 * simulé jour par jour avec le vrai moteur d'équité (donc cohérent).
 */
import {
  type Absence,
  type Assignment,
  type HouseholdState,
  type Member,
  type Task,
  addDays,
  createBonusAssignment,
  planAssignments,
} from "./equityEngine";

export interface ProofVote {
  voterId: string;
  vote: "approve" | "contest";
  comment?: string;
  /** Contre-photo jointe à une contestation (affichée en duo avec la preuve). */
  photoUrl?: string;
  photoTakenAt?: string;
}

export interface Proof {
  id: string;
  assignmentId: string;
  authorId: string;
  photoUrl: string;
  takenAt: string; // ISO datetime
  deadline: number; // ms epoch (24h)
  votes: ProofVote[];
  status: "pending" | "validated" | "rejected";
}

export interface DemoData {
  householdName: string;
  inviteCode: string;
  state: HouseholdState;
  proofs: Proof[];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Couleur dominante de la « scène » photographiée, par tâche. */
const SCENE: Record<string, { obj: string; wall: string; floor: string; kind: "bin" | "surface" }> = {
  "t-yellow": { obj: "#e3b30f", wall: "#cfc6b4", floor: "#8d8574", kind: "bin" },
  "t-black": { obj: "#2b2923", wall: "#b9b3a6", floor: "#6f695d", kind: "bin" },
  "t-glass": { obj: "#3e8a55", wall: "#c4c8b8", floor: "#77806d", kind: "bin" },
  "t-kitchen": { obj: "#e9e4d8", wall: "#a9b7b5", floor: "#5c6b6a", kind: "surface" },
  "t-bath": { obj: "#f3f1ec", wall: "#a8bcc8", floor: "#6a7f8c", kind: "surface" },
  "t-vacuum": { obj: "#b4533c", wall: "#d1c3ad", floor: "#94795a", kind: "surface" },
};

/**
 * Fausse « photo » (SVG) pour illustrer le feed : une scène simplifiée
 * (mur, sol, bac ou plan de travail) avec le même bandeau que le vrai filigrane.
 */
export function placeholderPhoto(taskId: string | null, label: string, stamp: string, kind: "proof" | "contest" = "proof") {
  const sc = (taskId && SCENE[taskId]) || { obj: "#e3b30f", wall: "#cfc6b4", floor: "#8d8574", kind: "bin" as const };
  const subject =
    kind === "contest"
      ? `<rect x="250" y="250" width="300" height="200" rx="14" fill="none" stroke="#fff" stroke-width="6" stroke-dasharray="18 14" opacity="0.8"/><path d="M330 300l140 100M470 300l-140 100" stroke="#cf3a2b" stroke-width="14" stroke-linecap="round"/><text x="400" y="225" fill="#fff" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="26" opacity="0.9">rien devant la porte</text>`
      : sc.kind === "bin"
      ? `<rect x="300" y="210" width="200" height="250" rx="18" fill="${sc.obj}"/><rect x="285" y="190" width="230" height="34" rx="10" fill="${sc.obj}" opacity="0.92"/><rect x="370" y="178" width="60" height="16" rx="6" fill="${sc.obj}"/><rect x="330" y="250" width="12" height="170" rx="6" fill="#000" opacity="0.12"/><rect x="394" y="250" width="12" height="170" rx="6" fill="#000" opacity="0.12"/><rect x="458" y="250" width="12" height="170" rx="6" fill="#000" opacity="0.12"/><ellipse cx="400" cy="468" rx="130" ry="14" fill="#000" opacity="0.25"/>`
      : `<rect x="80" y="300" width="640" height="40" rx="6" fill="${sc.obj}"/><rect x="100" y="340" width="600" height="140" fill="#000" opacity="0.18"/><circle cx="560" cy="270" r="34" fill="none" stroke="${sc.obj}" stroke-width="10"/><rect x="200" y="250" width="90" height="50" rx="10" fill="${sc.obj}" opacity="0.85"/><path d="M620 150l14 28 28 14-28 14-14 28-14-28-28-14 28-14z" fill="#fff" opacity="0.7"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
<defs><linearGradient id="l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#000" stop-opacity="0.25"/></linearGradient>
<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.72"/></linearGradient>
<filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2"/><feColorMatrix values="0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0.18 0"/></filter></defs>
<rect width="800" height="400" fill="${sc.wall}"/><rect y="400" width="800" height="200" fill="${sc.floor}"/>
${subject}
<rect width="800" height="600" fill="url(#l)"/><rect width="800" height="600" filter="url(#n)"/>
<rect y="430" width="800" height="170" fill="url(#b)"/>
<text x="28" y="534" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" font-size="28">${kind === "contest" ? "✗ Contesté :" : "✓"} ${label}</text>
<text x="28" y="572" fill="#f6efe2" font-family="ui-monospace,monospace" font-size="20">${stamp}</text>
<rect x="${kind === "contest" ? 566 : 612}" y="24" width="${kind === "contest" ? 210 : 164}" height="36" rx="18" fill="${kind === "contest" ? "#cf3a2b" : "#ff4f1a"}"/><text x="${kind === "contest" ? 671 : 694}" y="48" fill="#fff" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="17">${kind === "contest" ? "COLOC • CONTESTATION" : "COLOC • PREUVE"}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function buildDemoData(today: string): DemoData {
  const rand = mulberry32(42);
  const d = (n: number) => addDays(today, n);

  const members: Member[] = [
    { id: "alex", name: "Alex", joinedAt: d(-120) },
    { id: "sam", name: "Sam", joinedAt: d(-120) },
    { id: "lea", name: "Léa", joinedAt: d(-120) },
    { id: "karim", name: "Karim", joinedAt: d(-12) }, // arrivé en cours d'année
  ];

  const tasks: Task[] = [
    { id: "t-yellow", title: "Poubelle jaune", kind: "trash", points: 10, schedule: { type: "weekly", weekdays: [2] }, trashColor: "yellow" },
    { id: "t-black", title: "Poubelle noire", kind: "trash", points: 10, schedule: { type: "weekly", weekdays: [4] }, trashColor: "black" },
    { id: "t-glass", title: "Verre", kind: "trash", points: 8, schedule: { type: "weekly", weekdays: [0] }, trashColor: "green" },
    { id: "t-kitchen", title: "Nettoyer la cuisine", kind: "chore", points: 25, schedule: { type: "weekly", weekdays: [6] }, graceDays: 1 },
    { id: "t-bath", title: "Salle de bain", kind: "chore", points: 30, schedule: { type: "weekly", weekdays: [3] }, graceDays: 2 },
    { id: "t-vacuum", title: "Aspirateur salon", kind: "chore", points: 15, schedule: { type: "weekly", weekdays: [1] }, graceDays: 1 },
  ];

  const absences: Absence[] = [
    { id: "abs-lea", memberId: "lea", startDate: d(-20), endDate: d(-5), reason: "vacances" },
    { id: "abs-alex-old", memberId: "alex", startDate: d(-60), endDate: d(-58), reason: "week_end" },
    { id: "abs-alex", memberId: "alex", startDate: d(6), endDate: d(8), reason: "week_end" },
  ];

  let state: HouseholdState = { members, absences, tasks, assignments: [] };

  // Simulation jour par jour : attribution → réalisation (93 %) ou oubli (pénalité)
  for (let day = -120; day < 0; day++) {
    const date = d(day);
    state = { ...state, assignments: planAssignments(state, date, date).assignments };
    state = {
      ...state,
      assignments: state.assignments.map((a): Assignment => {
        if (a.dueDate !== date || a.status !== "pending" || !a.memberId) return a;
        if (rand() < 0.93) {
          return { ...a, status: "done", completedBy: a.memberId, completedAt: date, proofStatus: day >= -1 ? "pending" : "validated" };
        }
        return { ...a, status: "missed", penaltyPoints: Math.round(a.points * 0.5) };
      }),
    };
    // Quelques « J'ai pris de l'avance »
    if (rand() < 0.06) {
      const present = members.filter((m) => m.joinedAt <= date && !absences.some((x) => x.memberId === m.id && x.startDate <= date && date <= x.endDate));
      if (present.length) {
        const who = present[Math.floor(rand() * present.length)];
        const b = createBonusAssignment(state, { title: "Vider la poubelle pleine", basePoints: 10, memberId: who.id, on: date });
        state = { ...state, assignments: [...state.assignments, { ...b, proofStatus: "validated" }] };
      }
    }
  }

  // Planning des 14 prochains jours
  state = { ...state, assignments: planAssignments(state, today, d(14)).assignments };

  // Preuves des 6 dernières tâches réalisées
  const now = Date.now();
  const recent = state.assignments
    .filter((a) => a.status === "done")
    .sort((a, b) => (a.completedAt! < b.completedAt! ? 1 : -1))
    .slice(0, 6);

  const proofs: Proof[] = recent.map((a, i) => {
    const hoursAgo = i === 0 ? 3 : i === 1 ? 19 : 24 + i * 20;
    const takenAt = new Date(now - hoursAgo * 3600_000);
    const author = members.find((m) => m.id === a.completedBy)!;
    const others = members.filter((m) => m.id !== author.id && m.joinedAt <= a.dueDate);
    const pending = a.proofStatus === "pending" || hoursAgo < 24;
    let votes: ProofVote[] = pending
      ? others.slice(0, i === 0 ? 0 : 1).map((m) => ({ voterId: m.id, vote: "approve" as const }))
      : others.map((m) => ({ voterId: m.id, vote: "approve" as const }));
    // Exemple : une preuve en cours de vote contestée avec une contre-photo
    if (pending && i === 1 && others.length >= 3) {
      const contester = others[others.length - 1];
      const t = new Date(takenAt.getTime() + 40 * 60_000);
      const st = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "medium" }).format(t);
      votes = [
        ...votes.filter((v) => v.voterId !== contester.id),
        {
          voterId: contester.id,
          vote: "contest",
          comment: "Pas fait · la poubelle est encore dans la cour",
          photoUrl: placeholderPhoto(a.taskId, `${a.title} — ${contester.name}`, st, "contest"),
          photoTakenAt: t.toISOString(),
        },
      ];
    }
    const stamp = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "medium" }).format(takenAt);
    return {
      id: `proof-${a.id}`,
      assignmentId: a.id,
      authorId: author.id,
      photoUrl: placeholderPhoto(a.taskId, `${a.title} — ${author.name}`, stamp),
      takenAt: takenAt.toISOString(),
      deadline: takenAt.getTime() + 24 * 3600_000,
      votes,
      status: pending ? "pending" : "validated",
    };
  });

  // Aligne le statut des tâches sur celui de leur preuve
  const proofByAssignment = new Map(proofs.map((p) => [p.assignmentId, p]));
  state = {
    ...state,
    assignments: state.assignments.map((a) => {
      const p = proofByAssignment.get(a.id);
      return p ? { ...a, proofStatus: p.status } : a;
    }),
  };

  return { householdName: "Coloc Belleville", inviteCode: "K7XQ2M", state, proofs };
}
