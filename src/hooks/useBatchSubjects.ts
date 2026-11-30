"use client";

/**
 * Batch subjects — which subjects a class's batches are for, set on
 * Academics → Classes & Subjects ("Batch Subjects"). Saved per branch + class +
 * board in `batchSubjects/<branch>_<class>_<board>`:
 *
 *   { subjects: ["Science", "Maths"] }   → batch timetables offer only these
 *   { subjects: [] }                     → every subject of the class
 *
 * Until set: Class 10 = Science & Maths (as built first); any other class = every subject.
 */

import { useMemo } from "react";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { setDocument } from "@/services/firestoreService";
import { classNumberOf, teachingBoard } from "@/config/academics";
import { BATCH_SUBJECTS, hasClassBatches } from "@/lib/classBatches";

export const BATCH_SUBJECTS_COLLECTION = "batchSubjects";

interface BatchSubjectsDoc { id: string; classNumber: string; board: string; subjects?: string[]; branchId: string }

const docIdFor = (branchId: string, classNumber: string, board: string) => {
  const cn = classNumberOf(classNumber);
  return `${branchId}_${cn}_${teachingBoard(cn, board)}`.replace(/[\/\s]+/g, "-");
};

export function useBatchSubjects(branchId: string | null | undefined) {
  const { data, loading } = useFirestoreCollection<BatchSubjectsDoc>(BATCH_SUBJECTS_COLLECTION, branchId);
  const byId = useMemo(() => new Map(data.map(d => [d.id, d])), [data]);

  /**
   * The subjects a class's batches are for, or null for "every subject".
   * `isDefault` tells whether it comes from the built-in default (not yet set).
   */
  const subjectsFor = (classNumber?: string, board?: string): { subjects: string[] | null; isDefault: boolean } => {
    const cn = classNumberOf(classNumber);
    if (!cn || !branchId) return { subjects: null, isDefault: true };
    const saved = byId.get(docIdFor(branchId, cn, board ?? ""));
    if (saved) return { subjects: saved.subjects?.length ? saved.subjects : null, isDefault: false };
    return { subjects: hasClassBatches(cn) ? [...BATCH_SUBJECTS] : null, isDefault: true };
  };

  /** Save the subjects (an empty list = every subject). */
  const save = async (classNumber: string, board: string, subjects: string[]) => {
    if (!branchId) return;
    const cn = classNumberOf(classNumber);
    await setDocument(BATCH_SUBJECTS_COLLECTION, docIdFor(branchId, cn, board), {
      classNumber: cn, board: teachingBoard(cn, board), subjects, branchId,
    });
  };

  return { subjectsFor, save, loading };
}

/** "Batch (Science, Maths)" — or just "Batch" when the batches cover every subject. */
export const batchFieldLabel = (subjects: string[] | null) => (subjects?.length ? `Batch (${subjects.join(", ")})` : "Batch");
