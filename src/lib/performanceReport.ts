/**
 * Subject-wise and staff-wise performance for Academics → Monthly Report.
 *
 * Works on the same marks, students and period the page already loads:
 *  - A student's score in a subject = their marks in it this period, totalled
 *    (Σ obtained / Σ max). Absent marks are left out.
 *  - Pass = that score reaches the exam's pass mark (Σ pass / Σ max), or 50%
 *    when the marks carry no pass mark.
 *  - Subject-wise rows are class + board + subject.
 *  - Staff-wise: a teacher is linked to a class + board + subject by the Class
 *    Timetable (Faculty on that batch's periods). Two teachers on the same
 *    class/subject are both credited, and the row says it's shared.
 *  - Change = this period's average minus the previous period's.
 */

import { classNumberOf, teachingBoard } from "@/config/academics";
import { subjectKey } from "@/lib/subjects";

export interface PerfStudent { id: string; name: string; class?: string; board?: string }
export interface PerfMark {
  studentId: string; subject: string; marksObtained: number; maxMarks: number;
  passMarks?: number; status?: string;
}
export interface PerfBatch { id: string; name: string; board?: string }
export interface PerfSlot { classId: string; subjectName: string; teacherId?: string; teacherName?: string }
export interface PerfStaff { id: string; name: string; role?: string; status?: string }

export const DEFAULT_PASS_PCT = 50;

export interface SubjectRow {
  key: string;               // class|board|subject
  classNumber: string;
  board: string;
  subject: string;
  students: number;
  tests: number;
  avgPct: number;
  highest: { pct: number; name: string };
  lowest: { pct: number; name: string };
  passPct: number;           // % of students who passed
  passed: number;
  prevAvgPct: number | null;
  change: number | null;     // avgPct − prevAvgPct
}

const round = (n: number) => Math.round(n);
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
/**
 * One subject name for spellings people use for the same subject, so marks
 * entered as "Mathematics" match a timetable period called "Maths".
 */
const SUBJECT_ALIASES: Record<string, string> = {
  math: "maths", mathematics: "maths", "maths": "maths",
  "social science": "social", "social studies": "social", "social": "social",
};
export const matchSubjectKey = (subject?: string | null) => {
  const k = subjectKey(subject);
  return SUBJECT_ALIASES[k] ?? k;
};

/**
 * class | board | subject. Classes 1–5 are one batch for every board ("All
 * Boards"), while their students keep their own board — so their board is
 * left out of the key, letting the timetable and the marks meet.
 */
export const groupKey = (classNumber: string, board: string, subject: string) =>
  `${classNumber}|${teachingBoard(classNumber, (board ?? "").trim()).toLowerCase()}|${matchSubjectKey(subject)}`;

interface StudentScore { studentId: string; name: string; pct: number; passed: boolean; tests: number }

/** Each student's score per class/board/subject group. */
function scoresByGroup(marks: PerfMark[], students: Map<string, PerfStudent>) {
  const acc = new Map<string, Map<string, { got: number; max: number; pass: number; hasPass: boolean; tests: number }>>();
  const meta = new Map<string, { classNumber: string; board: string; subject: string }>();
  marks.forEach(m => {
    const st = students.get(m.studentId);
    if (!st || m.status === "Absent" || !(m.maxMarks > 0) || !subjectKey(m.subject)) return;
    const cn = classNumberOf(st.class), board = (st.board ?? "").trim();
    const k = groupKey(cn, board, m.subject);
    if (!meta.has(k)) meta.set(k, { classNumber: cn, board, subject: m.subject.trim() });
    const g = acc.get(k) ?? new Map();
    const s = g.get(m.studentId) ?? { got: 0, max: 0, pass: 0, hasPass: true, tests: 0 };
    s.got += Number(m.marksObtained) || 0;
    s.max += Number(m.maxMarks);
    if (typeof m.passMarks === "number" && m.passMarks >= 0) s.pass += m.passMarks; else s.hasPass = false;
    s.tests += 1;
    g.set(m.studentId, s);
    acc.set(k, g);
  });
  const out = new Map<string, StudentScore[]>();
  acc.forEach((g, k) => out.set(k, [...g.entries()].map(([sid, s]) => {
    const p = pct(s.got, s.max);
    const passLine = s.hasPass ? pct(s.pass, s.max) : DEFAULT_PASS_PCT;
    return { studentId: sid, name: students.get(sid)?.name ?? "", pct: p, passed: p >= passLine, tests: s.tests };
  })));
  return { scores: out, meta };
}

