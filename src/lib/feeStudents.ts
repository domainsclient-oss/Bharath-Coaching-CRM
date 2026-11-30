/**
 * Which fee records are shown anywhere in the app: only those of a student who
 * is on the All Students list — Active, Discontinued or Alumni.
 *
 *   fee.studentId → that student, if they still exist
 *   no studentId  → (old records with a typed name) the student of exactly that name
 *   otherwise     → left out: the student was removed (Bin / deleted) or never existed
 *
 * A fee whose student was removed is never re-matched to someone else by name.
 * The fee records themselves stay in the database, untouched — restoring the
 * student from the Bin brings their fees back everywhere.
 *
 * Every page that lists or totals fees goes through linkFees(), so a removed
 * student can't appear on one page while being hidden on another.
 */

export interface LinkableFee {
  id: string;
  studentId?: string;
  studentName?: string;
  name?: string;
}

export interface LinkableStudent {
  id: string;
  name?: string;
}

export const normStudentName = (s?: string) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Each fee that belongs to an existing student, with that student. */
export function linkFees<F extends LinkableFee, S extends LinkableStudent>(
  fees: F[],
  students: S[],
): { fee: F; student: S }[] {
  const byId = new Map(students.map(s => [s.id, s] as const));
  const byName = new Map<string, S>();
  students.forEach(s => { const n = normStudentName(s.name); if (n && !byName.has(n)) byName.set(n, s); });

  const out: { fee: F; student: S }[] = [];
  fees.forEach(fee => {
    const student = fee.studentId
      ? byId.get(fee.studentId)
      : byName.get(normStudentName(fee.studentName ?? fee.name));
    if (student) out.push({ fee, student });
  });
  return out;
}

/** Fee id → its student, for pages that keep their own list of fees. */
export function feeStudentMap<F extends LinkableFee, S extends LinkableStudent>(fees: F[], students: S[]): Map<string, S> {
  return new Map(linkFees(fees, students).map(({ fee, student }) => [fee.id, student] as const));
}

/** Balance worked out from total and paid — never a stored copy. */
export const feeBalance = (f: { totalFee?: number | string; amountPaid?: number | string }) =>
  Math.max(0, (Number(f.totalFee) || 0) - (Number(f.amountPaid) || 0));
