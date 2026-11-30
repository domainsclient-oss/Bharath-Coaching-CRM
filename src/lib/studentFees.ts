/**
 * A student's fee record (Firestore `fees`), made from the fee details entered
 * on Add Student — so fees are entered once, and every student shows up in
 * Collect Fees, receipts, reminders and dues without a second "Add Fee Record".
 *
 *   Add Student ──▶ fee record (source "admission", one per student)
 *   Edit Student ─▶ same record updated, while nothing has been paid on it
 *   Collect Fees ─▶ amountPaid / balance / status, and dueDate moves to the
 *                   next unpaid installment
 *
 * "Add Fee Record" stays for extra charges; those records have no source.
 */

import { addDocument, feeService, updateDocument } from "@/services/firestoreService";
import { classNumberOf } from "@/config/academics";
import { academicYearOf } from "@/config/academicYear";

export interface Installment {
  amount: number;
  /** YYYY-MM-DD; "" when no date was set */
  date: string;
}

/** The parts of a student record a fee record is made from. */
export interface FeeStudent {
  id: string;
  name: string;
  class?: string;
  board?: string;
  subjects?: string[];
  feeType?: string;
  totalFee?: number | string;
  installmentDates?: string[];
  firstDueDate?: string;
  academicYear?: string;
  branchId: string;
}

/** Marks the fee record that belongs to a student's admission (vs. extra charges). */
export const ADMISSION_SOURCE = "admission";

/** The parts of a fee record needed to tell whether it is a course fee, and for which year. */
export interface CourseFeeCheck {
  feeFor?: string;
  source?: string;
  description?: string;
  createdAt?: unknown;
}

export const isCourseFee = (r: CourseFeeCheck) => r.feeFor === "Course Fee" || r.source === ADMISSION_SOURCE;

/**
 * Academic year a fee record belongs to: the "(2026-2027)" in its description
 * (set by Add Student), else the year it was created in, else the current year.
 */
export function feeRecordYear(r: CourseFeeCheck): string {
  const m = (r.description ?? "").match(/\((\d{4}-\d{4})\)/);
  if (m) return m[1];
  const c = r.createdAt as { toDate?: () => Date } | null | undefined;
  if (c && typeof c.toDate === "function") return academicYearOf(c.toDate());
  return academicYearOf();
}

// ─── What a fee is for ───────────────────────────────────────────────────────
// Separate from `feeType` (the batch: Standard / One-to-One / …): this says
// which charge a record is, so two records for one student can be told apart.

export const FEE_FOR = ["Course Fee", "Exam Fee", "Study Material", "Admission / Registration Fee", "Other"] as const;
export type FeeFor = typeof FEE_FOR[number];

export const FEE_FOR_STYLE: Record<FeeFor, string> = {
  "Course Fee":                   "bg-blue-100 text-blue-700 border-blue-200",
  "Exam Fee":                     "bg-orange-100 text-orange-700 border-orange-200",
  "Study Material":               "bg-purple-100 text-purple-700 border-purple-200",
  "Admission / Registration Fee": "bg-teal-100 text-teal-700 border-teal-200",
  "Other":                        "bg-slate-100 text-slate-700 border-slate-200",
};

/** "Exam Fee — Board exam March 2027"; just the description for "Other"; "" when not set. */
export function feeForText(r: { feeFor?: string; description?: string }): string {
  const d = r.description?.trim();
  if (!r.feeFor) return d ?? "";
  if (r.feeFor === "Other") return d || "Other";
  return d ? `${r.feeFor} — ${d}` : r.feeFor;
}

