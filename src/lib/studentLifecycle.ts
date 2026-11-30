/**
 * Student lifecycle — the only place a student's status changes.
 *
 *   Active ──promote──▶ next class … Class 12 ──complete──▶ Alumni
 *   Active ──discontinue──▶ Discontinued  (+ an enquiry in Leads)
 *   Discontinued ──reactivate──▶ Active   (same record, new class)
 *
 * Every change appends an entry to `students.history`, so admission, every
 * class the student moved through, a break and a return are all kept. Earlier
 * fields (admissionDate, discontinuedReason …) are never cleared.
 */

import { arrayUnion } from "firebase/firestore";
import { addDocument, getDocument, updateDocument } from "@/services/firestoreService";
import { classNumberOf } from "@/config/academics";
import { academicYearOf, nextAcademicYear } from "@/config/academicYear";
import { completionDateFor, type AcademicCalendar } from "@/lib/academicCalendar";

/** The academic level a student must finish to become an alumnus. */
export const FINAL_CLASS = "12";

export type StudentStatus = "Active" | "Discontinued" | "Alumni";
export type HistoryType = "admitted" | "promoted" | "completed" | "discontinued" | "reactivated";

export interface HistoryEntry {
  type: HistoryType;
  /** YYYY-MM-DD the change took effect */
  date: string;
  /** ISO time it was recorded */
  at: string;
  fromClass?: string;
  toClass?: string;
  /** Academic year the change moved the student from / to, e.g. "2026-2027" */
  fromYear?: string;
  toYear?: string;
  board?: string;
  mode?: string;
  note?: string;
  by?: string;
}

/**
 * A finished academic year, frozen when the student is promoted out of it (or
 * completes / leaves for Alumni). Appended to `students.academicRecords` and
 * never edited afterwards, so earlier years always stay as they were.
 */
export interface AcademicRecord {
  academicYear: string;
  class: string;
  board?: string;
  mode?: string;
  medium?: string;
  subjects?: string[];
  school?: string;
  appNo?: string;
  admissionDate?: string;
  /** How the year ended */
  outcome: "Promoted" | "Completed";
  /** Class moved to (Promoted only) */
  toClass?: string;
  toYear?: string;
  /** YYYY-MM-DD the year was closed */
  date: string;
  /** ISO time it was recorded */
  at: string;
  by?: string;
}

export interface LifecycleStudent {
  id: string;
  name: string;
  class: string;
  board?: string;
  mode?: string;
  status?: string;
  parentName?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  subjects?: string[];
  admissionDate?: string;
  appNo?: string;
  medium?: string;
  school?: string;
  /** Current academic year, e.g. "2026-2027" */
  academicYear?: string;
  academicRecords?: AcademicRecord[];
  leadId?: string;
  history?: HistoryEntry[];
  /** Kept out of the automatic Class 12 → Alumni move (repeating, results pending …). */
  alumniHold?: boolean;
  alumniHoldReason?: string;
  branchId: string;
}

/**
 * The academic year a student is in. Records saved before academic years
 * existed have none, so it is taken from the given date (default today).
 */
export const academicYearOfStudent = (s: Pick<LifecycleStudent, "academicYear">, date?: string) =>
  s.academicYear || academicYearOf(date);

const pad = (n: number) => String(n).padStart(2, "0");
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Firestore rejects undefined values anywhere in a write, including inside array items. */
const clean = <T extends Record<string, unknown>>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as T;

const entry = (e: Omit<HistoryEntry, "at">): HistoryEntry => clean({ ...e, at: new Date().toISOString() });

/** Freeze the year the student is finishing, exactly as it is now. */
const academicRecord = (
  s: LifecycleStudent,
  close: { outcome: AcademicRecord["outcome"]; date: string; toClass?: string; toYear?: string; by?: string },
): AcademicRecord => clean({
  academicYear: academicYearOfStudent(s, close.date),
  class: classNumberOf(s.class),
  board: s.board,
  mode: s.mode,
  medium: s.medium,
  subjects: s.subjects?.length ? s.subjects : undefined,
  school: s.school,
  appNo: s.appNo,
  admissionDate: s.admissionDate ? String(s.admissionDate).slice(0, 10) : undefined,
  ...close,
  at: new Date().toISOString(),
}) as AcademicRecord;

