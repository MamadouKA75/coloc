/**
 * equityEngine.ts — Moteur d'équité de la coloc (TypeScript pur, sans dépendance).
 *
 * Principe : « Dette de points pondérée par la présence ».
 *
 *   S_i = points gagnés par i / jours de présence de i depuis son arrivée
 *
 * Pour attribuer une tâche à une date D :
 *   1. on garde les colocataires PRÉSENTS à D (arrivés, pas partis, pas absents) ;
 *   2. on prend celui dont le score d'allocation est le plus BAS ;
 *   3. égalité → celui qui n'a rien fait depuis le plus longtemps ;
 *   4. égalité encore → ordre stable par id (résultat déterministe, testable).
 *
 * Deux scores sont calculés :
 *   - effortScore     : points GAGNÉS / jours de présence (affiché dans la jauge).
 *   - allocationScore : (points gagnés + points DÉJÀ PLANIFIÉS) / jours de présence.
 *     Sans les points planifiés, planifier une semaine d'un coup donnerait toutes
 *     les tâches à la même personne (son score ne bougerait qu'après validation).
 *
 * Cas limites gérés :
 *   - Tout le monde absent → l'occurrence est 'skipped' (assignee null), aucun point.
 *   - Nouveau colocataire en cours d'année → présence comptée depuis joinedAt ;
 *     0 jour de présence → score = moyenne actuelle de la coloc (pas de division par 0).
 *   - Tâche non faite à temps → 'missed' + pénalité (missedPenaltyRate × points),
 *     et les tâches ménagères (non liées à une collecte) sont recréées et réattribuées
 *     à quelqu'un d'autre ; les poubelles ne sont pas recréées (la collecte est passée).
 *   - Absences qui se chevauchent → jours comptés une seule fois.
 *   - Départ d'un colocataire → plus éligible après leftAt, tâches futures réattribuées.
 *
 * Toutes les dates sont des chaînes ISO 'YYYY-MM-DD' (jour calendaire local de la coloc),
 * manipulées en UTC pour éviter tout décalage d'heure d'été.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ISODate = string; // 'YYYY-MM-DD'

export interface Member {
  id: string;
  name: string;
  joinedAt: ISODate;
  leftAt?: ISODate | null;
}

export type AbsenceReason = "vacances" | "week_end" | "deplacement" | "autre";

export interface Absence {
  id?: string;
  memberId: string;
  startDate: ISODate;
  endDate: ISODate; // inclus
  reason?: AbsenceReason;
}

export type TaskKind = "trash" | "chore";

export type TaskSchedule =
  | { type: "weekly"; weekdays: number[] } // 0 = dimanche … 6 = samedi
  | { type: "once"; date: ISODate };

export interface Task {
  id: string;
  title: string;
  kind: TaskKind;
  points: number;
  schedule: TaskSchedule;
  /** Jours de tolérance après la date avant de passer en 'missed' (0 pour les poubelles). */
  graceDays?: number;
  trashColor?: string;
}

export type AssignmentStatus = "pending" | "done" | "missed" | "skipped" | "cancelled";
export type ProofStatus = "pending" | "validated" | "rejected";

export interface Assignment {
  id: string;
  taskId: string | null;
  title: string;
  memberId: string | null; // assigné
  dueDate: ISODate;
  points: number;
  status: AssignmentStatus;
  isBonus?: boolean;
  completedBy?: string | null;
  completedAt?: ISODate | null;
  proofStatus?: ProofStatus | null;
  penaltyPoints?: number;
  assignedReason?: AssignReason;
  previousMemberId?: string | null;
}

export interface EngineConfig {
  /** Compter les points des preuves encore en attente de vote (24h). Défaut : true. */
  countPendingProofs: boolean;
  /** Bonus du mode « J'ai pris de l'avance » (0.2 = +20 %). */
  bonusRate: number;
  /** Pénalité d'une tâche ratée, en fraction de ses points (0.5 = -50 %). */
  missedPenaltyRate: number;
}