export function subjectWise(marks: PerfMark[], prevMarks: PerfMark[], students: PerfStudent[]): SubjectRow[] {
  const byId = new Map(students.map(s => [s.id, s]));
  const { scores, meta } = scoresByGroup(marks, byId);
  const prev = scoresByGroup(prevMarks, byId).scores;
  const rows: SubjectRow[] = [];
  scores.forEach((list, k) => {
    const m = meta.get(k)!;
    const sorted = [...list].sort((a, b) => b.pct - a.pct);
    const avg = list.reduce((t, s) => t + s.pct, 0) / list.length;
    const p = prev.get(k);
    const prevAvg = p?.length ? p.reduce((t, s) => t + s.pct, 0) / p.length : null;
    const passed = list.filter(s => s.passed).length;
    rows.push({
      key: k, ...m,
      students: list.length,
      tests: list.reduce((t, s) => t + s.tests, 0),
      avgPct: round(avg),
      highest: { pct: round(sorted[0].pct), name: sorted[0].name },
      lowest: { pct: round(sorted[sorted.length - 1].pct), name: sorted[sorted.length - 1].name },
      passPct: round(pct(passed, list.length)),
      passed,
      prevAvgPct: prevAvg === null ? null : round(prevAvg),
      change: prevAvg === null ? null : round(avg) - round(prevAvg),
    });
  });
  return rows.sort((a, b) =>
    Number(a.classNumber) - Number(b.classNumber) || a.board.localeCompare(b.board) || a.subject.localeCompare(b.subject));
}

export interface StaffGroup {
  row: SubjectRow | null; classNumber: string; board: string; subject: string; sharedWith: string[];
  /** When this group has no marks: the subjects that DO have marks in the same class (to spot a name mismatch). */
  marksFor?: string[];
}
export interface StaffRow {
  teacherId: string;
  teacherName: string;
  groups: StaffGroup[];          // every class/subject they teach on the timetable
  students: number;              // student-subject scores counted
  avgPct: number | null;
  passPct: number | null;
  prevAvgPct: number | null;
  change: number | null;
}

/**
 * Teachers from the Class Timetable, each with the class/board/subject groups
 * they teach and their students' results in them. `include` limits the groups
 * (e.g. to the page's Class / Board filters); teachers left with none are dropped.
 */
export function staffWise(
  rows: SubjectRow[], slots: PerfSlot[], batches: PerfBatch[], staff: PerfStaff[],
  include: (g: { classNumber: string; board: string }) => boolean = () => true,
): StaffRow[] {
  const batchById = new Map(batches.map(b => [b.id, b]));
  const rowByKey = new Map(rows.map(r => [r.key, r]));
  // teacher → group keys; group key → teacher ids
  const groupsOf = new Map<string, Map<string, { classNumber: string; board: string; subject: string }>>();
  const teachersOf = new Map<string, Set<string>>();
  const nameOf = new Map(staff.map(s => [s.id, s.name]));
  slots.forEach(s => {
    const b = batchById.get(s.classId);
    if (!b || !s.teacherId || !subjectKey(s.subjectName)) return;
    const cn = classNumberOf(b.name), board = (b.board ?? "").trim();
    const k = groupKey(cn, board, s.subjectName);
    if (!include({ classNumber: cn, board })) return;
    const g = groupsOf.get(s.teacherId) ?? new Map();
    if (!g.has(k)) g.set(k, { classNumber: cn, board, subject: s.subjectName.trim() });
    groupsOf.set(s.teacherId, g);
    teachersOf.set(k, (teachersOf.get(k) ?? new Set()).add(s.teacherId));
    if (!nameOf.has(s.teacherId) && s.teacherName) nameOf.set(s.teacherId, s.teacherName);
  });

  const out: StaffRow[] = [];
  groupsOf.forEach((groups, tid) => {
    const list: StaffGroup[] = [...groups.entries()].map(([k, g]) => ({
      ...g,
      row: rowByKey.get(k) ?? null,
      marksFor: rowByKey.has(k) ? undefined : rows
        .filter(r => r.classNumber === g.classNumber && groupKey(r.classNumber, r.board, "") === groupKey(g.classNumber, g.board, ""))
        .map(r => r.subject),
      sharedWith: [...(teachersOf.get(k) ?? [])].filter(id => id !== tid).map(id => nameOf.get(id) ?? id),
    })).sort((a, b) => Number(a.classNumber) - Number(b.classNumber) || a.subject.localeCompare(b.subject));
    const scored = list.filter(g => g.row);
    // Weighted by students, so a 40-student class counts more than a 5-student one.
    const n = scored.reduce((t, g) => t + g.row!.students, 0);
    const avg = n ? scored.reduce((t, g) => t + g.row!.avgPct * g.row!.students, 0) / n : null;
    const passed = scored.reduce((t, g) => t + g.row!.passed, 0);
    const withPrev = scored.filter(g => g.row!.prevAvgPct !== null);
    const pn = withPrev.reduce((t, g) => t + g.row!.students, 0);
    const prevAvg = pn ? withPrev.reduce((t, g) => t + g.row!.prevAvgPct! * g.row!.students, 0) / pn : null;
    // Change compares like with like: only the groups that have both periods.
    const curSame = pn ? withPrev.reduce((t, g) => t + g.row!.avgPct * g.row!.students, 0) / pn : null;
    out.push({
      teacherId: tid,
      teacherName: nameOf.get(tid) ?? tid,
      groups: list,
      students: n,
      avgPct: avg === null ? null : round(avg),
      passPct: n ? round(pct(passed, n)) : null,
      prevAvgPct: prevAvg === null ? null : round(prevAvg),
      change: prevAvg === null || curSame === null ? null : round(curSame) - round(prevAvg),
    });
  });
  return out.sort((a, b) => (b.avgPct ?? -1) - (a.avgPct ?? -1) || a.teacherName.localeCompare(b.teacherName));
}
