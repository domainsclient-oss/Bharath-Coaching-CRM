/**
 * Monthly attendance report for one student — the data behind the PDF.
 *
 * Built only from existing records:
 *  - `studentAttendance` — one record per student per day (Present / Absent /
 *    Half-Day / Leave). Since subject-wise marking, a record can also carry
 *    `subjects` — each subject's own mark (see lib/subjectAttendance.ts).
 *  - `workLogs` (Teaching Plans → Daily Work Done) — what was taught, per
 *    date, class, board and subject. This is the PORTION column.
 *
 * Subject columns: subjects marked for the student that month, plus subjects
 * taught to their class/board (only their own subjects when they have a
 * subject list). With no subjects at all there is one ATTENDANCE column.
 *
 * Each cell:
 *  - day marked subject-wise → that subject's own mark (blank if not marked);
 *  - day marked for the whole day (older records) → the day's mark under the
 *    subjects taught that day, or under every column if nothing was logged.
 *
 * One-subject report (`subject` given): only that column; only the days that
 * subject was marked (or, for whole-day records, taught per Daily Work Done);
 * totals count that subject's marks on those days.
 */

import { classNumberOf } from "@/config/academics";
import { subjectKey } from "@/lib/subjects";

export interface AttStudent {
  id: string;
  name: string;
  class?: string;
  board?: string;
  subjects?: string[];
}
export interface AttRecord {
  studentId: string;
  date: string;
  /** The day's status */
  status: string;
  /** Subject-wise marks, keyed by subjectKey — absent on whole-day records */
  subjects?: Record<string, { subject: string; status: string }>;
}
export interface AttWorkLog { date: string; classNumber?: string; board?: string; subject?: string; description?: string }

/** X = Present, A = Absent, H = Half-Day, L = Leave */
export type AttMark = "X" | "A" | "H" | "L";

export interface AttRow {
  date: string;              // YYYY-MM-DD
  portion: string;           // "" when nothing was logged
  marks: Record<string, AttMark | "">; // by column
}

export interface MonthlyAttendance {
  student: AttStudent;
  /** Set for a one-subject report (as chosen, e.g. "Maths") */
  subject?: string;
  month: number;             // 1–12
  year: number;
  columns: string[];
  rows: AttRow[];
  workingDays: number;
  present: number;
  absent: number;
  halfDay: number;
  leave: number;
}

export const ATTENDANCE_COLUMN = "ATTENDANCE";

const MARK: Record<string, AttMark> = { Present: "X", Absent: "A", "Half-Day": "H", Leave: "L" };

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