export const DEFAULT_CONFIG: EngineConfig = {
  countPendingProofs: true,
  bonusRate: 0.2,
  missedPenaltyRate: 0.5,
};

export interface HouseholdState {
  members: Member[];
  absences: Absence[];
  tasks: Task[];
  assignments: Assignment[];
  config?: Partial<EngineConfig>;
}

export interface MemberScore {
  memberId: string;
  name: string;
  presenceDays: number;
  earnedPoints: number; // validés (+ en attente si countPendingProofs) − pénalités
  committedPoints: number; // tâches planifiées non encore faites
  effortScore: number; // earned / presenceDays
  allocationScore: number; // (earned + committed) / presenceDays
  /** Équité : effortScore / moyenne × 100. 100 % = pile dans la moyenne. */
  equityPercent: number;
  lastCompletedAt: ISODate | null;
  usedAverageFallback: boolean;
}

export type AssignReason =
  | "lowest_score"
  | "tie_last_completed"
  | "tie_stable_order"
  | "only_candidate"
  | "absence_reassign"
  | "member_left"
  | "missed_reassign"
  | "bonus"
  | "no_one_present";

export interface PickResult {
  memberId: string | null;
  reason: AssignReason;
  ranking: Array<{ memberId: string; allocationScore: number; lastCompletedAt: ISODate | null }>;
}

export interface Notification {
  memberId: string;
  kind: "task_assigned" | "task_reassigned" | "task_missed" | "no_one_present";
  assignmentId: string;
  message: string;
}

export interface EngineResult {
  assignments: Assignment[];
  notifications: Notification[];
}

// ---------------------------------------------------------------------------
// Dates (UTC, jour calendaire)
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function toDayNumber(d: ISODate): number {
  if (!ISO_RE.test(d)) throw new Error(`Date invalide : ${d}`);
  const [y, m, day] = d.split("-").map(Number);
  const t = Date.UTC(y, m - 1, day);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== day) {
    throw new Error(`Date inexistante : ${d}`);
  }
  return Math.round(t / DAY_MS);
}

export function fromDayNumber(n: number): ISODate {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromDayNumber(toDayNumber(d) + n);
}

/** Nombre de jours de a à b (b − a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return toDayNumber(b) - toDayNumber(a);
}

export function weekday(d: ISODate): number {
  return new Date(toDayNumber(d) * DAY_MS).getUTCDay();
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b;
}
export function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b;
}

export function todayISO(now: Date = new Date()): ISODate {
  // Jour local de l'appareil
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// ---------------------------------------------------------------------------
// Présence
// ---------------------------------------------------------------------------

/** Le membre fait-il partie de la coloc à la date D (arrivé et pas encore parti) ? */
export function isMemberActive(m: Member, date: ISODate): boolean {
  if (date < m.joinedAt) return false;
  if (m.leftAt && date > m.leftAt) return false;
  return true;
}

export function isAbsent(memberId: string, absences: Absence[], date: ISODate): boolean {
  return absences.some((a) => a.memberId === memberId && a.startDate <= date && date <= a.endDate);
}

/** Statut PRÉSENT à la date D. */
export function isPresent(m: Member, absences: Absence[], date: ISODate): boolean {
  return isMemberActive(m, date) && !isAbsent(m.id, absences, date);
}