export const isFinalClass = (cls?: string) => classNumberOf(cls) === FINAL_CLASS;

/** "10" → "11"; "" once the student is in the final class. */
export function nextClass(cls?: string): string {
  const n = Number(classNumberOf(cls));
  if (!n || String(n) === FINAL_CLASS) return "";
  return String(n + 1);
}

/**
 * The history to show for a student. Records made before history existed get
 * an "admitted" entry from their admission date, so the timeline always starts
 * at the beginning.
 */
export function historyOf(s: LifecycleStudent & { discontinuedDate?: string; discontinuedReason?: string }): HistoryEntry[] {
  const h = [...(s.history ?? [])];
  if (!h.some(e => e.type === "admitted") && s.admissionDate) {
    h.push({ type: "admitted", date: String(s.admissionDate).slice(0, 10), at: "", toClass: classNumberOf(s.class), board: s.board, mode: s.mode });
  }
  if (s.status === "Discontinued" && !h.some(e => e.type === "discontinued") && s.discontinuedDate) {
    h.push({ type: "discontinued", date: s.discontinuedDate, at: "", fromClass: classNumberOf(s.class), note: s.discontinuedReason });
  }
  return h.sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at));
}

// ─── Transitions ──────────────────────────────────────────────────────────────

/**
 * Active student → Alumni, from whatever class they are in (e.g. a student who
 * leaves the academy after Class 10). Keeps their class as the one they left from.
 */
export async function moveToAlumni(s: LifecycleStudent, opts: { date?: string; by?: string } = {}) {
  if (s.status && s.status !== "Active") throw new Error(`${s.name} is ${s.status}; only Active students can be moved to alumni.`);
  const date = opts.date ?? todayKey();
  const year = academicYearOfStudent(s, date);
  await updateDocument("students", s.id, {
    status: "Alumni",
    completedDate: date,
    passingYear: Number(date.slice(0, 4)),
    academicYear: year,
    academicRecords: arrayUnion(academicRecord(s, { outcome: "Completed", date, by: opts.by })),
    history: arrayUnion(entry({ type: "completed", date, fromClass: classNumberOf(s.class), fromYear: year, board: s.board, mode: s.mode, by: opts.by })),
  } as any);
}

/** Class 12 finished → Alumni. Refuses anything below the final class. */
export async function completeStudent(s: LifecycleStudent, opts: { date?: string; by?: string } = {}) {
  if (!isFinalClass(s.class)) throw new Error(`Only Class ${FINAL_CLASS} students can complete and become alumni.`);
  await moveToAlumni(s, opts);
}

// ─── Automatic year-end completion ────────────────────────────────────────────
//
// A Class 12 student moves to Alumni the day after their completion date:
// the date set for their board that year, else the date for the year, else
// 31 May. All set in Settings → Academic Year (see academicCalendar.ts).
// A student on "Hold" (repeating, supplementary exam, results pending …) is
// never moved automatically; the admin completes them by hand.

/**
 * The academic year saved on the student. Older records without one are never
 * guessed at (the admission year says nothing about when they reached Class
 * 12), so they are left for the admin to complete by hand.
 */
export function knownAcademicYear(s: Pick<LifecycleStudent, "academicYear">): string {
  return /^\d{4}-\d{4}$/.test(s.academicYear ?? "") ? s.academicYear! : "";
}

/** Active Class 12 student with a known year: the ones the year-end move looks at. */
const isFinalClassCandidate = (s: LifecycleStudent) =>
  (s.status || "Active") === "Active" && isFinalClass(s.class) && !!knownAcademicYear(s);

/** When this student completes Class 12, or "" when that can't be known. */
export function finalClassCompletionDate(s: LifecycleStudent, cal: AcademicCalendar): string {
  return isFinalClassCandidate(s) ? completionDateFor(cal, knownAcademicYear(s), s.board) : "";
}

/** Active, not on hold, and past their completion date. */
export function hasFinishedFinalClass(s: LifecycleStudent, cal: AcademicCalendar, today = todayKey()): boolean {
  if (s.alumniHold) return false;
  const date = finalClassCompletionDate(s, cal);
  return !!date && today > date;
}