/** First and last YYYY-MM-DD of a month. */
export function monthRange(month: number, year: number) {
  const mm = String(month).padStart(2, "0");
  const last = new Date(year, month, 0).getDate();
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(last).padStart(2, "0")}` };
}

/** The 12 months of an academic year "2026-2027" (June → May). */
export function academicYearMonths(academicYear: string, startMonth = 6): { month: number; year: number }[] {
  const first = Number(academicYear.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((startMonth - 1 + i) % 12) + 1;
    return { month: m, year: m >= startMonth ? first : first + 1 };
  });
}

const sameClass = (log: AttWorkLog, s: AttStudent) =>
  classNumberOf(log.classNumber) === classNumberOf(s.class) &&
  (!log.board || !s.board || log.board === s.board);

export function buildMonthlyAttendance(
  student: AttStudent, records: AttRecord[], workLogs: AttWorkLog[], month: number, year: number,
  opts: { subject?: string } = {},
): MonthlyAttendance {
  const only = subjectKey(opts.subject);
  const { start, end } = monthRange(month, year);
  const inMonth = (d: string) => d >= start && d <= end;

  // One record per day (a re-saved day keeps the latest one read).
  const byDate = new Map<string, AttRecord>();
  records.filter(r => r.studentId === student.id && inMonth(r.date)).forEach(r => byDate.set(r.date, r));
  const subjectMarks = (d: string) => {
    const m = byDate.get(d)?.subjects;
    return m && Object.keys(m).length ? m : null;
  };

  const own = (student.subjects ?? []).map(subjectKey).filter(Boolean);
  const isOwn = (subject?: string) => only ? subjectKey(subject) === only : (!own.length || own.includes(subjectKey(subject)));
  const logs = workLogs.filter(l => inMonth(l.date) && sameClass(l, student) && isOwn(l.subject));

  // Columns by subject key (first-seen spelling), A–Z: subjects marked for this
  // student this month, plus subjects taught to the class.
  const colByKey = new Map<string, string>();
  const addCol = (name?: string, key = subjectKey(name)) => {
    if (key && !colByKey.has(key) && (!only || key === only)) colByKey.set(key, (name ?? "").trim().toUpperCase());
  };
  [...byDate.keys()].forEach(d => Object.entries(subjectMarks(d) ?? {}).forEach(([k, m]) => addCol(m.subject, k)));
  logs.forEach(l => addCol(l.subject));
  if (only) colByKey.set(only, (opts.subject ?? "").trim().toUpperCase());
  const colKeys = [...colByKey.keys()].sort((x, y) => colByKey.get(x)!.localeCompare(colByKey.get(y)!));
  const columns = colKeys.length ? colKeys.map(k => colByKey.get(k)!) : [ATTENDANCE_COLUMN];

  const taughtDates = new Set(logs.map(l => l.date));
  // The status that counts for a day: the subject's own mark (one-subject
  // report on a subject-wise day), otherwise the day's status.
  const statusFor = (d: string) => (only ? subjectMarks(d)?.[only]?.status : undefined) ?? byDate.get(d)?.status ?? "";
  const dates = [...byDate.keys()].sort().filter(d => {
    if (!only) return true;
    const sm = subjectMarks(d);
    return sm ? !!sm[only] : taughtDates.has(d);
  });

  const rows: AttRow[] = dates.map(date => {
    const dayLogs = logs.filter(l => l.date === date);
    const sm = subjectMarks(date);
    const marks: Record<string, AttMark | ""> = {};
    if (sm && colKeys.length) {
      colKeys.forEach(k => { marks[colByKey.get(k)!] = MARK[sm[k]?.status ?? ""] ?? ""; });
    } else {
      const mark = MARK[byDate.get(date)?.status ?? ""] ?? "";
      const taught = new Set(dayLogs.map(l => subjectKey(l.subject)).filter(k => colByKey.has(k)));
      if (colKeys.length) colKeys.forEach(k => { marks[colByKey.get(k)!] = taught.size === 0 || taught.has(k) ? mark : ""; });
      else marks[ATTENDANCE_COLUMN] = mark;
    }

    // "Algebra – Ex 2.1" (one subject) or "MATHS: Algebra; PHYSICS: Motion".
    const parts = dayLogs.filter(l => (l.description ?? "").trim()).map(l => {
      const d = (l.description ?? "").trim().replace(/\s+/g, " ");
      return columns.length > 1 && l.subject ? `${l.subject.trim().toUpperCase()}: ${d}` : d;
    });
    return { date, portion: [...new Set(parts)].join("; "), marks };
  });

  const statuses = dates.map(statusFor);
  const count = (st: string) => statuses.filter(v => v === st).length;
  return {
    student, month, year, columns, rows,
    ...(only ? { subject: opts.subject!.trim() } : {}),
    workingDays: statuses.length,
    present: count("Present"),
    absent: count("Absent"),
    halfDay: count("Half-Day"),
    leave: count("Leave"),
  };
}

const safePart = (s: string) => s.trim().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");

/** "Kavin_Chithambaram_Attendance_October_2026.pdf", or "Kavin_Chithambaram_Maths_Attendance_October_2026.pdf" */
export function attendanceFileName(name: string, month: number, year: number, subject?: string) {
  const parts = [safePart(name || "Student"), subject ? safePart(subject) : ""].filter(Boolean);
  return `${parts.join("_")}_Attendance_${MONTH_NAMES[month - 1]}_${year}.pdf`;
}

/**
 * Subjects to offer for a student: their profile subjects, or (when the
 * profile has none) the subjects taught to their class/board in the month.
 */
export function subjectsForStudent(student: AttStudent, workLogs: AttWorkLog[], month: number, year: number): string[] {
  const seen = new Map<string, string>();
  const add = (s?: string) => { const k = subjectKey(s); if (k && !seen.has(k)) seen.set(k, (s ?? "").trim()); };
  if (student.subjects?.length) student.subjects.forEach(add);
  else {
    const { start, end } = monthRange(month, year);
    workLogs.filter(l => l.date >= start && l.date <= end && sameClass(l, student)).forEach(l => add(l.subject));
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Does the student take this subject? (Everyone does when their profile lists no subjects.) */
export const takesSubject = (student: AttStudent, subject: string) =>
  !student.subjects?.length || student.subjects.some(s => subjectKey(s) === subjectKey(subject));

/** "10TH CBSE" */
export function classBoardLabel(s: AttStudent) {
  const n = classNumberOf(s.class);
  const ord = !n ? "" : ["11", "12", "13"].includes(n.slice(-2)) ? "TH"
    : n.endsWith("1") ? "ST" : n.endsWith("2") ? "ND" : n.endsWith("3") ? "RD" : "TH";
  return [n ? `${n}${ord}` : (s.class ?? "").toUpperCase(), (s.board ?? "").toUpperCase()].filter(Boolean).join(" ");
}