/** Fusionne des intervalles [start, end] inclusifs qui se chevauchent ou se touchent. */
export function mergeRanges(ranges: Array<[ISODate, ISODate]>): Array<[ISODate, ISODate]> {
  const sorted = ranges.filter(([s, e]) => s <= e).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const out: Array<[ISODate, ISODate]> = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && toDayNumber(s) <= toDayNumber(last[1]) + 1) {
      last[1] = maxDate(last[1], e);
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

/**
 * Jours de présence du membre, de son arrivée jusqu'à `asOf` inclus
 * (borné par son départ), moins les jours d'absence (dédupliqués).
 */
export function countPresenceDays(m: Member, absences: Absence[], asOf: ISODate): number {
  const end = m.leftAt ? minDate(m.leftAt, asOf) : asOf;
  if (end < m.joinedAt) return 0;
  const total = diffDays(m.joinedAt, end) + 1;
  const own = mergeRanges(
    absences
      .filter((a) => a.memberId === m.id)
      .map((a) => [maxDate(a.startDate, m.joinedAt), minDate(a.endDate, end)] as [ISODate, ISODate]),
  );
  const absent = own.reduce((sum, [s, e]) => sum + diffDays(s, e) + 1, 0);
  return Math.max(0, total - absent);
}

// ---------------------------------------------------------------------------
// Points & scores
// ---------------------------------------------------------------------------

function cfg(state: HouseholdState): EngineConfig {
  return { ...DEFAULT_CONFIG, ...(state.config ?? {}) };
}

/** Points rapportés par une occurrence à la personne qui l'a faite. */
export function earnedPointsOf(a: Assignment, config: EngineConfig): number {
  if (a.status === "done") {
    if (a.proofStatus === "rejected") return 0;
    if (a.proofStatus === "pending" && !config.countPendingProofs) return 0;
    return a.points;
  }
  if (a.status === "missed") return -(a.penaltyPoints ?? 0);
  return 0;
}

/**
 * Calcule les scores de tous les membres actifs à `asOf`.
 * Les points « engagés » (tâches pending) ne comptent que pour l'allocation.
 */
export function computeScores(state: HouseholdState, asOf: ISODate): MemberScore[] {
  const config = cfg(state);
  const active = state.members.filter((m) => m.joinedAt <= asOf);

  const raw = active.map((m) => {
    let earned = 0;
    let committed = 0;
    let last: ISODate | null = null;
    for (const a of state.assignments) {
      const doer = a.status === "done" ? (a.completedBy ?? a.memberId) : a.memberId;
      if (doer !== m.id) continue;
      // Retour dans la coloc : seuls les points du séjour en cours comptent
      // (sinon les anciens points, divisés par peu de jours, gonfleraient le score).
      const when = a.status === "done" ? (a.completedAt ?? a.dueDate) : a.dueDate;
      if (when < m.joinedAt) continue; // séjour en cours uniquement (retour d'un ancien coloc)
      if (a.status === "pending") committed += a.points;
      else earned += earnedPointsOf(a, config);
      if (a.status === "done" && a.proofStatus !== "rejected") {
        const d = a.completedAt ?? a.dueDate;
        if (!last || d > last) last = d;
      }
    }
    return { m, presenceDays: countPresenceDays(m, state.absences, asOf), earned, committed, last };
  });

  // Moyennes calculées sur les membres ENCORE dans la coloc ayant au moins 1 jour de présence
  // (un coloc parti ne tire plus la moyenne vers le haut ou le bas).
  const withDays = raw.filter((r) => r.presenceDays > 0 && isMemberActive(r.m, asOf));
  const avg = (f: (r: (typeof raw)[number]) => number) =>
    withDays.length ? withDays.reduce((s, r) => s + f(r), 0) / withDays.length : 0;
  const avgEffort = avg((r) => r.earned / r.presenceDays);
  const avgAlloc = avg((r) => (r.earned + r.committed) / r.presenceDays);

  return raw.map((r) => {
    const fallback = r.presenceDays === 0;
    const effortScore = fallback ? avgEffort : r.earned / r.presenceDays;
    const allocationScore = fallback ? avgAlloc : (r.earned + r.committed) / r.presenceDays;
    // Si personne n'a encore de points, tout le monde est à 100 %.
    const equityPercent = avgEffort > 0 ? Math.max(0, Math.round((effortScore / avgEffort) * 100)) : 100;
    return {
      memberId: r.m.id,
      name: r.m.name,
      presenceDays: r.presenceDays,
      earnedPoints: r.earned,
      committedPoints: r.committed,
      effortScore: round2(effortScore),
      allocationScore,
      equityPercent,
      lastCompletedAt: r.last,
      usedAverageFallback: fallback,
    };
  });
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Attribution
// ---------------------------------------------------------------------------

const EPS = 1e-9;

/**
 * Choisit le colocataire pour une tâche à la date `date`.
 * Les scores sont évalués « à la date de la tâche » : la présence prévue
 * jusqu'à D est comptée, ce qui fait que planifier à l'avance reste équitable.
 */
export function pickAssignee(
  state: HouseholdState,
  date: ISODate,
  opts: { exclude?: string[] } = {},
): PickResult {
  const exclude = new Set(opts.exclude ?? []);
  const present = state.members.filter((m) => !exclude.has(m.id) && isPresent(m, state.absences, date));
  if (present.length === 0) return { memberId: null, reason: "no_one_present", ranking: [] };

  const scores = new Map(computeScores(state, date).map((s) => [s.memberId, s]));
  const ranking = present
    .map((m) => {
      const s = scores.get(m.id)!;
      return { memberId: m.id, allocationScore: s.allocationScore, lastCompletedAt: s.lastCompletedAt };
    })
    .sort(compareCandidates);

  if (ranking.length === 1) return { memberId: ranking[0].memberId, reason: "only_candidate", ranking };

  const [a, b] = ranking;
  let reason: AssignReason = "lowest_score";
  if (Math.abs(a.allocationScore - b.allocationScore) < EPS) {
    reason = (a.lastCompletedAt ?? "") !== (b.lastCompletedAt ?? "") ? "tie_last_completed" : "tie_stable_order";
  }
  return { memberId: a.memberId, reason, ranking };
}

function compareCandidates(
  x: { memberId: string; allocationScore: number; lastCompletedAt: ISODate | null },
  y: { memberId: string; allocationScore: number; lastCompletedAt: ISODate | null },
): number {
  if (Math.abs(x.allocationScore - y.allocationScore) >= EPS) return x.allocationScore - y.allocationScore;
  // Jamais fait (null) = le plus ancien
  const lx = x.lastCompletedAt ?? "";
  const ly = y.lastCompletedAt ?? "";
  if (lx !== ly) return lx < ly ? -1 : 1;
  return x.memberId < y.memberId ? -1 : x.memberId > y.memberId ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Génération des occurrences
// ---------------------------------------------------------------------------

/** Dates d'occurrence d'une tâche entre from et to inclus. */
export function occurrencesBetween(task: Task, from: ISODate, to: ISODate): ISODate[] {
  if (task.schedule.type === "once") {
    const d = task.schedule.date;
    return d >= from && d <= to ? [d] : [];
  }
  const days = new Set(task.schedule.weekdays);
  const out: ISODate[] = [];
  for (let n = toDayNumber(from); n <= toDayNumber(to); n++) {
    const d = fromDayNumber(n);
    if (days.has(weekday(d))) out.push(d);
  }
  return out;
}

let idCounter = 0;
export function newId(prefix = "a"): string {
  idCounter += 1;
  const rnd = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${idCounter}`;
  return `${prefix}_${rnd}`;
}

/**
 * Planifie toutes les occurrences manquantes entre from et to.
 * Traitement chronologique, puis par points décroissants (les grosses tâches
 * sont réparties en premier), en mettant à jour l'état à chaque attribution.
 * Idempotent : une occurrence (taskId, date) déjà existante n'est pas recréée.
 */
export function planAssignments(state: HouseholdState, from: ISODate, to: ISODate): EngineResult {
  const assignments = [...state.assignments];
  const notifications: Notification[] = [];
  const existing = new Set(
    assignments.filter((a) => a.taskId && a.status !== "cancelled").map((a) => `${a.taskId}|${a.dueDate}`),
  );

  const todo = state.tasks
    .flatMap((t) => occurrencesBetween(t, from, to).map((d) => ({ t, d })))
    .filter(({ t, d }) => !existing.has(`${t.id}|${d}`))
    .sort((x, y) => (x.d !== y.d ? (x.d < y.d ? -1 : 1) : y.t.points - x.t.points || (x.t.id < y.t.id ? -1 : 1)));

  for (const { t, d } of todo) {
    const pick = pickAssignee({ ...state, assignments }, d);
    const a: Assignment = {
      id: newId(),
      taskId: t.id,
      title: t.title,
      memberId: pick.memberId,
      dueDate: d,
      points: t.points,
      status: pick.memberId ? "pending" : "skipped",
      assignedReason: pick.reason,
    };
    assignments.push(a);
    if (pick.memberId) {
      notifications.push({ memberId: pick.memberId, kind: "task_assigned", assignmentId: a.id, message: `${t.title} le ${d}` });
    } else {
      for (const m of state.members.filter((mm) => isMemberActive(mm, d))) {
        notifications.push({
          memberId: m.id,
          kind: "no_one_present",
          assignmentId: a.id,
          message: `Personne n'est présent le ${d} : « ${t.title} » est sautée.`,
        });
      }
    }
  }
  return { assignments, notifications };
}