/**
 * Class 12 students (not on hold) whose completion date falls between today
 * and today + `days`. For the dashboard reminder.
 */
export function upcomingFinalClass(students: LifecycleStudent[], cal: AcademicCalendar, days = 7, today = todayKey()) {
  const until = new Date(`${today}T00:00:00`);
  until.setDate(until.getDate() + days);
  const last = todayKey(until);
  return students
    .filter(s => !s.alumniHold)
    .map(s => ({ student: s, date: finalClassCompletionDate(s, cal) }))
    .filter(x => !!x.date && x.date >= today && x.date <= last);
}

/**
 * Class 12 students (not on hold) still Active whose completion date is past
 * or within the next `days` days. Past ones are normally moved at once by the
 * automatic check; any left over (no admin has opened the app, a failed
 * write …) stay listed so nothing gets stuck.
 */
export function dueFinalClass(students: LifecycleStudent[], cal: AcademicCalendar, days = 7, today = todayKey()) {
  const until = new Date(`${today}T00:00:00`);
  until.setDate(until.getDate() + days);
  const last = todayKey(until);
  return students
    .filter(s => !s.alumniHold)
    .map(s => ({ student: s, date: finalClassCompletionDate(s, cal), overdue: false }))
    .filter(x => !!x.date && x.date <= last)
    .map(x => ({ ...x, overdue: today > x.date }));
}

/** Class 12 students on hold. */
export const heldFinalClass = (students: LifecycleStudent[]) =>
  students.filter(s => s.alumniHold && isFinalClassCandidate(s));

/**
 * Moves every Class 12 student past their completion date to Alumni, dated
 * that day. Safe to run repeatedly: once moved, a student is no longer Active
 * and is skipped. Returns the students moved.
 */
export async function autoCompleteFinalClass(students: LifecycleStudent[], cal: AcademicCalendar, by = "Automatic (year end)") {
  const today = todayKey();
  const due = students.filter(s => hasFinishedFinalClass(s, cal, today));
  const moved: LifecycleStudent[] = [];
  for (const s of due) {
    try {
      await moveToAlumni(s, { date: finalClassCompletionDate(s, cal), by });
      moved.push(s);
    } catch (err) {
      console.error(`[autoCompleteFinalClass] ${s.name}:`, err);
    }
  }
  return moved;
}

/** Keep a Class 12 student out of the automatic move, or release them. */
export async function setAlumniHold(s: LifecycleStudent, hold: boolean, opts: { reason?: string; by?: string } = {}) {
  await updateDocument("students", s.id, (hold
    ? { alumniHold: true, alumniHoldReason: opts.reason?.trim() ?? "", alumniHoldBy: opts.by ?? "", alumniHoldDate: todayKey() }
    : { alumniHold: false, alumniHoldReason: "", alumniHoldBy: "", alumniHoldDate: "" }) as any);
}

/** Move up one class; a Class 12 student is completed (→ Alumni) instead. Returns the new status. */
export async function promoteStudent(s: LifecycleStudent, opts: { date?: string; by?: string } = {}): Promise<StudentStatus> {
  if (s.status && s.status !== "Active") throw new Error(`${s.name} is ${s.status}; only Active students can be promoted.`);
  if (isFinalClass(s.class)) {
    await completeStudent(s, opts);
    return "Alumni";
  }
  const to = nextClass(s.class);
  if (!to) throw new Error(`${s.name} has no class set.`);
  const date = opts.date ?? todayKey();
  const fromYear = academicYearOfStudent(s, date);
  const toYear = nextAcademicYear(fromYear);
  // Same student document: the finished year is appended to academicRecords,
  // then class and academic year move on. Nothing earlier is overwritten.
  await updateDocument("students", s.id, {
    class: to,
    academicYear: toYear,
    academicRecords: arrayUnion(academicRecord(s, { outcome: "Promoted", date, toClass: to, toYear, by: opts.by })),
    history: arrayUnion(entry({ type: "promoted", date, fromClass: classNumberOf(s.class), toClass: to, fromYear, toYear, board: s.board, mode: s.mode, by: opts.by })),
  } as any);
  return "Active";
}

