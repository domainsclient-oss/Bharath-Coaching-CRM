/**
 * Subject-wise attendance.
 *
 * Still one `studentAttendance` record per student per day (same id, same
 * fields as before). Subject marks are added to it under `subjects`, keyed by
 * subject (subjectKey), e.g.
 *   subjects: { english: { subject: "English", status: "Present", ... },
 *               social:  { subject: "Social",  status: "Absent",  ... } }
 *
 * The record's day `status` — which the dashboard, student portal and other
 * reports read — is worked out from the subject marks:
 *   all Present → Present · all Leave → Leave
 *   none Present / Half-Day → Absent · otherwise (some) → Half-Day
 *
 * Records marked for the whole day (no `subjects`) keep working as before.
 */

import { subjectKey } from "@/lib/subjects";
import { dayKey, type DayKey } from "@/lib/timetableDay";

export type AttendanceStatus = "Present" | "Absent" | "Half-Day" | "Leave";

export interface SubjectMark {
  subject: string;           // display name, e.g. "English"
  status: AttendanceStatus;
  notes?: string;
  markedBy?: string;
  markedAt?: string;         // ISO
}

export type SubjectMarks = Record<string, SubjectMark>;

/** The day's status from its subject marks (null when there are none). */
export function dayStatusFrom(marks: SubjectMarks | undefined): AttendanceStatus | null {
  const list = Object.values(marks ?? {}).map(m => m.status);
  if (!list.length) return null;
  if (list.every(s => s === "Present")) return "Present";
  if (list.every(s => s === "Leave")) return "Leave";
  if (!list.some(s => s === "Present" || s === "Half-Day")) return "Absent";
  return "Half-Day";
}

/** Weekday key ("Mon") of a YYYY-MM-DD date. */
export function weekdayOf(date: string): DayKey | null {
  const d = new Date(`${date}T00:00:00`);
  return isNaN(d.getTime()) ? null : dayKey(d.toLocaleDateString("en-US", { weekday: "short" }));
}

export interface TimetableSlot {
  classId: string;
  day: string;
  timeSlot?: string;
  subjectId?: string;
  subjectName: string;
  teacherId?: string;
  teacherName?: string;
}

export interface DaySubject { key: string; name: string; teachers: { id?: string; name?: string }[]; times: string[] }

/**
 * Subjects on the timetable for a batch on a date, in time order, one entry
 * per subject (a subject taught twice that day appears once).
 */
export function timetableSubjects(slots: TimetableSlot[], classId: string, date: string): DaySubject[] {
  const day = weekdayOf(date);
  if (!day || !classId) return [];
  const bySubject = new Map<string, DaySubject>();
  slots
    .filter(s => s.classId === classId && dayKey(s.day) === day && subjectKey(s.subjectName))
    .sort((a, b) => (a.timeSlot ?? "").localeCompare(b.timeSlot ?? ""))
    .forEach(s => {
      const key = subjectKey(s.subjectName);
      const entry = bySubject.get(key) ?? { key, name: s.subjectName.trim(), teachers: [], times: [] };
      if (!entry.teachers.some(t => t.id === s.teacherId)) entry.teachers.push({ id: s.teacherId, name: s.teacherName });
      if (s.timeSlot) entry.times.push(s.timeSlot);
      bySubject.set(key, entry);
    });
  return [...bySubject.values()];
}
