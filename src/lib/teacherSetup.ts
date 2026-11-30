/**
 * Is a teacher set up enough to mark subject-wise attendance?
 *
 * A teacher login (Settings → Users) is linked to its Staff Directory record
 * by email. Attendance shows a teacher the subjects they teach on the Class
 * Timetable (or, as a fallback, the Subjects Taught on their staff profile).
 * Without either, the Subject box is empty — so we say exactly what's missing.
 */

export interface SetupStaff { id: string; name?: string; email?: string; role?: string; subjects?: string[] }
export interface SetupSlot { teacherId?: string }

export type SetupGap = "notLinked" | "noSubjects" | "noTimetable";

export const GAP_TEXT: Record<SetupGap, { title: string; ok: string; fix: string }> = {
  notLinked:   { title: "Login not linked to a staff profile", ok: "Linked to staff profile", fix: "Admin: in HR → Staff Directory, add this teacher with the same email as their login." },
  noSubjects:  { title: "No subjects on the staff profile", ok: "Subjects on staff profile", fix: "Admin: in HR → Staff Directory → Edit → Subjects Taught, pick the teacher's subjects." },
  noTimetable: { title: "Not assigned in the Class Timetable", ok: "Assigned in Class Timetable", fix: "Admin: in Academics → Class Timetable, set this teacher as Faculty on their periods." },
};

export const findStaffByEmail = <T extends SetupStaff>(staff: T[], email?: string | null): T | null => {
  const e = (email ?? "").trim().toLowerCase();
  return e ? staff.find(s => (s.email ?? "").trim().toLowerCase() === e) ?? null : null;
};

/** What's missing for this teacher (empty = ready). */
export function teacherSetupGaps(staff: SetupStaff | null, timetable: SetupSlot[]): SetupGap[] {
  if (!staff) return ["notLinked"];
  const gaps: SetupGap[] = [];
  if (!(staff.subjects ?? []).some(s => s.trim())) gaps.push("noSubjects");
  if (!timetable.some(t => t.teacherId === staff.id)) gaps.push("noTimetable");
  return gaps;
}
