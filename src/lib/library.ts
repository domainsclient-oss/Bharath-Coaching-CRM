/**
 * Library issue status worked out from the dates, shared by Library → Book
 * Issue / Return and Reports → Library. Issues are saved as "Issued" or
 * "Returned"; nothing saves "Overdue", so it is derived here: an unreturned
 * book past its due date is Overdue, and its fine keeps growing (₹5 per day)
 * until it comes back — at which point the saved fineAmount is used.
 */

export const FINE_PER_DAY = 5;

/** Local YYYY-MM-DD. */
export const todayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function calcFine(dueDate: string, returnDate: string): number {
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00`);
  const ret = new Date(`${returnDate.slice(0, 10)}T00:00:00`);
  if (isNaN(due.getTime()) || isNaN(ret.getTime()) || ret <= due) return 0;
  return Math.ceil((ret.getTime() - due.getTime()) / 86_400_000) * FINE_PER_DAY;
}

interface IssueLike { status: string; dueDate: string; fineAmount?: number | null }

/** The issue with its live status ("Overdue" when due) and the fine so far. */
export function liveIssue<T extends IssueLike>(i: T, today = todayKey()): T & { status: "Issued" | "Returned" | "Overdue"; fineSoFar: number } {
  if (i.status === "Returned") return { ...i, status: "Returned", fineSoFar: Number(i.fineAmount) || 0 };
  const overdue = !!i.dueDate && i.dueDate.slice(0, 10) < today;
  return { ...i, status: overdue ? "Overdue" : "Issued", fineSoFar: overdue ? calcFine(i.dueDate, today) : 0 };
}
