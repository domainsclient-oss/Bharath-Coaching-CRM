/**
 * Which fee records count, by the status of the student they belong to —
 * shared by Fees Analytics and Reports → Finance so they always agree:
 *
 *   Active                → everything (collected, pending, overdue)
 *   Discontinued / Alumni → pending balance and overdue only (they may still owe)
 *   Deleted / not found   → nothing (incl. demo data and unlinked entries)
 *
 * Which student a record belongs to follows the app-wide rule in feeStudents
 * (linked by studentId; a record with no id by exact name; a removed student's
 * fee is left out, never re-matched to someone else).
 */

import { studentStatus } from "@/lib/studentStatus";
import { feeStudentMap } from "@/lib/feeStudents";

export interface ScopeFee {
  id: string;
  studentId?: string;
  studentName?: string;
  name?: string;
  totalFee?: number;
  amountPaid?: number;
  balance?: number;
  paymentDate?: unknown;
  dueDate?: string;
  mode?: string | null;
  createdAt?: unknown;
}
export interface ScopeStudent { id: string; name?: string; status?: string; class?: string }

export type ScopedFee<F extends ScopeFee> = F & { sid: string; studentStatus: string; studentClass: string };

export function scopeFees<F extends ScopeFee>(fees: F[], students: ScopeStudent[]) {
  const studentOf = feeStudentMap(fees, students);

  const active: ScopedFee<F>[] = [];
  const due: ScopedFee<F>[] = [];          // Active + Discontinued + Alumni
  const breakdown = { active: 0, discontinued: 0, alumni: 0, deleted: 0 };
  fees.forEach(r => {
    const st = studentOf.get(r.id);
    if (!st) { breakdown.deleted++; return; }
    const status = studentStatus(st.status);
    const rec = { ...r, sid: st.id, studentStatus: status, studentClass: st.class ?? "" } as ScopedFee<F>;
    if (status === "Discontinued") breakdown.discontinued++;
    else if (status === "Alumni") breakdown.alumni++;
    else { breakdown.active++; active.push(rec); }
    due.push(rec);
  });
  return { active, due, breakdown };
}

/** A stored date (string or Firestore Timestamp) as YYYY-MM-DD, or "". */
export function feeDateKey(raw: unknown): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw.slice(0, 10);
  if (typeof (raw as { toDate?: () => Date }).toDate === "function") {
    const d = (raw as { toDate: () => Date }).toDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return "";
}