// ---------------------------------------------------------------------------
// Réassignation (absence, départ)
// ---------------------------------------------------------------------------

/**
 * Réattribue les tâches pending qui tombent sur des jours où leur assigné n'est
 * plus présent (nouvelle absence, départ, …), dans l'ordre chronologique.
 * Les tâches 'skipped' (personne de présent) sont retentées : si quelqu'un est
 * désormais présent (ex : absence annulée), elles redeviennent 'pending'.
 */
export function reassignUnavailable(state: HouseholdState, opts: { from?: ISODate } = {}): EngineResult {
  const membersById = new Map(state.members.map((m) => [m.id, m]));
  const notifications: Notification[] = [];
  let assignments = state.assignments.map((a) => ({ ...a }));

  const needsWork = (a: Assignment) => {
    if (opts.from && a.dueDate < opts.from) return false;
    if (a.status === "skipped") return true;
    if (a.status !== "pending") return false;
    const m = a.memberId ? membersById.get(a.memberId) : undefined;
    return !m || !isPresent(m, state.absences, a.dueDate);
  };

  const targets = assignments
    .filter(needsWork)
    .sort((x, y) => (x.dueDate !== y.dueDate ? (x.dueDate < y.dueDate ? -1 : 1) : y.points - x.points));

  for (const target of targets) {
    const prev = target.memberId;
    const prevMember = prev ? membersById.get(prev) : undefined;
    // On retire d'abord la tâche de l'ancien assigné pour ne pas fausser ses points engagés.
    assignments = assignments.map((a) => (a.id === target.id ? { ...a, memberId: null } : a));
    const pick = pickAssignee({ ...state, assignments }, target.dueDate);
    const reason: AssignReason =
      pick.memberId === null
        ? "no_one_present"
        : prevMember && prevMember.leftAt && target.dueDate > prevMember.leftAt
          ? "member_left"
          : "absence_reassign";

    const updated: Assignment = {
      ...target,
      memberId: pick.memberId,
      status: pick.memberId ? "pending" : "skipped",
      previousMemberId: prev ?? target.previousMemberId ?? null,
      assignedReason: reason,
    };
    assignments = assignments.map((a) => (a.id === target.id ? updated : a));

    if (pick.memberId && pick.memberId !== prev) {
      const fromName = prevMember?.name ?? "personne";
      notifications.push({
        memberId: pick.memberId,
        kind: "task_reassigned",
        assignmentId: target.id,
        message: `« ${target.title} » du ${target.dueDate} t'est réattribuée (${fromName} est absent·e).`,
      });
    } else if (!pick.memberId && target.status !== "skipped") {
      for (const m of state.members.filter((mm) => isMemberActive(mm, target.dueDate))) {
        notifications.push({
          memberId: m.id,
          kind: "no_one_present",
          assignmentId: target.id,
          message: `Personne n'est présent le ${target.dueDate} : « ${target.title} » est sautée.`,
        });
      }
    }
  }
  return { assignments, notifications };
}

