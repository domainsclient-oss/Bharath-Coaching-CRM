/**
 * Class 10 batches — Class 10 is split into 3 batches for Science and Maths
 * (regular classes and tests, every day). Each student is in one batch; each
 * batch has its own Science / Maths timetable, edited on Academics → Class
 * Timetable (tabs "Common | Batch 1 | Batch 2 | Batch 3").
 *
 *   timetable: `standardTimetables/<class doc id>_batch-<n>`  (rows: day · time · Science/Maths · Class/Test)
 *   student:   `classBatch: "1" | "2" | "3"`
 */

import { batchClassNumber, classNumberOf, teachingBoard, type BatchFields } from "@/config/academics";

/** The only class that has batches. */
export const BATCH_CLASS = "10";
export const CLASS_BATCHES = ["1", "2", "3"] as const;
export type ClassBatch = typeof CLASS_BATCHES[number];
/** Subjects taught / tested in batches; every other subject stays on the common timetable. */
export const BATCH_SUBJECTS = ["Science", "Maths"] as const;
/** What a batch period is. */
export const SESSION_KINDS = ["Class", "Test"] as const;
export type SessionKind = typeof SESSION_KINDS[number];

/**
 * Class 10's built-in batches: its batch timetables are only for Science / Maths.
 * ("10", "Class 10", "10th" → yes)
 */
export const hasClassBatches = (classNumber?: string) => classNumberOf(classNumber) === BATCH_CLASS;

/**
 * Batch numbers a class has — from the class records on Academics → Classes &
 * Subjects that carry a Batch (e.g. Class 11 · CBSE · Offline · Batch 1).
 * Narrowed to a board and/or mode when given. Class 10 always has Batch 1–3.
 * Empty = the class isn't split into batches.
 */
export function batchNumbersFor(
  records: BatchFields[], classNumber?: string, board?: string, mode?: string,
): string[] {
  const cn = classNumberOf(classNumber);
  if (!cn) return [];
  const sameBoard = (b?: string) => !board || teachingBoard(cn, (b ?? "").trim()).toLowerCase() === teachingBoard(cn, board.trim()).toLowerCase();
  const sameMode = (m?: string) => !mode || (m ?? "").trim().toLowerCase() === mode.trim().toLowerCase();
  const found = new Set(records
    .filter(r => r.batchNo && batchClassNumber(r) === cn && sameBoard(r.board) && sameMode(r.mode))
    .map(r => String(r.batchNo)));
  if (hasClassBatches(cn)) CLASS_BATCHES.forEach(b => found.add(b));
  return [...found].sort((a, b) => Number(a) - Number(b));
}

/** "2" → "Batch 2" */
export const classBatchLabel = (b?: string) => (b ? `Batch ${b}` : "");

/** A valid batch number, or "" for anything else (e.g. a student of another class). */
export const cleanClassBatch = (b?: string): ClassBatch | "" =>
  (CLASS_BATCHES as readonly string[]).includes(String(b ?? "")) ? (b as ClassBatch) : "";
