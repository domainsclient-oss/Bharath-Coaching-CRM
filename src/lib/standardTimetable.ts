/**
 * Standard timetable — the fixed weekly "timeline chart" for a class and board
 * (e.g. STD 9TH (CBSE): Monday 7:00 PM – 8:30 PM Science …). One document per
 * class + board in `standardTimetables`, shown on the Class Timetable page and
 * in the student portal.
 */

import { teachingBoard } from "@/config/academics";

export const STANDARD_TIMETABLES = "standardTimetables";

export const WEEK_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type WeekDay = typeof WEEK_DAYS[number];

export interface StandardRow {
  day: WeekDay;
  /** 24-hour "HH:MM" */
  start: string;
  end: string;
  subject: string;
  /** Batch timetables (Class 10): a regular class or a test. Absent = Class. */
  kind?: "Class" | "Test";
  /** The teacher (Faculty) who takes this period — staff id + name at the time. Optional. */
  teacherId?: string;
  teacherName?: string;
}

/**
 * Who teaches what, from the Standard Timetables (class charts and Class 10
 * batch charts): one entry per row that has a Faculty. Shaped like the weekly
 * timetable's slots + batches, so Staff Performance reads both the same way.
 */
export function facultySlots(docs: StandardTimetableDoc[]) {
  const batches = docs.map(d => ({ id: d.id, name: `Class ${d.classNumber}`, board: d.board }));
  const slots = docs.flatMap(d => (d.rows ?? [])
    .filter(r => r.teacherId && r.subject)
    .map(r => ({ classId: d.id, subjectName: r.subject, teacherId: r.teacherId!, teacherName: r.teacherName ?? "" })));
  return { batches, slots };
}

/** A row ready for Firestore: no undefined fields (Firestore rejects them). */
export function cleanRow(r: StandardRow): StandardRow {
  const out: StandardRow = { day: r.day, start: r.start, end: r.end, subject: r.subject.trim() };
  if (r.kind) out.kind = r.kind;
  if (r.teacherId) { out.teacherId = r.teacherId; out.teacherName = r.teacherName ?? ""; }
  return out;
}

export interface StandardTimetableDoc {
  id: string;
  classNumber: string;
  board: string;
  rows: StandardRow[];
  branchId: string;
  /** Set on a Class 10 batch timetable ("1" | "2" | "3"). */
  batch?: string;
}

/** One document per branch + class + board. Classes 1–5 share one chart for every board. */
export const standardDocId = (branchId: string, classNumber: string, board: string) =>
  `${branchId}_${classNumber}_${teachingBoard(classNumber, board)}`.replace(/[\/\s]+/g, "-");

/** A Class 10 batch's own timetable: the class document id + "_batch-<n>". */
export const batchTimetableDocId = (branchId: string, classNumber: string, board: string, batch: string) =>
  `${standardDocId(branchId, classNumber, board)}_batch-${batch}`;