/**
 * Déclare une absence et réattribue immédiatement les tâches concernées.
 * Lève une erreur si l'absence est invalide (fin < début, membre inconnu).
 */
export function declareAbsence(state: HouseholdState, absence: Absence): EngineResult & { absences: Absence[] } {
  if (absence.endDate < absence.startDate) throw new Error("La date de fin doit être après la date de début.");
  toDayNumber(absence.startDate);
  toDayNumber(absence.endDate);
  if (!state.members.some((m) => m.id === absence.memberId)) throw new Error("Colocataire inconnu.");
  const absences = [...state.absences, { ...absence, id: absence.id ?? newId("abs") }];
  const res = reassignUnavailable({ ...state, absences }, { from: absence.startDate });
  return { ...res, absences };
}

/** Annule une absence et retente les tâches qui avaient été sautées. */
export function cancelAbsence(state: HouseholdState, absenceId: string): EngineResult & { absences: Absence[] } {
  const absences = state.absences.filter((a) => a.id !== absenceId);
  const res = reassignUnavailable({ ...state, absences });
  return { ...res, absences };
}

// ---------------------------------------------------------------------------
// Départ d'un colocataire
// ---------------------------------------------------------------------------

/** En dessous, le bilan de départ n'est pas significatif. */
export const SHORT_STAY_DAYS = 7;

