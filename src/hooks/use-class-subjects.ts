"use client";

/**
 * Subjects to offer for a class (and board), from the Academics → Subjects
 * master list, so every subject picker uses the same names as the timetable,
 * staff profiles and attendance.
 *
 *  1. Subjects linked to a batch of this class (and board, when given).
 *  2. Nothing linked yet → every master subject (for that board when it has
 *     some, else all).
 *  3. Master list empty → the built-in list for the class (config/academics).
 *
 * `keep` adds values already saved on a record (e.g. an older entry's
 * "Mathematics"), so editing never silently drops them.
 */

import { useMemo } from "react";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { ALL_BOARDS, SUBJECTS_BY_CLASS_BAND, classNumberOf, subjectsForClass } from "@/config/academics";
import { subjectKey, subjectNames, type SubjectDoc } from "@/lib/subjects";

interface BatchDoc { id: string; name: string; board?: string }

/** Boards match when equal, or when either is blank / "All Boards" (Classes 1–5 are one batch). */
const anyBoard = (b?: string) => !b || b.trim().toLowerCase() === ALL_BOARDS.toLowerCase();
const sameBoard = (a?: string, b?: string) => anyBoard(a) || anyBoard(b) || a!.trim().toLowerCase() === b!.trim().toLowerCase();

/** Pure version, for tests and non-React callers. */
export function classSubjectOptions(
  subjects: SubjectDoc[], batches: BatchDoc[], classNumber?: string, board?: string, keep: string[] = [],
): { options: string[]; source: "linked" | "master" | "builtin" | "none" } {
  const cn = classNumberOf(classNumber);
  if (!cn) return { options: [], source: "none" };

  const batchIds = new Set(batches
    .filter(b => classNumberOf(b.name) === cn && sameBoard(b.board, board))
    .map(b => b.id));
  // Linking a subject to a batch is explicit, so it counts even if the subject was created under another board.
  const linked = subjects.filter(s => (s.classIds ?? []).some(id => batchIds.has(id)));

  let options: string[];
  let source: "linked" | "master" | "builtin";
  if (linked.length) { options = subjectNames(linked); source = "linked"; }
  else if (subjects.length) {
    const forBoard = anyBoard(board) ? [] : subjects.filter(s => !anyBoard(s.board) && sameBoard(s.board, board));
    options = subjectNames(forBoard.length ? forBoard : subjects);
    source = "master";
  } else { options = [...subjectsForClass(cn)]; source = "builtin"; }

  const have = new Set(options.map(subjectKey));
  keep.forEach(k => { if (k && !have.has(subjectKey(k))) { options.push(k); have.add(subjectKey(k)); } });
  return { options, source };
}

export function useClassSubjects(classNumber?: string, board?: string, keep: string[] = []) {
  const { currentBranch } = useBranch();
  const { data: subjects, loading: l1 } = useFirestoreCollection<SubjectDoc>("subjects", currentBranch);
  const { data: batches, loading: l2 } = useFirestoreCollection<BatchDoc>("classes", currentBranch);
  const keepKey = keep.join("|");
  const result = useMemo(
    () => classSubjectOptions(subjects, batches, classNumber, board, keep),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [subjects, batches, classNumber, board, keepKey],
  );
  /** Options for another class/board (e.g. while the class is being changed). */
  const optionsFor = (cls?: string, b?: string) => classSubjectOptions(subjects, batches, cls, b).options;
  /** Every subject, when no class is chosen: the master list, else the built-in one. */
  const all = useMemo(
    () => (subjects.length ? subjectNames(subjects) : [...new Set(Object.values(SUBJECTS_BY_CLASS_BAND).flat())]),
    [subjects],
  );
  return { ...result, optionsFor, all, loading: l1 || l2 };
}