/**
 * Put a discontinued student into Leads, or reopen the one already linked —
 * never a second lead for the same student. Returns the enquiry id. Safe to
 * call more than once.
 *
 * The lead starts in the "Discontinued" pipeline column (not "New") and carries
 * `discontinued: true`, which keeps it marked red as staff work it through the
 * pipeline, until the student is reactivated.
 */
export async function ensureLeadForStudent(
  s: LifecycleStudent & { discontinuedReason?: string; discontinuedDate?: string },
): Promise<string> {
  const year = academicYearOfStudent(s, s.discontinuedDate);
  const note = `Discontinued student${s.discontinuedDate ? ` (left ${s.discontinuedDate})` : ""}` +
    `${s.discontinuedReason ? ` — reason: ${s.discontinuedReason}` : ""}. Was in Class ${classNumberOf(s.class)}${s.board ? ` ${s.board}` : ""}, ${year}.`;

  // Details about the discontinuation, copied onto the lead so it reads on its own.
  const discontinuedInfo = clean({
    status: "Discontinued",
    discontinued: true,
    discontinuedDate: s.discontinuedDate,
    discontinuedReason: s.discontinuedReason,
    academicYear: year,
    appNo: s.appNo,
    admissionDate: s.admissionDate ? String(s.admissionDate).slice(0, 10) : undefined,
    studentId: s.id,
  });

  const existing = s.leadId ? await getDocument<{ notes?: string }>("enquiries", s.leadId) : null;
  if (s.leadId && existing) {
    // Staff notes on the lead are kept; this discontinuation is added below them.
    const notes = existing.notes?.includes(note) ? existing.notes
      : [existing.notes?.trim(), note].filter(Boolean).join("\n\n");
    await updateDocument("enquiries", s.leadId, { ...discontinuedInfo, notes });
    return s.leadId;
  }

  const lead = await addDocument("enquiries", clean({
    ...discontinuedInfo,
    enquiryNo: `ENQ-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
    name: s.name,
    classInterested: classNumberOf(s.class),
    class: classNumberOf(s.class),
    board: s.board ?? "",
    mode: s.mode ?? "",
    parentName: s.parentName ?? "",
    phone: s.phone ?? "",
    whatsapp: s.whatsapp || s.phone || "",
    email: s.email ?? "",
    subjects: s.subjects ?? [],
    source: "Old Students",
    notes: note,
    branchId: s.branchId,
  }));
  await updateDocument("students", s.id, { leadId: lead.id });
  return lead.id;
}

/** Discontinue (status + the existing fee fields) and move the student to Leads. */
export async function discontinueStudent(
  s: LifecycleStudent,
  details: { reason: string; date: string; extra?: Record<string, unknown>; by?: string },
): Promise<string> {
  await updateDocument("students", s.id, {
    ...clean(details.extra ?? {}),
    status: "Discontinued",
    discontinuedReason: details.reason,
    discontinuedDate: details.date,
    history: arrayUnion(entry({ type: "discontinued", date: details.date, fromClass: classNumberOf(s.class), board: s.board, mode: s.mode, note: details.reason, by: details.by })),
  } as any);
  return ensureLeadForStudent({ ...s, discontinuedReason: details.reason, discontinuedDate: details.date });
}

/** A discontinued student returns: same record, chosen class/board/mode, Active again. */
export async function reactivateStudent(
  s: LifecycleStudent,
  to: { class: string; board: string; mode: string; date?: string; note?: string; by?: string },
) {
  const date = to.date ?? todayKey();
  await updateDocument("students", s.id, {
    status: "Active",
    class: classNumberOf(to.class),
    board: to.board,
    mode: to.mode,
    reactivatedDate: date,
    academicYear: academicYearOf(date),
    history: arrayUnion(entry({
      type: "reactivated", date, fromClass: classNumberOf(s.class), toClass: classNumberOf(to.class),
      toYear: academicYearOf(date), board: to.board, mode: to.mode, note: to.note, by: to.by,
    })),
  } as any);
  if (s.leadId) {
    // Back as a student: the lead is closed and no longer shown as discontinued.
    await updateDocument("enquiries", s.leadId, { status: "Admitted", discontinued: false }).catch(() => { /* lead deleted — nothing to update */ });
  }
}