export interface DepartureSummary {
  memberId: string;
  /** Équité au moment du départ (100 % = pile sa part). */
  equityPercent: number;
  earnedPoints: number;
  presenceDays: number;
  /** "court" : moins de 7 jours de présence, pas assez pour juger. */
  verdict: "plus" | "juste" | "moins" | "court";
  /** Tâches à venir redistribuées : à qui elles vont. */
  reassigned: Array<{ assignmentId: string; title: string; dueDate: ISODate; points: number; toMemberId: string | null }>;
}

/**
 * Un colocataire quitte la coloc aujourd'hui.
 *  - leftAt = hier : il n'est plus présent à partir d'aujourd'hui (même s'il est arrivé aujourd'hui,
 *    leftAt < joinedAt signifie simplement « jamais présent », sans division par zéro) ;
 *  - toutes ses tâches pending à partir d'aujourd'hui sont redistribuées avec la règle habituelle ;
 *  - le bilan d'équité est calculé AVANT le départ.
 */
export function leaveHousehold(
  state: HouseholdState,
  memberId: string,
  today: ISODate,
): EngineResult & { members: Member[]; summary: DepartureSummary } {
  const member = state.members.find((m) => m.id === memberId);
  if (!member) throw new Error("Colocataire inconnu.");
  if (member.leftAt && member.leftAt < today) throw new Error("Ce colocataire a déjà quitté la coloc.");

  const before = computeScores(state, today);
  const mine = before.find((s) => s.memberId === memberId);
  const equityPercent = mine?.equityPercent ?? 100;

  const members = state.members.map((m) => (m.id === memberId ? { ...m, leftAt: addDays(today, -1) } : m));
  const res = reassignUnavailable({ ...state, members }, { from: today });

  const reassigned = state.assignments
    .filter((a) => a.memberId === memberId && a.status === "pending" && a.dueDate >= today)
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
    .map((a) => {
      const after = res.assignments.find((x) => x.id === a.id);
      return { assignmentId: a.id, title: a.title, dueDate: a.dueDate, points: a.points, toMemberId: after?.memberId ?? null };
    });

  return {
    ...res,
    members,
    summary: {
      memberId,
      equityPercent,
      earnedPoints: mine?.earnedPoints ?? 0,
      presenceDays: mine?.presenceDays ?? 0,
      verdict: (mine?.presenceDays ?? 0) < SHORT_STAY_DAYS ? "court" : equityPercent >= 103 ? "plus" : equityPercent >= 95 ? "juste" : "moins",
      reassigned,
    },
  };
}

