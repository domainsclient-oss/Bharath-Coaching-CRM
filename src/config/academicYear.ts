/**
 * Academic year — June to May, labelled "2026-2027".
 *
 * A student's current year is stored on the student (`academicYear`); each
 * finished year is kept as a snapshot in `academicRecords` when they are
 * promoted, so earlier years are never overwritten.
 */

/** Month the academic year starts (1 = January). June → "2026-2027" runs Jun 2026 – May 2027. */
export const ACADEMIC_YEAR_START_MONTH = 6;

const label = (startYear: number) => `${startYear}-${startYear + 1}`;

/** The academic year a YYYY-MM-DD date (or Date) falls in. Defaults to today. */
export function academicYearOf(date?: string | Date): string {
  const d = date instanceof Date ? date : date ? new Date(`${String(date).slice(0, 10)}T00:00:00`) : new Date();
  if (isNaN(d.getTime())) return academicYearOf();
  const y = d.getFullYear();
  return label(d.getMonth() + 1 >= ACADEMIC_YEAR_START_MONTH ? y : y - 1);
}

/** "2026-2027" → "2027-2028". Falls back to the year after today's for anything unreadable. */
export function nextAcademicYear(year?: string): string {
  const start = Number(String(year ?? "").slice(0, 4));
  if (!start) return nextAcademicYear(academicYearOf());
  return label(start + 1);
}

/** Short form for tight spaces: "2026-2027" → "2026-27". */
export const shortAcademicYear = (year?: string) =>
  year && /^\d{4}-\d{4}$/.test(year) ? `${year.slice(0, 5)}${year.slice(7)}` : year ?? "";

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Default last day of an academic year: "2025-2026" → "2026-05-31" (the day
 * before the next year starts). Settings → Academic Year can move it.
 */
export function academicYearEndDate(year: string): string {
  const endYear = Number(year.slice(5, 9)) || Number(year.slice(0, 4)) + 1;
  const d = new Date(endYear, ACADEMIC_YEAR_START_MONTH - 1, 0);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
