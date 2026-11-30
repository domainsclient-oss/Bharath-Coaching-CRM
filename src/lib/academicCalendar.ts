"use client";

/**
 * When Class 12 is over each academic year — set in Settings → Academic Year.
 *
 *   settings/academicCalendar = {
 *     years: {
 *       "2026-2027": { completionDate: "2027-06-30", boards: { CBSE: "2027-03-31" } }
 *     }
 *   }
 *
 * A student's completion date is, in order: their board's date for that
 * year → the year's date → the default end of the year (31 May). Students
 * are moved to Alumni the day after it.
 */

import { useEffect, useState } from "react";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { academicYearEndDate } from "@/config/academicYear";

export interface YearCompletion {
  /** YYYY-MM-DD; unset = default end of the year. */
  completionDate?: string;
  /** Board (upper case) → YYYY-MM-DD, for boards that finish on another day. */
  boards?: Record<string, string>;
}
export type AcademicCalendar = Record<string, YearCompletion>;

export const ACADEMIC_CALENDAR_DOC = ["settings", "academicCalendar"] as const;

const isDateKey = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The date Class 12 of this year (and board) finishes. */
export function completionDateFor(cal: AcademicCalendar, year: string, board?: string): string {
  const y = cal[year];
  const boardDate = board ? y?.boards?.[board.trim().toUpperCase()] : undefined;
  if (isDateKey(boardDate)) return boardDate!;
  if (isDateKey(y?.completionDate)) return y!.completionDate!;
  return academicYearEndDate(year);
}

/** Live calendar, for screens. */
export function useAcademicCalendar() {
  const [calendar, setCalendar] = useState<AcademicCalendar>({});
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, ...ACADEMIC_CALENDAR_DOC),
      snap => { setCalendar((snap.data()?.years as AcademicCalendar | undefined) ?? {}); setLoading(false); },
      () => setLoading(false),
    );
    return () => unsub();
  }, []);
  return { calendar, loading };
}

/** One-off read, for background jobs. */
export async function loadAcademicCalendar(): Promise<AcademicCalendar> {
  const snap = await getDoc(doc(db, ...ACADEMIC_CALENDAR_DOC));
  return (snap.data()?.years as AcademicCalendar | undefined) ?? {};
}
