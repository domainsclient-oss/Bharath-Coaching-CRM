/**
 * A student's status, read the same way on every page.
 *
 * Statuses are typed in more than one place (the form, Excel import), so a
 * stored value may be "discontinued", "Discontinued " or "ALUMNI". Every page
 * that filters or badges by status reads it through here, so a student is never
 * "Discontinued" on one page and missing from another.
 */

export const STUDENT_STATUSES = ["Active", "Discontinued", "Alumni"] as const;
export type StudentStatus = typeof STUDENT_STATUSES[number];

/** "discontinued " → "Discontinued"; empty → "Active"; anything else keeps its own wording. */
export function studentStatus(raw?: string | null): string {
  const v = (raw ?? "").trim();
  const low = v.toLowerCase();
  if (!low || low === "active") return "Active";
  if (low.startsWith("discontinu")) return "Discontinued";
  if (low === "alumni" || low === "alumnus" || low === "alumna") return "Alumni";
  return v.charAt(0).toUpperCase() + v.slice(1);
}