/**
 * Re-répartit les tâches planifiées automatiquement à partir de `from` (incluses) jusqu'à `to`.
 * Sert quand l'équilibre change d'un coup (retour d'un coloc) : sans ça, le planning déjà
 * rempli pour les 14 prochains jours ignorerait le nouvel arrivant.
 * Ne touche ni aux tâches du jour, ni aux bonus, ni aux tâches faites / manquées.
 */
export function replanFrom(state: HouseholdState, from: ISODate, to: ISODate): EngineResult {
  const keep = state.assignments.filter((a) => !(a.status === "pending" && a.taskId && !a.isBonus && a.dueDate >= from));
  const before = new Map(state.assignments.filter((a) => !keep.includes(a)).map((a) => [`${a.taskId}|${a.dueDate}`, a.memberId]));
  const res = planAssignments({ ...state, assignments: keep }, from, to);
  // On ne notifie que ceux dont une tâche change réellement de main
  const notifications = res.notifications.filter((n) => {
    const a = res.assignments.find((x) => x.id === n.assignmentId);
    return a && before.get(`${a.taskId}|${a.dueDate}`) !== a.memberId;
  });
  return { assignments: res.assignments, notifications };
}

/**
 * Retour d'un ancien colocataire : nouvelle date d'arrivée, départ effacé.
 * Ses anciens points ne comptent plus (cf. computeScores) : il repart de la moyenne.
 */
export function rejoinHousehold(state: HouseholdState, memberId: string, today: ISODate): Member[] {
  return state.members.map((m) => (m.id === memberId ? { ...m, joinedAt: today, leftAt: null } : m));
}

// ---------------------------------------------------------------------------
// Exécution des tâches
// ---------------------------------------------------------------------------

/** Marque une tâche comme faite (avec preuve en attente de vote). */
export function completeAssignment(
  state: HouseholdState,
  assignmentId: string,
  byMemberId: string,
  on: ISODate,
): Assignment[] {
  return state.assignments.map((a) => {
    if (a.id !== assignmentId) return a;
    // Une tâche 'missed' reste 'missed' (pénalité) : son rattrapage est une nouvelle occurrence.
    if (a.status !== "pending") throw new Error("Cette tâche n'est plus à faire.");
    return { ...a, status: "done", completedBy: byMemberId, completedAt: on, proofStatus: "pending" };
  });
}

/**
 * Mode « J'ai pris de l'avance » : n'importe qui valide une tâche non planifiée
 * (ex : vider une poubelle pleine). Points × (1 + bonusRate).
 */
export function createBonusAssignment(
  state: HouseholdState,
  params: { title: string; basePoints: number; memberId: string; on: ISODate; taskId?: string | null },
): Assignment {
  const { bonusRate } = cfg(state);
  const m = state.members.find((mm) => mm.id === params.memberId);
  if (!m || !isMemberActive(m, params.on)) throw new Error("Colocataire inactif.");
  return {
    id: newId("bonus"),
    taskId: params.taskId ?? null,
    title: params.title,
    memberId: params.memberId,
    dueDate: params.on,
    points: Math.round(params.basePoints * (1 + bonusRate)),
    status: "done",
    isBonus: true,
    completedBy: params.memberId,
    completedAt: params.on,
    proofStatus: "pending",
    assignedReason: "bonus",
  };
}

