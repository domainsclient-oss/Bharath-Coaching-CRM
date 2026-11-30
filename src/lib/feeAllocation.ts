/**
 * One payment for a student who has several fee records (Course Fee plus extras
 * such as Exam Fee or Study Material), split across those records:
 * the charge due first is paid first. Records with no due date come last;
 * on the same date the Course Fee goes first.
 *
 * Pure functions — Collect Fees reads each record fresh inside a transaction
 * and passes the fresh balances in, so a payment can never be counted twice.
 */

export interface Chargeable {
  id: string;
  /** What is still owed on this record */
  balance: number;
  /** YYYY-MM-DD of the next unpaid installment; "" / undefined when none */
  dueDate?: string;
  feeFor?: string;
}

/** The order payments are applied in. */
export function payOrder<T extends Chargeable>(charges: T[]): T[] {
  return [...charges].sort((a, b) => {
    const da = a.dueDate || "9999-99-99";
    const dbb = b.dueDate || "9999-99-99";
    if (da !== dbb) return da < dbb ? -1 : 1;
    const ca = a.feeFor === "Course Fee" ? 0 : 1;
    const cb = b.feeFor === "Course Fee" ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return a.id.localeCompare(b.id);
  });
}

/**
 * How much of `amount` goes to each record (only records that get something).
 * Throws when the amount is more than everything still owed.
 */
export function allocatePayment(charges: Chargeable[], amount: number): { id: string; amount: number }[] {
  const owed = charges.reduce((s, c) => s + Math.max(0, c.balance), 0);
  if (!(amount > 0)) throw new Error("Enter a valid payment amount.");
  if (amount > owed + 1e-9) throw new Error(`Only ₹${owed.toLocaleString("en-IN")} is still due.`);
  const out: { id: string; amount: number }[] = [];
  let left = amount;
  for (const c of payOrder(charges)) {
    if (left <= 0) break;
    const part = Math.min(left, Math.max(0, c.balance));
    if (part > 0) { out.push({ id: c.id, amount: part }); left -= part; }
  }
  return out;
}
