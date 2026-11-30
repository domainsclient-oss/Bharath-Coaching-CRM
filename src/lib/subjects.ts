/**
 * Subjects master list (Firestore `subjects`). It is the one place subjects are
 * created; the staff form, class timetable, online classes and exam reports
 * all pick from it.
 *
 * Staff keep `subjects` as a list of subject NAMES (as before), so older staff
 * records keep working. Names are matched without caring about case/spaces.
 */

export type SubjectType = "Theory" | "Practical" | "Both";

export interface SubjectDoc {
  id: string;
  name: string;
  classIds: string[];
  board: string;
  type: SubjectType;
  branchId: string;
}

export const subjectKey = (name?: string | null) => (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Unique subject names, A–Z (the same subject may exist for several boards). */
export function subjectNames(subjects: Pick<SubjectDoc, "name">[]): string[] {
  const byKey = new Map<string, string>();
  subjects.forEach(s => {
    const k = subjectKey(s.name);
    if (k && !byKey.has(k)) byKey.set(k, s.name.trim());
  });
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** The master-list spelling of `name`, or undefined if it isn't in the list. */
export function matchSubject(name: string, names: string[]): string | undefined {
  const k = subjectKey(name);
  return names.find(n => subjectKey(n) === k);
}

/** Does this staff member teach the subject? */
export function teaches(staff: { subjects?: string[] }, subjectName?: string): boolean {
  const k = subjectKey(subjectName);
  return !!k && (staff.subjects ?? []).some(s => subjectKey(s) === k);
}
