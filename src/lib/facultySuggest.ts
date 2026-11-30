/**
 * Faculty suggestion for a timetable period, from the staff records:
 * the teachers whose "Subjects Taught" has the period's subject and whose
 * "Classes Handled" has its class (and board).
 *
 *   one clear match        → fill it in
 *   several / none         → leave it to the admin (matches are listed first)
 *
 * A teacher with no "Classes Handled" at all counts only when they are the
 * single teacher of that subject.
 */

import { classNumberOf, teachingBoard } from "@/config/academics";
import { matchSubjectKey } from "@/lib/performanceReport";

export interface FacultyCandidate { id: string; name: string; subjects?: string[]; classes?: string[] }

/** Does a "Classes Handled" entry ("Class 10 · CBSE", "10", "Class 10") cover this class + board? */
function coversClass(entry: string, classNumber: string, board: string): boolean {
  const [clsPart, boardPart] = entry.split("·").map(s => s.trim());
  const cn = classNumberOf(clsPart);
  if (!cn || cn !== classNumberOf(classNumber)) return false;
  if (!boardPart) return true;   // class only — any board
  const norm = (b: string) => teachingBoard(cn, b).trim().toLowerCase();
  return norm(boardPart) === norm(board);
}

export function facultyMatches<T extends FacultyCandidate>(teachers: T[], subject: string, classNumber: string, board: string) {
  const key = matchSubjectKey(subject);
  if (!key) return { best: null as T | null, matching: [] as T[] };
  const bySubject = teachers.filter(t => (t.subjects ?? []).some(s => matchSubjectKey(s) === key));
  const byClass = bySubject.filter(t => (t.classes ?? []).some(c => coversClass(c, classNumber, board)));
  // Ranked: subject + class first, then subject-only teachers who list no classes.
  const subjectOnly = bySubject.filter(t => !(t.classes ?? []).length);
  const matching = [...byClass, ...subjectOnly];
  const best = byClass.length === 1 ? byClass[0]
    : byClass.length === 0 && bySubject.length === 1 && subjectOnly.length === 1 ? subjectOnly[0]
    : null;
  return { best, matching };
}
