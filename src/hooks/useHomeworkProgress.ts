"use client";

/**
 * Live submission progress for homework, worked out from the students and the
 * teacher's check rather than typed in by the admin:
 *
 *   - Total      = active students in the homework's class
 *   - Student tick (student portal) = "I've done it" — a claim, not proof.
 *                  `studentHomework/{studentId}.data[homeworkId] === true`,
 *                  with the tick time in `.doneAt[homeworkId]`.
 *   - Teacher check (admin Homework page) = `homework/{id}.review[studentId]`
 *                  → { status: "verified" | "notDone", remark?, by?, at }
 *   - Submitted  = students the teacher has VERIFIED (a tick alone doesn't count)
 *   - Status     = Submitted when every student is verified, Overdue once the
 *                  due date has passed, otherwise Pending
 *
 * Each student is in one of four states:
 *   verified  teacher checked the work ✓
 *   toCheck   student ticked, teacher hasn't checked yet
 *   redo      teacher marked "Not done" (and the student hasn't ticked again since)
 *   notDone   no tick, no check
 * A tick made after the due date is flagged `late`.
 *
 * Class matching is the same as the student Homework page (normalised class
 * name; homework with no class goes to every student), so the counts agree
 * with what students actually see.
 */

import { useMemo } from "react";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { normalizeClassName } from "@/hooks/useStudentRecord";
import { localDateKey } from "@/lib/workLogs";

export type HomeworkStatus = "Pending" | "Submitted" | "Overdue";
export type StudentHomeworkState = "verified" | "toCheck" | "redo" | "notDone";

export interface HomeworkReview {
  status?: "verified" | "notDone";
  remark?: string;
  by?: string;
  /** ISO time of the teacher's check. */
  at?: string;
}

export interface HomeworkStudent {
  id: string;
  name: string;
  rollNo?: string;
  state: StudentHomeworkState;
  /** Ticked after the due date. */
  late: boolean;
  /** ISO time the student ticked it, when known. */
  doneAt?: string;
  remark?: string;
}

export interface HomeworkProgress {
  total: number;
  /** Verified by the teacher. */
  submitted: number;
  /** Ticked by the student, waiting for the teacher's check. */
  toCheck: number;
  status: HomeworkStatus;
  /** Every student in the class, with their state. */
  students: HomeworkStudent[];
  /** Verified students. */
  done: HomeworkStudent[];
  /** Everyone not verified yet. */
  notDone: HomeworkStudent[];
}

interface StudentDoc { id: string; name: string; class?: string; status?: string; rollNo?: string }
interface TickDoc { id: string; data?: Record<string, boolean>; doneAt?: Record<string, string> }

export function homeworkStatus(total: number, submitted: number, dueDate?: string): HomeworkStatus {
  if (total > 0 && submitted >= total) return "Submitted";
  if (dueDate && dueDate < localDateKey()) return "Overdue";
  return "Pending";
}

/** Local YYYY-MM-DD of an ISO time. */
const dayOf = (iso: string) => localDateKey(new Date(iso));

/** One student's state for one homework, from their tick and the teacher's check. */
export function studentHomeworkState(
  ticked: boolean, doneAt: string | undefined, review: HomeworkReview | undefined, dueDate?: string,
): { state: StudentHomeworkState; late: boolean } {
  const late = ticked && !!doneAt && !!dueDate && dayOf(doneAt) > dueDate;
  if (review?.status === "verified") return { state: "verified", late };
  if (review?.status === "notDone") {
    // Ticking again after the teacher's "Not done" asks for a fresh check.
    const tickedAgain = ticked && !!doneAt && (!review.at || doneAt > review.at);
    return { state: tickedAgain ? "toCheck" : "redo", late };
  }
  return { state: ticked ? "toCheck" : "notDone", late };
}

export function useHomeworkProgress(
  items: { id: string; className?: string; dueDate?: string; review?: Record<string, HomeworkReview> }[],
  branchId: string | null | undefined,
) {
  const { data: students, loading: studentsLoading } = useFirestoreCollection<StudentDoc>("students", branchId);
  // One small doc per student, keyed by student id (no branchId on it).
  const { data: ticks, loading: ticksLoading } = useFirestoreCollection<TickDoc>(
    "studentHomework", branchId, { filterByBranch: false, orderByField: "updatedAt" });

  const progress = useMemo(() => {
    const active = students.filter(s => !s.status || s.status === "Active");
    const tickOf = new Map(ticks.map(t => [t.id, t]));
    const byName = (a: HomeworkStudent, b: HomeworkStudent) => a.name.localeCompare(b.name);

    const map = new Map<string, HomeworkProgress>();
    items.forEach(hw => {
      const cls = hw.className ? normalizeClassName(hw.className) : "";
      const inClass = cls ? active.filter(s => normalizeClassName(s.class) === cls) : active;
      const rows: HomeworkStudent[] = inClass.map(s => {
        const t = tickOf.get(s.id);
        const ticked = !!t?.data?.[hw.id];
        const doneAt = ticked ? t?.doneAt?.[hw.id] : undefined;
        const review = hw.review?.[s.id];
        const { state, late } = studentHomeworkState(ticked, doneAt, review, hw.dueDate);
        return { id: s.id, name: s.name ?? "", rollNo: s.rollNo, state, late, doneAt, remark: review?.remark };
      }).sort(byName);
      const done = rows.filter(r => r.state === "verified");
      map.set(hw.id, {
        total: rows.length,
        submitted: done.length,
        toCheck: rows.filter(r => r.state === "toCheck").length,
        status: homeworkStatus(rows.length, done.length, hw.dueDate),
        students: rows,
        done,
        notDone: rows.filter(r => r.state !== "verified"),
      });
    });
    return map;
  }, [items, students, ticks]);

  const empty: HomeworkProgress = { total: 0, submitted: 0, toCheck: 0, status: "Pending", students: [], done: [], notDone: [] };
  return {
    progress,
    get: (id: string) => progress.get(id) ?? empty,
    loading: studentsLoading || ticksLoading,
  };
}