export const newBillNo = () => `BA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

/**
 * Split the total over the installment dates: equal parts, the rounding
 * difference on the last one. A single installment / full payment is one part.
 */
export function splitInstallments(total: number, dates: string[]): Installment[] {
  const ds = dates.length ? dates : [""];
  const base = Math.floor(total / ds.length);
  return ds.map((date, i) => ({
    amount: i === ds.length - 1 ? total - base * (ds.length - 1) : base,
    date: date ?? "",
  }));
}

/**
 * The due date of the first installment not yet covered by what has been paid
 * ("" when fully paid or no dates). Keeps Overdue / reminders on the right date.
 */
export function nextDueDate(installments: Installment[] | undefined, amountPaid: number): string {
  if (!installments?.length) return "";
  let covered = 0;
  for (const inst of installments) {
    covered += inst.amount;
    if (amountPaid < covered) return inst.date;
  }
  return "";
}

const feeTotal = (s: FeeStudent) => Number(s.totalFee) || 0;

/** The fee fields that come from the student record. */
function studentPart(s: FeeStudent) {
  const total = feeTotal(s);
  const installments = splitInstallments(total, (s.installmentDates ?? []).filter(d => d !== undefined));
  const cls = classNumberOf(s.class);
  return {
    studentId: s.id,
    studentName: s.name,
    class: s.class ?? "",
    board: s.board ?? "",
    subjects: s.subjects ?? [],
    feeType: s.feeType ?? "Standard",
    feeFor: "Course Fee" as FeeFor,
    description: `Course fee${cls ? ` – Class ${cls}` : ""} (${s.academicYear || academicYearOf()})`,
    totalFee: total,
    installments,
    branchId: s.branchId,
  };
}

/** Every fee record for a student. */
export async function feeRecordsOf(studentId: string, branchId: string) {
  return feeService.query([
    { field: "branchId", operator: "==", value: branchId },
    { field: "studentId", operator: "==", value: studentId },
  ]) as Promise<Array<{ id: string; source?: string; amountPaid?: number; totalFee?: number; installments?: Installment[] }>>;
}

/**
 * Create the student's fee record. Skipped (returns null) when the student has
 * no fee, or already has any fee record — so it is safe to call more than once
 * and never duplicates a fee someone already entered by hand.
 */
export async function ensureFeeRecordForStudent(s: FeeStudent): Promise<string | null> {
  if (feeTotal(s) <= 0) return null;
  const existing = await feeRecordsOf(s.id, s.branchId);
  if (existing.length > 0) return null;
  const part = studentPart(s);
  const created = await addDocument("fees", {
    ...part,
    billNo: newBillNo(),
    source: ADMISSION_SOURCE,
    amountPaid: 0,
    balance: part.totalFee,
    status: "Unpaid",
    dueDate: nextDueDate(part.installments, 0) || s.firstDueDate || "",
    paymentDate: null,
    mode: null,
  });
  return created.id;
}

/**
 * After the student is edited: bring their admission fee record in line.
 * Name, class, board and subjects always follow the student. A changed fee
 * amount updates the record too: while nothing is paid it starts fresh; once
 * money is collected, the balance becomes (new fee − paid) — never below what
 * has been paid (then the amount is left as it is: "below-paid").
 * Returns what happened, for the caller's message.
 */
export async function syncFeeRecordFromStudent(
  s: FeeStudent,
): Promise<"created" | "updated" | "updated-paid" | "below-paid" | "details-only" | "none"> {
  const records = await feeRecordsOf(s.id, s.branchId);
  const rec = records.find(r => r.source === ADMISSION_SOURCE) ?? (records.length === 1 ? records[0] : undefined);
  if (!rec) return (await ensureFeeRecordForStudent(s)) ? "created" : "none";

  const part = studentPart(s);
  const details = { studentName: part.studentName, class: part.class, board: part.board, subjects: part.subjects };
  const paid = rec.amountPaid ?? 0;
  if (part.totalFee <= 0) {
    await updateDocument("fees", rec.id, details);
    return "details-only";
  }
  if (paid > 0) {
    // Money already collected: the fee may still be changed (e.g. a concession),
    // but never below what has been paid — that record is left as it is.
    if (part.totalFee < paid) {
      await updateDocument("fees", rec.id, details);
      return "below-paid";
    }
    if (part.totalFee === Number((rec as { totalFee?: number }).totalFee)) {
      await updateDocument("fees", rec.id, details);
      return "details-only";
    }
    const balance = part.totalFee - paid;
    await updateDocument("fees", rec.id, {
      ...part,
      balance,
      status: balance <= 0 ? "Paid" : "Partially Paid",
      dueDate: nextDueDate(part.installments, paid) || "",
    });
    return "updated-paid";
  }
  await updateDocument("fees", rec.id, {
    ...part,
    balance: part.totalFee,
    status: "Unpaid",
    dueDate: nextDueDate(part.installments, 0) || s.firstDueDate || "",
  });
  return "updated";
}