/**
 * Tâches non faites à temps.
 *  - pending dont dueDate + graceDays < today → 'missed' + pénalité.
 *  - Ménage (chore) : une nouvelle occurrence est créée pour aujourd'hui et
 *    attribuée à un AUTRE présent (le fautif est exclu ; s'il est seul, il la garde).
 *  - Poubelle : pas de recréation (la collecte est passée).
 */
export function processOverdue(state: HouseholdState, today: ISODate): EngineResult {
  const config = cfg(state);
  const tasksById = new Map(state.tasks.map((t) => [t.id, t]));
  let assignments = state.assignments.map((a) => ({ ...a }));
  const notifications: Notification[] = [];

  const overdue = assignments.filter((a) => {
    if (a.status !== "pending" || !a.memberId) return false;
    const grace = (a.taskId && tasksById.get(a.taskId)?.graceDays) || 0;
    return addDays(a.dueDate, grace) < today;
  });

  for (const o of overdue) {
    const penalty = Math.round(o.points * config.missedPenaltyRate);
    assignments = assignments.map((a) => (a.id === o.id ? { ...a, status: "missed", penaltyPoints: penalty } : a));
    notifications.push({
      memberId: o.memberId!,
      kind: "task_missed",
      assignmentId: o.id,
      message: `« ${o.title} » n'a pas été faite à temps (−${penalty} pts).`,
    });

    const task = o.taskId ? tasksById.get(o.taskId) : undefined;
    if (task?.kind === "trash") continue;

    let pick = pickAssignee({ ...state, assignments }, today, { exclude: [o.memberId!] });
    if (!pick.memberId) pick = pickAssignee({ ...state, assignments }, today);
    const redo: Assignment = {
      id: newId(),
      taskId: null, // occurrence de rattrapage (évite le conflit d'unicité taskId+date)
      title: o.title,
      memberId: pick.memberId,
      dueDate: today,
      points: o.points,
      status: pick.memberId ? "pending" : "skipped",
      previousMemberId: o.memberId,
      assignedReason: pick.memberId ? "missed_reassign" : "no_one_present",
    };
    assignments.push(redo);
    if (pick.memberId) {
      notifications.push({
        memberId: pick.memberId,
        kind: "task_reassigned",
        assignmentId: redo.id,
        message: `« ${o.title} » n'a pas été faite : elle t'est confiée aujourd'hui.`,
      });
    }
  }
  return { assignments, notifications };
}

// ---------------------------------------------------------------------------
// Votes sur les preuves (miroir de resolve_proof() en SQL)
// ---------------------------------------------------------------------------

export interface Vote {
  voterId: string;
  vote: "approve" | "contest";
}

/**
 * - contestations > éligibles/2 → rejected
 * - majorité de contestation devenue impossible → validated
 * - échéance passée → rejected si contest > approve (et ≥1), sinon validated
 * - sinon pending
 * eligibleVoters = membres actifs hors auteur.
 */
export function resolveProof(votes: Vote[], eligibleVoters: number, deadlinePassed: boolean): ProofStatus {
  const approvals = votes.filter((v) => v.vote === "approve").length;
  const contests = votes.filter((v) => v.vote === "contest").length;
  if (eligibleVoters <= 0) return "validated";
  if (contests * 2 > eligibleVoters) return "rejected";
  if ((eligibleVoters - approvals) * 2 <= eligibleVoters) return "validated";
  if (deadlinePassed) return contests > approvals && contests >= 1 ? "rejected" : "validated";
  return "pending";
}

/** Libellé de statut pour la jauge. */
export function equityLabel(score: MemberScore, all: MemberScore[]): string {
  const lowest = [...all].sort((a, b) => a.allocationScore - b.allocationScore)[0];
  if (lowest && lowest.memberId === score.memberId && all.length > 1) return "Prochain sur la liste";
  if (score.equityPercent >= 90) return "À jour";
  return "En retard";
}