/** "19:00" → "7:00 PM" */
export function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const mer = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${mer}`;
}

export const timeRange = (r: Pick<StandardRow, "start" | "end">) => `${to12h(r.start)} – ${to12h(r.end)}`;

/** Monday → Sunday, then by start time. */
export const sortRows = (rows: StandardRow[]) =>
  [...rows].sort((a, b) =>
    WEEK_DAYS.indexOf(a.day) - WEEK_DAYS.indexOf(b.day) || a.start.localeCompare(b.start));

/** Starting charts. Written once, the first time that class + board is opened; editable afterwards. */
export const PRESETS: Record<string, StandardRow[]> = {
  "9|CBSE": [
    { day: "Monday",    start: "19:00", end: "20:30", subject: "Science" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "Social" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "Maths" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "Science" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "Social" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "Maths" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "Science" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "Social" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "English" },
    { day: "Sunday",    start: "08:00", end: "09:30", subject: "Maths" },
    { day: "Sunday",    start: "10:00", end: "11:30", subject: "English" },
  ],
  "6|CBSE": [
    { day: "Monday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Monday",    start: "19:00", end: "20:30", subject: "Science" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "Social" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "English" },
    { day: "Wednesday", start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "Science" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "Social" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "English" },
    { day: "Friday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "Science" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "Social" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "English" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "6|SAMACHEER": [
    { day: "Monday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Monday",    start: "19:00", end: "20:30", subject: "Social" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "Science" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Wednesday", start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "Social" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "Science" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Friday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "Social" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "Science" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "7|CBSE": [
    { day: "Monday",    start: "17:30", end: "19:00", subject: "Science" },
    { day: "Monday",    start: "19:00", end: "20:30", subject: "Maths" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "English" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "Social" },
    { day: "Wednesday", start: "17:30", end: "19:00", subject: "Science" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "Maths" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "English" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "Social" },
    { day: "Friday",    start: "17:30", end: "19:00", subject: "Science" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "Maths" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "English" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "Social" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "7|SAMACHEER": [
    { day: "Monday",    start: "17:30", end: "19:00", subject: "Science" },
    { day: "Monday",    start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "Social" },
    { day: "Wednesday", start: "17:30", end: "19:00", subject: "Science" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "Social" },
    { day: "Friday",    start: "17:30", end: "19:00", subject: "Science" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "Social" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "8|CBSE": [
    { day: "Monday",    start: "17:30", end: "19:00", subject: "Social" },
    { day: "Monday",    start: "19:00", end: "20:30", subject: "English" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "Science" },
    { day: "Wednesday", start: "17:30", end: "19:00", subject: "Social" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "English" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "Science" },
    { day: "Friday",    start: "17:30", end: "19:00", subject: "Social" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "English" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "Science" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "8|SAMACHEER": [
    { day: "Monday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Monday",    start: "19:00", end: "20:30", subject: "Social" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "Science" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Wednesday", start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "Social" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "Science" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Friday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "Social" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "Science" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "9|SAMACHEER": [
    { day: "Monday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Monday",    start: "19:00", end: "20:30", subject: "Social" },
    { day: "Tuesday",   start: "17:30", end: "19:00", subject: "Science" },
    { day: "Tuesday",   start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Wednesday", start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Wednesday", start: "19:00", end: "20:30", subject: "Social" },
    { day: "Thursday",  start: "17:30", end: "19:00", subject: "Science" },
    { day: "Thursday",  start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Friday",    start: "17:30", end: "19:00", subject: "Maths" },
    { day: "Friday",    start: "19:00", end: "20:30", subject: "Social" },
    { day: "Saturday",  start: "17:30", end: "19:00", subject: "Science" },
    { day: "Saturday",  start: "19:00", end: "20:30", subject: "English / Tamil" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "11|CBSE": [
    { day: "Monday",    start: "19:00", end: "20:00", subject: "Physics" },
    { day: "Monday",    start: "20:00", end: "21:00", subject: "Maths" },
    { day: "Tuesday",   start: "19:00", end: "20:00", subject: "Chemistry" },
    { day: "Wednesday", start: "19:00", end: "20:00", subject: "Physics" },
    { day: "Wednesday", start: "20:00", end: "21:00", subject: "Maths" },
    { day: "Thursday",  start: "19:00", end: "20:00", subject: "Chemistry" },
    { day: "Friday",    start: "19:00", end: "20:00", subject: "Physics" },
    { day: "Friday",    start: "20:00", end: "21:00", subject: "Maths" },
    { day: "Saturday",  start: "19:00", end: "20:00", subject: "Chemistry" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
  "11|SAMACHEER": [
    { day: "Monday",    start: "19:00", end: "20:00", subject: "Physics" },
    { day: "Tuesday",   start: "19:00", end: "20:00", subject: "Chemistry" },
    { day: "Tuesday",   start: "20:00", end: "21:00", subject: "Maths" },
    { day: "Wednesday", start: "19:00", end: "20:00", subject: "Physics" },
    { day: "Thursday",  start: "19:00", end: "20:00", subject: "Chemistry" },
    { day: "Thursday",  start: "20:00", end: "21:00", subject: "Maths" },
    { day: "Friday",    start: "19:00", end: "20:00", subject: "Physics" },
    { day: "Saturday",  start: "19:00", end: "20:00", subject: "Chemistry" },
    { day: "Saturday",  start: "20:00", end: "21:00", subject: "Maths" },
    { day: "Sunday",    start: "09:30", end: "11:30", subject: "Unit Test" },
  ],
};

export const presetFor = (classNumber: string, board: string) =>
  PRESETS[`${classNumber}|${teachingBoard(classNumber, board)}`] ?? null;
