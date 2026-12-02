"use client";

import { useState, useMemo, useEffect, useRef, useCallback, Suspense, Fragment } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronRight, ChevronDown, Search, IndianRupee, CreditCard, Check, PlusCircle, Loader2, CheckCircle2, Users, MessageCircle, AlertCircle, Trash2, Printer, Download, TrendingUp, Eye } from "lucide-react";
import { allocatePayment, payOrder } from "@/lib/feeAllocation";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { deleteDocument, updateDocument } from "@/services/firestoreService";
import { logAuditAuto } from "@/lib/auditLogger";
import { exportToCSV } from "@/lib/exportToCSV";
import { FeeRecordsPrint, type PrintFeeRow } from "@/components/fees/fee-records-print";
import { toast } from "@/hooks/use-toast";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { anyDateKey } from "@/components/reports/period-filter";
import { ALL_BOARDS, batchClassNumber, classNumberOf } from "@/config/academics";
import { BOARDS } from "@/config/boards";
import { studentStatus } from "@/lib/studentStatus";
import { feeStudentMap } from "@/lib/feeStudents";
import { academicYearOf } from "@/config/academicYear";
import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { itemIssuesOnPayment, releaseItemForFee, type ItemFeeFields } from "@/lib/itemSales";
import { db } from "@/config/firebase";
import { DEFAULT_TEMPLATES, fillReminder, openWhatsAppReminder, studentWaNumber } from "@/lib/feeReminder";
import { ADMISSION_SOURCE, ensureFeeRecordForStudent, feeForText, feeRecordYear, nextDueDate, FEE_FOR, FEE_FOR_STYLE, type FeeFor, type FeeStudent, type Installment } from "@/lib/studentFees";

interface StudentContact extends FeeStudent {
  whatsapp?: string;
  phone?: string;
  fatherMobile?: string;
  motherMobile?: string;
  status?: string;
}

interface FeeDoc extends ItemFeeFields {
  id: string;
  studentName?: string;
  name?: string;
  class?: string;
  board?: string;
  subjects?: string[];
  billNo?: string;
  feeType?: string;
  totalFee: number;
  amountPaid: number;
  balance: number;
  status: string;
  paymentDate?: string | null;
  dueDate?: string;
  mode?: string | null;
  studentId?: string;
  /** Day (YYYY-MM-DD) a reminder was last sent */
  reminderSentOn?: string | null;
  /** Payment schedule; dueDate follows the first installment not yet covered */
  installments?: Installment[];
  /** What the charge is (Course Fee, Exam Fee …) and a short note */
  feeFor?: FeeFor;
  description?: string;
  branchId: string;
}

type PaymentMode = "Cash" | "UPI" | "Cheque" | "NEFT";

/**
 * Opens the list on one group of students from the link, e.g. the menu's
 * "Discontinued Fees" → /admin/fees/collect?student=Discontinued. Re-applied when
 * the link changes while this page is open. (Its own component so the page can
 * wrap it in Suspense, as Next.js asks for search params.)
 */
function FiltersFromLink({ onStudent, onFeeType, onOverdue, onOnly }: {
  onStudent: (v: string) => void; onFeeType: (v: string) => void; onOverdue: (v: string) => void; onOnly: (v: string) => void;
}) {
  const params = useSearchParams();
  const only = params?.get("studentId") ?? "";
  useEffect(() => { if (only) onOnly(only); }, [only, onOnly]);
  const student = params?.get("student") ?? "";
  const feeType = params?.get("feeType") ?? "";
  const overdue = params?.get("overdue") ?? "";
  useEffect(() => { if (["Active", "Discontinued", "Alumni", "All"].includes(student)) onStudent(student); }, [student, onStudent]);
  // Only when the link names a fee type — feeTypeKey("") reads as "standard", which hid One-to-One fees.
  useEffect(() => { if (feeType && FEE_TYPES.some(t => feeTypeKey(t) === feeTypeKey(feeType))) onFeeType(FEE_TYPES.find(t => feeTypeKey(t) === feeTypeKey(feeType))!); }, [feeType, onFeeType]);
  useEffect(() => { if (OVERDUE_OPTIONS.some(o => o.value === overdue)) onOverdue(overdue); }, [overdue, onOverdue]);
  return null;
}

/** Fee types; stored spellings differ ("OneToOne", "One-to-One"), so compare with feeTypeKey. */
const FEE_TYPES = ["Standard", "One-to-One", "Group", "Online", "Special"] as const;
const feeTypeKey = (t?: string) => (t || "Standard").toLowerCase().replace(/[^a-z0-9]/g, "");

/** How long a fee has been overdue (was the Due Tracking page). */
const OVERDUE_OPTIONS = [
  { value: "All",    label: "Any due date" },
  { value: "any",    label: "Overdue (any)",     min: 1,  max: Infinity },
  { value: "1-30",   label: "1–30 days overdue",  min: 1,  max: 30 },
  { value: "31-60",  label: "31–60 days overdue", min: 31, max: 60 },
  { value: "61-90",  label: "61–90 days overdue", min: 61, max: 90 },
  { value: "90+",    label: "90+ days overdue",   min: 91, max: Infinity },
] as const;

/** Whole days from a YYYY-MM-DD date to today (0 if not past). */
const daysPast = (dateKey: string | undefined, today: string) => {
  if (!dateKey || dateKey >= today) return 0;
  const [y1, m1, d1] = dateKey.split("-").map(Number);
  const [y2, m2, d2] = today.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
};

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function CollectFeesPage() {
  const { currentBranch } = useBranch();
  const [name, setName] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [boardFilter, setBoardFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [feeForFilter, setFeeForFilter] = useState("All");
  const [studentFilter, setStudentFilter] = useState("All");   // student status: Active / Discontinued / Alumni
  const [feeTypeFilter, setFeeTypeFilter] = useState("All");   // Standard / One-to-One / … (was One to One Fees)
  const [overdueFilter, setOverdueFilter] = useState("All");   // 1–30 / 31–60 / 61–90 / 90+ days (was Due Tracking)
  // One student only — opened from a student profile's "View full fees" (?studentId=).
  const [onlyStudent, setOnlyStudent] = useState("");

  // "Set" Fee For on records made before the field existed.
  // Remove a fee record (after confirmation).
  const [removeTarget, setRemoveTarget] = useState<FeeDoc | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<FeeDoc | null>(null);
  const [removing, setRemoving] = useState(false);
  const handleRemove = async () => {
    if (!removeTarget) return;
    const r = removeTarget;
    const who = r.studentName ?? r.name ?? "student";
    setRemoving(true);
    try {
      await deleteDocument("fees", r.id);
      // Its item (handbook, bag …): reserved → released, or issued → back in stock.
      if (r.inventoryItemId) await releaseItemForFee(r, localToday()).catch(err => console.error("[release item]", err));
      logAuditAuto("Delete", "fees",
        `Removed fee record ${r.billNo ?? r.id} for ${who} (total ${r.totalFee ?? 0}, paid ${r.amountPaid ?? 0})`,
        { severity: (r.amountPaid ?? 0) > 0 ? "Critical" : "Warning", branchId: currentBranch ?? "" });
      toast({ title: "Fee Record Removed", description: `${who}${r.billNo ? ` — Bill ${r.billNo}` : ""}` });
      setRemoveTarget(null);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not remove the fee record." });
    } finally {
      setRemoving(false);
    }
  };

  const [feeForEdit, setFeeForEdit] = useState<{ id: string; name: string; feeFor: FeeFor | ""; description: string } | null>(null);
  const [savingFeeFor, setSavingFeeFor] = useState(false);
  const saveFeeFor = async () => {
    if (!feeForEdit?.feeFor) return;
    if (feeForEdit.feeFor === "Other" && !feeForEdit.description.trim()) {
      toast({ title: "Missing Description", description: "Describe the fee when choosing Other.", variant: "destructive" });
      return;
    }
    setSavingFeeFor(true);
    try {
      await updateDocument("fees", feeForEdit.id, { feeFor: feeForEdit.feeFor, description: feeForEdit.description.trim() });
      setFeeForEdit(null);
    } catch {
      toast({ title: "Error", description: "Could not save.", variant: "destructive" });
    } finally {
      setSavingFeeFor(false);
    }
  };
  const { data: rawRecords, loading: feesLoading } = useFirestoreCollection<FeeDoc>("fees", currentBranch);
  // Dates are shown and compared as "YYYY-MM-DD". Some older / sample records
  // hold them as database timestamps instead, so read every date the same way.
  // Students: for status, parent's WhatsApp number, and their Add Student fee.
  const { data: students, loading: studentsLoading } = useFirestoreCollection<StudentContact>("students", currentBranch);
  const { data: classes } = useFirestoreCollection<any>("classes", currentBranch);

  const classOptions = useMemo(() => {
    const live = new Set([
      ...classes.map((c: any) => batchClassNumber(c)),
      ...rawRecords.map((r) => classNumberOf(r.class)),
    ].filter(Boolean));
    return [...live].sort((a, b) => Number(a) - Number(b));
  }, [classes, rawRecords]);

  const boardOptions = useMemo(() => {
    const live = new Set([
      ...classes.map((c: any) => String(c.board ?? "").trim()),
      ...rawRecords.map((r) => String(r.board ?? "").trim()),
    ].filter(Boolean));
    const unique = new Map<string, string>();
    [...BOARDS, ...live].forEach((board) => {
      const clean = board.trim();
      if (!clean || clean.toUpperCase() === "ALL" || clean.toUpperCase() === ALL_BOARDS.toUpperCase()) return;
      const key = clean.toUpperCase();
      if (!unique.has(key)) unique.set(key, clean);
    });
    return [...unique.values()].sort((a, b) => a.localeCompare(b));
  }, [classes, rawRecords]);

  /**
   * Fee records made from Add Student before "Fee For" existed have no label.
   * One is recognised as the course fee when it was made by Add Student
   * (source "admission"), or its total matches the student's Add Student fee
   * and the student has no other course fee.
   */
  const oldCourseFees = useMemo(() => {
    const ids = new Set<string>();
    if (studentsLoading) return ids;
    const feeOf = new Map(students.map(s => [s.id, Number(s.totalFee) || 0]));
    const hasCourse = new Set(rawRecords.filter(r => r.feeFor === "Course Fee").map(r => r.studentId));
    rawRecords.forEach(r => {
      if (r.feeFor || !r.studentId) return;
      const fee = feeOf.get(r.studentId) ?? 0;
      const fromAdmission = (r as { source?: string }).source === ADMISSION_SOURCE;
      if (fromAdmission || (fee > 0 && Number(r.totalFee) === fee && !hasCourse.has(r.studentId))) {
        ids.add(r.id);
        hasCourse.add(r.studentId);   // only one per student
      }
    });
    return ids;
  }, [rawRecords, students, studentsLoading]);

  /**
   * Every value shown on this page is worked out here, live, from the fee record
   * and the student it belongs to — so nothing shown can go out of date:
   *   name            → the student as they are now
   *   class / board / subjects → the student's, for this academic year's fees;
   *                     an older year's fee keeps the class it was charged for
   *   balance, status → from total and amount paid (never a stored copy)
   *   due date        → the next installment the payments don't cover yet
   *   dates           → "YYYY-MM-DD", whatever format they were saved in
   */
  // Fee → its student, by the app-wide rule (feeStudents): only students on the All Students list.
  const studentOf = useMemo(() => feeStudentMap(rawRecords, students), [rawRecords, students]);
  const allRecords = useMemo(() => rawRecords.map(r => {
    const st = studentOf.get(r.id);
    const label = oldCourseFees.has(r.id) ? {
      feeFor: "Course Fee" as FeeFor,
      description: r.description || `Course fee${r.class ? ` – Class ${classNumberOf(r.class) || r.class}` : ""}`,
    } : {};
    const description = label.description ?? r.description;
    const total = Number(r.totalFee) || 0;
    const paid = Number(r.amountPaid) || 0;
    const balance = Math.max(0, total - paid);
    const status = total <= 0 ? r.status : paid <= 0 ? "Unpaid" : balance <= 0 ? "Paid" : "Partially Paid";
    const installments = r.installments?.map(i => ({ ...i, date: anyDateKey(i.date) }));
    const dueDate = (installments?.length && balance > 0 ? nextDueDate(installments, paid) : "") || anyDateKey(r.dueDate) || undefined;
    const thisYear = !!st && feeRecordYear({ ...r, description }) === (st.academicYear || academicYearOf());
    return {
      ...r,
      ...label,
      studentName: st?.name || r.studentName || r.name,
      class: thisYear && st?.class ? st.class : r.class,
      board: thisYear && st?.board ? st.board : r.board,
      subjects: thisYear && st?.subjects?.length ? st.subjects : r.subjects,
      totalFee: total,
      amountPaid: paid,
      balance,
      status,
      installments,
      dueDate,
      paymentDate: anyDateKey(r.paymentDate) || null,
    };
  }), [rawRecords, oldCourseFees, studentOf]);

  // Save that label on those records once, so every page (and the "Course Fee
  // already added" check) sees them as the course fee too.
  const labelled = useRef(new Set<string>());
  useEffect(() => {
    oldCourseFees.forEach(id => {
      if (labelled.current.has(id)) return;
      labelled.current.add(id);
      const r = allRecords.find(x => x.id === id);
      if (r) updateDocument("fees", id, { feeFor: "Course Fee", description: r.description ?? "" })
        .catch(err => { labelled.current.delete(id); console.error("[label course fee]", err); });
    });
  }, [oldCourseFees, allRecords]);

  // ── Due reminders (formerly the Balance / Due Fees page) ──────────────────
  const today = localToday();
  const isOverdue = (r: FeeDoc) => !!(r.dueDate && r.dueDate < today && (r.balance ?? 0) > 0);
  const overdueDays = (r: FeeDoc) => (isOverdue(r) ? daysPast(r.dueDate, today) : 0);

  // (students are loaded above, with the fee records)
  // Wait for both, so fees of inactive students never flash up before the student list arrives.
  const loading = feesLoading || studentsLoading;

  /** Each student's status ("Active", "Discontinued", "Alumni" …), by id. */
  const statusById = useMemo(() => new Map(students.map(s => [s.id, studentStatus(s.status)])), [students]);
  /** The student a fee belongs to (also for old records saved with only a typed name). */
  const linkedId = (r: { id: string }) => studentOf.get(r.id)?.id;
  /** The student's name as it is now (a fee keeps the name from when it was made). */
  const nameOf = (r: { studentName?: string; name?: string }) => r.studentName || r.name || "";
  /** A record's student status; a name typed by hand counts as Active. */
  const studentStatusOf = (r: { id: string }) => statusById.get(linkedId(r) ?? "") ?? "Active";

  /**
   * What this page lists: fee records of students on the Students list — Active,
   * Discontinued or Alumni (the "Student" filter narrows it) — plus records for
   * a name typed by hand. Fees of students moved to the Bin (or no longer on
   * the list) are left out; the records stay in the database, untouched.
   */
  const shownRecords = useMemo(
    () => allRecords.filter(r => studentOf.has(r.id)),
    [allRecords, studentOf]);

  // Active students with a fee on their record but no fee record yet — added
  // before fee records were made automatically. Offered as a one-click fix.
  const missingFee = useMemo(() => {
    const withRecord = new Set(allRecords.map(r => r.studentId).filter(Boolean));
    return students.filter(s =>
      studentStatus(s.status) === "Active" && (Number(s.totalFee) || 0) > 0 && !withRecord.has(s.id));
  }, [students, allRecords]);
  const [confirmCreate, setConfirmCreate] = useState(false);
  const [creating, setCreating] = useState<number | null>(null);
  const createMissing = async () => {
    const list = missingFee;
    setCreating(0);
    let made = 0, failed = 0;
    for (const s of list) {
      try { if (await ensureFeeRecordForStudent(s)) made++; } catch (err) { console.error("[create fee record]", s.name, err); failed++; }
      setCreating(c => (c ?? 0) + 1);
    }
    setCreating(null);
    setConfirmCreate(false);
    toast(failed
      ? { variant: "destructive", title: `${made} fee record(s) created, ${failed} failed`, description: "Try again for the rest." }
      : { title: `${made} fee record(s) created`, description: "These students now appear below." });
  };
  const phoneByStudent = useMemo(() => {
    const map = new Map<string, string>();
    students.forEach(s => { const n = studentWaNumber(s); if (n) map.set(s.id, n); });
    return map;
  }, [students]);

  /** One WhatsApp reminder for everything the student still owes. */
  const handleRemind = async (g: { key: string; name: string; cls?: string; charges: FeeDoc[] }) => {
    const owing = g.charges.filter(c => (c.balance ?? 0) > 0);
    if (!owing.length) return;
    const phone = phoneByStudent.get(g.key) ?? "";
    const overdue = owing.some(isOverdue);
    const template = overdue ? DEFAULT_TEMPLATES.overdue : DEFAULT_TEMPLATES.default;
    const balance = owing.reduce((s, c) => s + (c.balance ?? 0), 0);
    const dueDate = owing.map(c => c.dueDate).filter(Boolean).sort()[0];
    const one = owing.length === 1 ? owing[0] : null;
    openWhatsAppReminder(phone, fillReminder(template, {
      name: g.name, balance, class: g.cls, dueDate,
      // Several charges → "Course Fee + Exam Fee"
      feeFor: one?.feeFor, description: one ? one.description : owing.map(c => c.feeFor ?? c.description ?? "Fee").join(" + "),
    }));
    // Keep the reminder date for the Fees Reminder page; opening WhatsApp is
    // not proof the message was sent, so this page never disables repeat sends.
    try {
      await Promise.all(owing.map(c => updateDocument("fees", c.id, { reminderSentOn: today })));
    } catch {
      toast({ variant: "destructive", title: "Reminder opened, but date could not be saved", description: "You can still send the message in WhatsApp." });
    }
    if (!phone) toast({ title: "No number on file", description: `Pick ${g.name}'s parent in WhatsApp to send the reminder.` });
  };

  // Totals across every fee record in the branch (formerly the "Collected Fees" page).
  const totals = useMemo(() => {
    // One entry per student: due if any of their fee records still has a balance.
    const owes = new Map<string, boolean>();
    shownRecords.forEach(r => {
      const key = linkedId(r) || r.id;
      owes.set(key, (owes.get(key) ?? false) || (r.balance ?? 0) > 0);
    });
    const due = Array.from(owes.values()).filter(Boolean).length;
    const billed = shownRecords.reduce((s, r) => s + (r.totalFee ?? 0), 0);
    const collected = shownRecords.reduce((s, r) => s + (r.amountPaid ?? 0), 0);
    return {
      collected,
      // Share of everything billed that has been collected.
      rate: billed > 0 ? Math.round((collected / billed) * 100) : 0,
      balance:   shownRecords.reduce((s, r) => s + (r.balance ?? 0), 0),
      students:  owes.size,
      paidStudents: owes.size - due,
      dueStudents:  due,
    };
  }, [shownRecords]);

  // Collect payment dialog
  // The student being paid for, and where the money goes: "auto" (due first) or one charge's id.
  const [collectStudent, setCollectStudent] = useState<{ key: string; name: string; charges: FeeDoc[] } | null>(null);
  const [collectTarget, setCollectTarget] = useState("auto");
  const [payAmount, setPayAmount] = useState("");
  const [payMode, setPayMode] = useState<PaymentMode>("Cash");
  const [payDate, setPayDate] = useState(localToday());
  const [saving, setSaving] = useState(false);

  // Every record is listed on arrival; the filters narrow it live as you type.
  const records = useMemo(() => {
    const q = name.trim().toLowerCase();
    return shownRecords.filter(r =>
      (!q || nameOf(r).toLowerCase().includes(q) || (r.billNo ?? "").toLowerCase().includes(q)
        || (r.description ?? "").toLowerCase().includes(q)) &&
      (feeForFilter === "All" || (feeForFilter === "_none" ? !r.feeFor : r.feeFor === feeForFilter)) &&
      // "1" means Class 1 — not 10, 11 and 12 as well.
      (!classFilter.trim() || (classNumberOf(r.class) || (r.class ?? "")).toLowerCase() === (classNumberOf(classFilter) || classFilter.trim()).toLowerCase()) &&
      (!boardFilter || (r.board ?? "").toLowerCase().includes(boardFilter.toLowerCase())) &&
      (statusFilter === "All" ||
        (statusFilter === "Due" ? (r.balance ?? 0) > 0 : r.status === statusFilter)) &&
      (!onlyStudent || linkedId(r) === onlyStudent) &&
      (studentFilter === "All" || studentStatusOf(r) === studentFilter) &&
      (feeTypeFilter === "All" || feeTypeKey(r.feeType) === feeTypeKey(feeTypeFilter)) &&
      (overdueFilter === "All" || (() => {
        const o = OVERDUE_OPTIONS.find(x => x.value === overdueFilter);
        const d = overdueDays(r);
        return !!o && "min" in o && d >= o.min && d <= o.max;
      })())
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownRecords, name, classFilter, boardFilter, statusFilter, feeForFilter, studentFilter, feeTypeFilter, overdueFilter, statusById, onlyStudent]);
  /**
   * One row per student: their Course Fee and every extra charge (Exam Fee,
   * Study Material …) together, with combined Total / Paid / Balance. The fee
   * records stay separate in the database — only the list groups them.
   * A student is listed when any of their charges matches the filters; the row
   * then shows all their charges, so the totals are always complete.
   */
  type FeeRow = (typeof allRecords)[number];
  const groups = useMemo(() => {
    const keyOf = (r: FeeRow) => linkedId(r) || r.id;
    const all = new Map<string, FeeRow[]>();
    shownRecords.forEach(r => { const k = keyOf(r); all.set(k, [...(all.get(k) ?? []), r]); });
    const order: string[] = [];
    const seen = new Set<string>();
    records.forEach(r => { const k = keyOf(r); if (!seen.has(k)) { seen.add(k); order.push(k); } });
    return order.map(key => {
      // Course Fee first, then the extras in the order they fall due.
      const charges = [...(all.get(key) ?? [])].sort((a, b) =>
        (a.feeFor === "Course Fee" ? 0 : 1) - (b.feeFor === "Course Fee" ? 0 : 1)
        || (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
      const main = charges.find(c => c.feeFor === "Course Fee") ?? charges[0];
      const total = charges.reduce((s, c) => s + (c.totalFee ?? 0), 0);
      const paid = charges.reduce((s, c) => s + (c.amountPaid ?? 0), 0);
      const balance = charges.reduce((s, c) => s + Math.max(0, c.balance ?? 0), 0);
      const dueDates = charges.filter(c => (c.balance ?? 0) > 0 && c.dueDate).map(c => c.dueDate!).sort();
      const lastPaidRec = charges.filter(c => c.paymentDate).sort((a, b) => (b.paymentDate ?? "").localeCompare(a.paymentDate ?? ""))[0];
      const owing = charges.filter(c => (c.balance ?? 0) > 0);
      return {
        key,
        name: nameOf(main) || "—",
        studentStatus: studentStatusOf(main),
        cls: main.class, board: main.board, subjects: main.subjects ?? [],
        feeType: main.feeType,
        charges,
        total, paid, balance,
        dueDate: dueDates[0],
        overdue: charges.some(isOverdue),
        overdueDays: Math.max(0, ...charges.map(overdueDays)),
        lastPaid: lastPaidRec?.paymentDate ?? null,
        lastMode: lastPaidRec?.mode ?? null,
        status: total <= 0 ? (main.status ?? "—") : paid <= 0 ? "Unpaid" : balance <= 0 ? "Paid" : "Partially Paid",
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, shownRecords, statusById, today]);
  type StudentGroup = (typeof groups)[number];

  // Which students' charges are opened up (▸).
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpanded = (key: string) => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // Long lists are paged; Export CSV and the totals line still use every filtered student.
  const feePage = usePaged(groups, 25);

  // Export what the filters currently show (formerly the Report & Export page).
  const fmt = (n: number) => `₹${(n ?? 0).toLocaleString("en-IN")}`;
  /** "Course Fee ₹25,000 (paid ₹15,000); Exam Fee ₹500" */
  const chargesText = (g: StudentGroup) => g.charges.map(c =>
    `${c.feeFor ?? (c.description || "Fee")} ${fmt(c.totalFee ?? 0)}${(c.amountPaid ?? 0) > 0 ? ` (paid ${fmt(c.amountPaid ?? 0)})` : ""}`).join("; ");

  const handleExportCSV = () => {
    const headers = ["Student", "Student Status", "Charges", "Class", "Board", "Subjects", "Total Fee", "Paid", "Balance",
      "Next Due Date", "Overdue", "Days Overdue", "Fee Type", "Last Payment Mode", "Last Paid", "Status", "Bill Nos"];
    const rows = groups.map(g => [
      g.name, g.studentStatus, chargesText(g),
      g.cls ? `Class ${g.cls}` : "", g.board ?? "", g.subjects.join("; "),
      g.total, g.paid, g.balance,
      g.dueDate ?? "", g.overdue ? "Yes" : "", g.overdueDays || "", g.feeType || "Standard", g.lastMode ?? "", g.lastPaid ?? "", g.status,
      g.charges.map(c => c.billNo).filter(Boolean).join("; "),
    ]);
    exportToCSV(headers, rows, `fee-records-${today}`);
  };

  // Print: a separate letterhead document with every filtered record (not just this page).
  const [printing, setPrinting] = useState(false);
  const stopPrinting = useCallback(() => setPrinting(false), []);
  // One line per student; the charges are listed under "Fee For".
  const printRows: PrintFeeRow[] = printing ? groups.map(g => ({
    id: g.key, billNo: g.charges.map(c => c.billNo).filter(Boolean).join(", "), studentName: g.name, studentStatus: g.studentStatus,
    feeFor: g.charges.map(c => c.feeFor ?? (c.description ? "Other" : "Fee")).join(" + "),
    feeNote: g.charges.length > 1 ? chargesText(g) : "",
    className: g.cls, totalFee: g.total, amountPaid: g.paid,
    balance: g.balance, dueDate: g.dueDate, overdue: g.overdue, overdueDays: g.overdueDays,
    paymentDate: g.lastPaid, mode: g.lastMode, status: g.status,
  })) : [];
  const filterText = [
    name.trim() && `"${name.trim()}"`,
    classFilter.trim() && `Class ${classNumberOf(classFilter) || classFilter.trim()}`,
    boardFilter.trim(),
    feeForFilter !== "All" && (feeForFilter === "_none" ? "Fee For not set" : feeForFilter),
    statusFilter !== "All" && (statusFilter === "Due" ? "Due" : statusFilter),
    studentFilter !== "All" && `${studentFilter} students`,
    feeTypeFilter !== "All" && feeTypeFilter,
    overdueFilter !== "All" && OVERDUE_OPTIONS.find(o => o.value === overdueFilter)?.label,
  ].filter(Boolean).join(" · ");

  /** Collect for a student: all their charges (target "auto"), or one charge when `only` is given. */
  const openCollect = (g: { key: string; name: string; charges: FeeDoc[] }, only?: FeeDoc) => {
    const owing = g.charges.filter(c => (c.balance ?? 0) > 0);
    if (!owing.length) {
      toast({ title: "Fully Paid", description: `${g.name} has no balance.` });
      return;
    }
    const target = only ?? (owing.length === 1 ? owing[0] : null);
    setCollectStudent({ key: g.key, name: g.name, charges: owing });
    setCollectTarget(target ? target.id : "auto");
    setPayAmount(String(target ? target.balance : owing.reduce((s, c) => s + (c.balance ?? 0), 0)));
    setPayMode("Cash");
    setPayDate(localToday());
  };
  const collectMax = collectStudent
    ? collectTarget === "auto"
      ? collectStudent.charges.reduce((s, c) => s + (c.balance ?? 0), 0)
      : collectStudent.charges.find(c => c.id === collectTarget)?.balance ?? 0
    : 0;
  /** What the amount typed will pay, charge by charge (shown in the dialog). */
  const collectPreview = (() => {
    if (!collectStudent || collectTarget !== "auto") return [];
    const amt = parseFloat(payAmount);
    try { return amt > 0 ? allocatePayment(collectStudent.charges.map(c => ({ ...c, balance: c.balance ?? 0 })), amt) : []; }
    catch { return []; }
  })();
  const chargeName = (c: FeeDoc) => c.feeFor ?? (c.description || "Fee");

  const handleCollect = async () => {
    if (!collectStudent) return;
    const amount = parseFloat(payAmount);
    if (!amount || amount <= 0) {
      toast({ title: "Invalid Amount", description: "Enter a valid payment amount.", variant: "destructive" });
      return;
    }
    if (amount > collectMax) {
      toast({ title: "Excess Amount", description: "Payment cannot exceed balance.", variant: "destructive" });
      return;
    }
    const targets = collectTarget === "auto" ? collectStudent.charges : collectStudent.charges.filter(c => c.id === collectTarget);

    setSaving(true);
    try {
      // Read every record fresh inside one transaction, so two people collecting
      // at the same time can never overwrite each other's payment, and a split
      // payment is saved on all its records or on none.
      let split: { id: string; amount: number; label: string }[] = [];
      let books: { issued: string[]; pending: string[] } = { issued: [], pending: [] };
      await runTransaction(db, async tx => {
        const refs = targets.map(t => doc(db, "fees", t.id));
        const snaps = await Promise.all(refs.map(ref => tx.get(ref)));
        const fresh = snaps.map((snap, i) => {
          if (!snap.exists()) throw new Error("A fee record was removed a moment ago — please try again.");
          const cur = snap.data() as FeeDoc;
          const total = Number(cur.totalFee) || 0;
          const paidNow = Number(cur.amountPaid) || 0;
          const installments = cur.installments?.map(x => ({ ...x, date: anyDateKey(x.date) }));
          return {
            id: targets[i].id, ref: refs[i], cur, total, paidNow, installments,
            balance: Math.max(0, total - paidNow),
            dueDate: (installments?.length ? nextDueDate(installments, paidNow) : "") || anyDateKey(cur.dueDate) || "",
            feeFor: targets[i].feeFor,
          };
        });
        const owed = fresh.reduce((s, f) => s + f.balance, 0);
        if (amount > owed) throw new Error(`Only ${fmt(owed)} is still due — it was updated a moment ago.`);
        const parts = allocatePayment(fresh, amount);
        split = parts.map(p => ({ ...p, label: chargeName(targets.find(t => t.id === p.id)!) }));

        // Items (handbook, bag …) whose fee this payment finishes: they leave stock now — once only
        // (reserved → issued). Every read happens before any write, as transactions require.
        const issues = itemIssuesOnPayment(
          parts.map(p => ({ p, f: fresh.find(x => x.id === p.id)! }))
            .filter(({ p, f }) => f.paidNow + p.amount >= f.total)
            .map(({ f }) => ({ ...f.cur, id: f.id, ref: f.ref })),
          { studentId: collectStudent.key, studentName: collectStudent.name, payDate, branchId: currentBranch ?? "" },
        );
        const itemState = await issues.read(tx);
        const { feeFields: bookFields, issued, pending } = issues.write(tx, itemState);
        books = { issued, pending };

        parts.forEach(p => {
          const f = fresh.find(x => x.id === p.id)!;
          const newAmountPaid = f.paidNow + p.amount;
          const newBalance = f.total - newAmountPaid;
          tx.update(f.ref, {
            ...(bookFields.get(f.id) ?? {}),
            amountPaid: newAmountPaid,
            balance: newBalance,
            status: newBalance <= 0 ? "Paid" : "Partially Paid",
            paymentDate: payDate,
            mode: payMode,
            // Due date moves on to the next installment the payments don't cover yet.
            ...(f.installments?.length ? { dueDate: nextDueDate(f.installments, newAmountPaid) || anyDateKey(f.cur.dueDate) || "" } : {}),
            updatedAt: serverTimestamp(),
          });
        });
      });
      const splitText = split.map(s => `${s.label} ${fmt(s.amount)}`).join(", ");
      logAuditAuto("Update", "fees",
        `Collected ${fmt(amount)} (${payMode}) from "${collectStudent.name}" — ${splitText} (ids: ${split.map(s => s.id).join(", ")})`,
        { branchId: currentBranch ?? "" });

      toast({
        title: "Payment Collected",
        description: `${fmt(amount)} collected from ${collectStudent.name} via ${payMode}${split.length > 1 ? ` — ${splitText}` : ""}.`
          + (books.issued.length ? ` Hand over: ${books.issued.join(", ")} (issued from stock).` : "")
          + (books.pending.length ? ` ${books.pending.join(", ")}: out of stock — give it when stock arrives.` : ""),
      });
      setCollectStudent(null);
    } catch (err) {
      toast({ title: "Payment not saved", description: err instanceof Error && err.message ? err.message : "Could not save payment.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const hasFilters = !!(name || classFilter || boardFilter || statusFilter !== "All" || feeForFilter !== "All" || studentFilter !== "All" || feeTypeFilter !== "All" || overdueFilter !== "All" || !!onlyStudent);
  // Filtering is already live; Search (or Enter) just moves focus off the input.
  const handleSearch = () => (document.activeElement as HTMLElement | null)?.blur();
  const handleClear = () => {
    setName(""); setClassFilter(""); setBoardFilter(""); setStatusFilter("All"); setFeeForFilter("All"); setStudentFilter("All"); setFeeTypeFilter("All"); setOverdueFilter("All"); setOnlyStudent("");
  };

  const STATUS_COLORS: Record<string, string> = {
    "Paid":           "bg-green-100 text-green-700",
    "Partially Paid": "bg-amber-100 text-amber-700",
    "Unpaid":         "bg-red-100 text-red-700",
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Collect Fees" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/fees" className="hover:text-[#0D7C8F]">Fees</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Collect Fees</span>
        </div>

        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-bold text-[#1E2A4A]">Collect Fees</h2>
          <div className="flex flex-wrap gap-2">
            {/* Print / Export cover the records the filters currently show */}
            <Button variant="outline" className="gap-2" onClick={() => setPrinting(true)} disabled={groups.length === 0 || printing}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button variant="outline" className="gap-2" onClick={handleExportCSV} disabled={groups.length === 0}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Link href="/admin/fees/add">
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2">
                <PlusCircle className="h-4 w-4" /> Add Fee Record
              </Button>
            </Link>
          </div>
        </div>

        {!loading && missingFee.length > 0 && (
          <Card className="border-amber-300 bg-amber-50">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-amber-900">
                <span className="font-semibold">{missingFee.length} student(s)</span> have fees on their student record but no fee record here
                ({missingFee.slice(0, 3).map(s => s.name).join(", ")}{missingFee.length > 3 ? ", …" : ""}).
              </p>
              <Button size="sm" className="bg-amber-600 hover:bg-amber-700" onClick={() => setConfirmCreate(true)}>
                Create missing fee records
              </Button>
            </CardContent>
          </Card>
        )}

        <Dialog open={confirmCreate} onOpenChange={v => { if (creating === null) setConfirmCreate(v); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Create Fee Records</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Create fee records for {missingFee.length} student(s) from the fees entered on Add Student
              (total fee, installments and due dates). Students who already have any fee record are skipped.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmCreate(false)} disabled={creating !== null}>Cancel</Button>
              <Button className="bg-amber-600 hover:bg-amber-700" onClick={createMissing} disabled={creating !== null}>
                {creating !== null ? `Creating ${creating} / ${missingFee.length}…` : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {[
            { label: "Total Collected",   value: fmt(totals.collected), icon: CheckCircle2, bg: "bg-green-100", tone: "text-green-600" },
            { label: "Collection Rate",   value: `${totals.rate}%`,     icon: TrendingUp,   bg: "bg-teal-100",  tone: "text-teal-600" },
            { label: "Remaining Balance", value: fmt(totals.balance),   icon: IndianRupee,  bg: "bg-red-100",   tone: "text-red-600" },
            { label: "Students",          value: totals.students,       icon: Users,        bg: "bg-blue-100",  tone: "text-[#1E2A4A]", filter: "All" },
            { label: "Paid Students",     value: totals.paidStudents,   icon: Check,        bg: "bg-green-100", tone: "text-green-600", filter: "Paid" },
            { label: "Due Students",      value: totals.dueStudents,    icon: AlertCircle,  bg: "bg-amber-100", tone: "text-amber-600", filter: "Due" },
          ].map(c => (
            <Card
              key={c.label}
              className={`border-none shadow-sm ${c.filter ? "cursor-pointer hover:shadow-md transition-shadow" : ""} ${c.filter && c.filter !== "All" && statusFilter === c.filter ? "ring-2 ring-[#0D7C8F]" : ""}`}
              onClick={c.filter ? () => setStatusFilter(c.filter!) : undefined}
              title={c.filter && c.filter !== "All" ? `Show ${c.label.toLowerCase()}` : undefined}
            >
              <CardContent className="p-4 flex items-center gap-3">
                <div className={`h-10 w-10 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                  <c.icon className={`h-5 w-5 ${c.tone}`} />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{c.label}</p>
                  {loading
                    ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground mt-1" />
                    : <p className={`text-xl font-bold ${c.tone}`}>{c.value}</p>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Filter bar */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="flex flex-wrap gap-3 items-end">
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Student / Bill No</p>
                <Input autoCapitalize="off" className="w-48" placeholder="Search name or bill no..." value={name}
                  onChange={e => setName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleSearch()} />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Class</p>
                <Select value={classFilter || "All"} onValueChange={v => setClassFilter(v === "All" ? "" : v)}>
                  <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Classes</SelectItem>
                    {classOptions.map(c => <SelectItem key={c} value={c}>{`Class ${c}`}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Board</p>
                <Select value={boardFilter || "All"} onValueChange={v => setBoardFilter(v === "All" ? "" : v)}>
                  <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Boards</SelectItem>
                    {boardOptions.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Fee For</p>
                <Select value={feeForFilter} onValueChange={setFeeForFilter}>
                  <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Fees</SelectItem>
                    {FEE_FOR.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    <SelectItem value="_none">Not specified</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Status</p>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Status</SelectItem>
                    <SelectItem value="Due">Due (any balance)</SelectItem>
                    <SelectItem value="Unpaid">Unpaid</SelectItem>
                    <SelectItem value="Partially Paid">Partially Paid</SelectItem>
                    <SelectItem value="Paid">Paid</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Student</p>
                <Select value={studentFilter} onValueChange={setStudentFilter}>
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Students</SelectItem>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Discontinued">Discontinued</SelectItem>
                    <SelectItem value="Alumni">Alumni</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Fee Type</p>
                <Select value={feeTypeFilter} onValueChange={setFeeTypeFilter}>
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Fee Types</SelectItem>
                    {FEE_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase text-muted-foreground">Overdue</p>
                <Select value={overdueFilter} onValueChange={setOverdueFilter}>
                  <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {OVERDUE_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" onClick={handleSearch}>
                <Search className="h-4 w-4" /> Search
              </Button>
              {hasFilters && (
                <Button variant="outline" onClick={handleClear}>Clear</Button>
              )}
            </div>
          </CardContent>
        </Card>

        <Suspense fallback={null}><FiltersFromLink onStudent={setStudentFilter} onFeeType={setFeeTypeFilter} onOverdue={setOverdueFilter} onOnly={setOnlyStudent} /></Suspense>
        {printing && <FeeRecordsPrint rows={printRows} filters={filterText} onDone={stopPrinting} />}

        {onlyStudent && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#0D7C8F]/30 bg-[#0D7C8F]/5 px-4 py-2 text-sm text-[#1E2A4A]">
            <span className="font-medium">Showing:</span>
            <span>{students.find(s => s.id === onlyStudent)?.name ?? "one student"}&apos;s fees only</span>
            <Button variant="ghost" size="sm" className="ml-auto h-7" onClick={() => setOnlyStudent("")}>Show all students</Button>
          </div>
        )}

        {/* Results */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b py-3 px-6">
            <CardTitle className="text-base flex items-center gap-2">
              <IndianRupee className="h-4 w-4 text-[#0D7C8F]" />
              {groups.length} Student{groups.length !== 1 ? "s" : ""}
              <span className="text-xs font-normal text-muted-foreground">
                · {groups.reduce((s, g) => s + g.charges.length, 0)} fee record{groups.reduce((s, g) => s + g.charges.length, 0) !== 1 ? "s" : ""} · click ▸ to see each charge
              </span>
            </CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Student</TableHead>
                  <TableHead>Fees</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead className="hidden lg:table-cell">Subjects</TableHead>
                  <TableHead className="text-right">Total Fee</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right print:hidden">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={11} className="h-32 text-center">
                      <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ) : groups.length > 0 ? feePage.items.map(g => {
                  const open = expanded.has(g.key);
                  return (
                  <Fragment key={g.key}>
                  <TableRow className={`h-16 ${g.overdue ? "bg-red-50/40 hover:bg-red-50/70" : "hover:bg-slate-50/50"}`}>
                    <TableCell className="pr-0">
                      <Button variant="ghost" size="icon" className="h-7 w-7" title={open ? "Hide charges" : "Show each charge"}
                        onClick={() => toggleExpanded(g.key)}>
                        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </Button>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-semibold text-sm text-[#1E2A4A]">
                      <span className="inline-block max-w-[150px] truncate align-middle" title={g.name}>{g.name}</span>
                      {g.studentStatus !== "Active" && (
                        <Badge className={`ml-1.5 text-[10px] ${g.studentStatus === "Alumni"
                          ? "bg-purple-100 text-purple-700 hover:bg-purple-100"
                          : "bg-slate-200 text-slate-700 hover:bg-slate-200"}`}>
                          {g.studentStatus}
                        </Badge>
                      )}
                    </TableCell>
                    {/* Individual fee labels are shown in the expanded charge rows below. */}
                    <TableCell className="min-w-[170px] max-w-[260px] text-xs text-muted-foreground">
                      {g.charges.length} fee {g.charges.length === 1 ? "record" : "records"}
                    </TableCell>
                    <TableCell className="text-sm">
                      {g.cls ? `Class ${g.cls}` : "—"}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell max-w-[180px] text-xs text-muted-foreground">
                      <div className="flex min-w-0 items-center gap-1 whitespace-nowrap" title={g.subjects.join(", ") || "—"}>
                        <span className="min-w-0 flex-1 truncate">
                          {g.subjects.length ? g.subjects.slice(0, 2).join(", ") : "—"}
                        </span>
                        {g.subjects.length > 2 && (
                          <span className="shrink-0 text-[10px] font-medium text-[#0D7C8F]">+{g.subjects.length - 2} more</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium">{fmt(g.total)}</TableCell>
                    <TableCell className="text-right font-semibold text-green-600">
                      {fmt(g.paid)}
                    </TableCell>
                    <TableCell className={`text-right font-bold ${g.balance > 0 ? "text-red-600" : "text-green-600"}`}>
                      {fmt(g.balance)}
                    </TableCell>
                    <TableCell className={`whitespace-nowrap text-xs ${g.overdue ? "text-red-600 font-semibold" : "text-muted-foreground"}`}>
                      <div className="flex items-center gap-1">
                        <span>{g.dueDate ?? "—"}</span>
                        {g.overdue && (
                          <Badge className="bg-red-100 text-red-700 text-[10px] hover:bg-red-100">
                            Overdue · {g.overdueDays}d
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge className={`text-xs ${STATUS_COLORS[g.status] ?? "bg-slate-100 text-slate-700"}`}>
                        {g.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right print:hidden">
                      {g.balance > 0 ? (
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            className="h-8 text-xs bg-[#0D7C8F] hover:bg-[#0a6275] gap-1"
                            onClick={() => openCollect(g)}
                          >
                            <CreditCard className="h-3 w-3" /> Collect
                          </Button>
                          <Button
                            variant="outline" size="sm"
                            className="h-8 text-xs gap-1 border-green-600 text-green-600 hover:bg-green-600 hover:text-white"
                            title="Open WhatsApp reminder — you can send it again any time"
                            onClick={() => handleRemind(g)}
                          >
                            <MessageCircle className="h-3 w-3" /> Remind
                          </Button>
                        </div>
                      ) : (
                        <Badge className="bg-green-100 text-green-700 text-xs gap-1">
                          <Check className="h-3 w-3" /> Paid
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>

                  {/* Individual charges are shown as cards; the full record is available on demand. */}
                  {open && g.charges.map(c => (
                    <TableRow key={c.id} className="bg-slate-50/50 hover:bg-slate-50/50">
                      <TableCell colSpan={11} className="px-3 py-2 md:px-8">
                        <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm md:p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                {c.feeFor ? (
                                  <Badge variant="outline" className={`text-[10px] font-bold ${FEE_FOR_STYLE[c.feeFor] ?? FEE_FOR_STYLE.Other}`}>{c.feeFor}</Badge>
                                ) : (
                                  <button type="button" className="text-xs italic text-muted-foreground hover:text-[#0D7C8F]"
                                    onClick={() => setFeeForEdit({ id: c.id, name: g.name, feeFor: "", description: c.description ?? "" })}>
                                    Not specified · <span className="not-italic font-semibold underline">Set fee type</span>
                                  </button>
                                )}
                                {c.description && <span className="text-xs text-muted-foreground">{c.description}</span>}
                                <Badge className={`text-[10px] ${STATUS_COLORS[c.status] ?? "bg-slate-100 text-slate-700"}`}>{c.status}</Badge>
                              </div>
                              <p className="mt-1 text-[11px] text-muted-foreground">
                                Bill No: <span className="font-mono font-medium text-slate-700">{c.billNo || "—"}</span>
                                <span className="mx-1.5 text-slate-300">·</span>
                                Bill date: <span className="font-medium text-slate-700">{(c.amountPaid ?? 0) > 0 ? c.paymentDate || "—" : "Not paid"}</span>
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5 print:hidden">
                              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs"
                                title="View full fee details" onClick={() => setDetailsTarget(c)}>
                                <Eye className="h-3.5 w-3.5" /> View details
                              </Button>
                              {(c.balance ?? 0) > 0 && (
                                <Button variant="outline" size="sm" className="h-8 gap-1.5 border-[#0D7C8F] text-xs text-[#0D7C8F]"
                                  title="Collect for this charge only" onClick={() => openCollect(g, c)}>
                                  <CreditCard className="h-3.5 w-3.5" /> Collect
                                </Button>
                              )}
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600"
                                title="Remove this fee record" onClick={() => setRemoveTarget(c)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {[
                              { label: "Total fee", value: fmt(c.totalFee), tone: "text-slate-800" },
                              { label: "Paid", value: fmt(c.amountPaid), tone: "text-green-700" },
                              { label: "Balance", value: fmt(c.balance), tone: (c.balance ?? 0) > 0 ? "text-red-600" : "text-green-700" },
                              { label: "Next due", value: (c.balance ?? 0) > 0 ? c.dueDate || "—" : "—", tone: isOverdue(c) ? "text-red-600" : "text-slate-800" },
                            ].map(item => (
                              <div key={item.label} className="rounded-md bg-slate-50 px-3 py-2">
                                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{item.label}</p>
                                <p className={`mt-0.5 text-xs font-semibold ${item.tone}`}>{item.value}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  </Fragment>
                  );
                }) : (
                  <TableRow>
                    <TableCell colSpan={11} className="h-32 text-center text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <IndianRupee className="h-8 w-8 opacity-20" />
                        <p>{hasFilters ? "No fee records match these filters." : "No fee records found."}</p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <TablePager pager={feePage} label="students" />
        </Card>

        {/* Full details for an individual fee record */}
        <Dialog open={!!detailsTarget} onOpenChange={v => { if (!v) setDetailsTarget(null); }}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2 text-[#1E2A4A]">
                Fee details
                {detailsTarget && <Badge className={`text-[10px] ${STATUS_COLORS[detailsTarget.status] ?? "bg-slate-100 text-slate-700"}`}>{detailsTarget.status}</Badge>}
              </DialogTitle>
            </DialogHeader>
            {detailsTarget && (
              <div className="space-y-5">
                <div className="rounded-lg border bg-slate-50 p-4">
                  <p className="font-semibold text-[#1E2A4A]">{detailsTarget.studentName ?? detailsTarget.name ?? "—"}</p>
                  <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                    <p><span className="text-muted-foreground">Bill No:</span> <span className="font-mono font-medium">{detailsTarget.billNo || "—"}</span></p>
                    <p><span className="text-muted-foreground">Fee:</span> {feeForText(detailsTarget) || "Not specified"}</p>
                    <p><span className="text-muted-foreground">Class / Board:</span> {detailsTarget.class || "—"} / {detailsTarget.board || "—"}</p>
                    <p><span className="text-muted-foreground">Subjects:</span> {detailsTarget.subjects?.join(", ") || "—"}</p>
                    <p><span className="text-muted-foreground">Payment mode:</span> {detailsTarget.mode || "—"}</p>
                    <p><span className="text-muted-foreground">Bill date (paid):</span> {(detailsTarget.amountPaid ?? 0) > 0 ? detailsTarget.paymentDate || "—" : "Not paid"}</p>
                    <p><span className="text-muted-foreground">Next due date:</span> {(detailsTarget.balance ?? 0) > 0 ? detailsTarget.dueDate || "—" : "—"}</p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-md border border-slate-200 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Total fee</p>
                    <p className="mt-1 text-sm font-bold">{fmt(detailsTarget.totalFee)}</p>
                  </div>
                  <div className="rounded-md border border-green-200 bg-green-50 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-green-700">Paid</p>
                    <p className="mt-1 text-sm font-bold text-green-700">{fmt(detailsTarget.amountPaid)}</p>
                  </div>
                  <div className={`rounded-md border p-3 ${(detailsTarget.balance ?? 0) > 0 ? "border-red-200 bg-red-50" : "border-slate-200 bg-slate-50"}`}>
                    <p className={`text-[10px] font-medium uppercase tracking-wide ${(detailsTarget.balance ?? 0) > 0 ? "text-red-600" : "text-muted-foreground"}`}>Balance</p>
                    <p className={`mt-1 text-sm font-bold ${(detailsTarget.balance ?? 0) > 0 ? "text-red-600" : "text-slate-700"}`}>{fmt(detailsTarget.balance)}</p>
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-semibold text-[#1E2A4A]">Installment schedule</h3>
                  <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2">Installment</th>
                          <th className="px-3 py-2 text-right">Scheduled amount</th>
                          <th className="px-3 py-2">Bill date</th>
                          <th className="px-3 py-2">Due date</th>
                          <th className="px-3 py-2">Payment mode</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detailsTarget.installments?.length
                          ? detailsTarget.installments
                          : [{ amount: detailsTarget.totalFee, date: detailsTarget.dueDate ?? "" }]
                        ).map((installment, index, list) => {
                          const previouslyScheduled = list.slice(0, index).reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
                          const hasPaymentForInstallment = (Number(detailsTarget.amountPaid) || 0) > previouslyScheduled;
                          return (
                            <tr key={`${detailsTarget.id}-details-${index}`} className="border-t">
                              <td className="px-3 py-2">{list.length > 1 ? `Installment ${index + 1}` : "Full amount"}</td>
                              <td className="px-3 py-2 text-right font-semibold">{fmt(Number(installment.amount) || 0)}</td>
                              <td className="px-3 py-2">{hasPaymentForInstallment ? detailsTarget.paymentDate || "—" : "—"}</td>
                              <td className="px-3 py-2">{installment.date || "—"}</td>
                              <td className="px-3 py-2">{hasPaymentForInstallment ? detailsTarget.mode || "—" : "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setDetailsTarget(null)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Remove a fee record */}
        <Dialog open={!!removeTarget} onOpenChange={v => { if (!v && !removing) setRemoveTarget(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Remove Fee Record</DialogTitle>
            </DialogHeader>
            {removeTarget && (
              <div className="space-y-3 text-sm">
                <div className="bg-slate-50 rounded-lg p-3 space-y-0.5">
                  <p className="font-semibold text-[#1E2A4A]">{removeTarget.studentName ?? removeTarget.name ?? "—"}</p>
                  {feeForText(removeTarget) && <p className="text-xs font-semibold text-[#0D7C8F]">{feeForText(removeTarget)}</p>}
                  <p className="text-xs text-muted-foreground">
                    {removeTarget.billNo && <>Bill: <span className="font-mono">{removeTarget.billNo}</span> · </>}
                    Total {fmt(removeTarget.totalFee)} · Paid {fmt(removeTarget.amountPaid)}
                  </p>
                </div>
                {(removeTarget.amountPaid ?? 0) > 0 ? (
                  <p className="text-red-600 font-medium">
                    {fmt(removeTarget.amountPaid)} has already been collected on this record. Removing it also removes that
                    payment from totals, receipts and reports. This cannot be undone.
                  </p>
                ) : (
                  <p className="text-muted-foreground">This fee record will be permanently removed. This cannot be undone.</p>
                )}
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setRemoveTarget(null)} disabled={removing}>Cancel</Button>
              <Button variant="destructive" onClick={handleRemove} disabled={removing}>
                {removing ? "Removing…" : "Remove"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Set "Fee For" on an older record */}
        <Dialog open={!!feeForEdit} onOpenChange={v => { if (!v && !savingFeeFor) setFeeForEdit(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>What is this fee for?</DialogTitle>
            </DialogHeader>
            {feeForEdit && (
              <div className="space-y-4 py-1">
                <p className="text-sm text-muted-foreground">{feeForEdit.name}</p>
                <div className="space-y-2">
                  <Label>Fee For *</Label>
                  <Select value={feeForEdit.feeFor} onValueChange={v => setFeeForEdit(e => e && { ...e, feeFor: v as FeeFor })}>
                    <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                    <SelectContent>
                      {FEE_FOR.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Description{feeForEdit.feeFor === "Other" ? " *" : ""}</Label>
                  <Input maxLength={80} value={feeForEdit.description}
                    onChange={ev => setFeeForEdit(e => e && { ...e, description: ev.target.value })}
                    placeholder="e.g. Board exam fee – March 2027" />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setFeeForEdit(null)} disabled={savingFeeFor}>Cancel</Button>
              <Button className="bg-[#0D7C8F] hover:bg-[#0a6275]" onClick={saveFeeFor} disabled={savingFeeFor || !feeForEdit?.feeFor}>
                {savingFeeFor ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Collect Payment Dialog */}
        <Dialog open={!!collectStudent} onOpenChange={open => { if (!open && !saving) setCollectStudent(null); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-[#0D7C8F]" /> Collect Payment
              </DialogTitle>
            </DialogHeader>

            {collectStudent && (
              <div className="space-y-4 py-1">
                <div className="bg-slate-50 rounded-lg p-3 space-y-1.5">
                  <p className="font-semibold text-[#1E2A4A]">{collectStudent.name}</p>
                  {/* What they owe, charge by charge */}
                  {payOrder(collectStudent.charges.map(c => ({ ...c, balance: c.balance ?? 0 }))).map(c => (
                    <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Badge variant="outline" className={`text-[10px] font-bold ${c.feeFor ? FEE_FOR_STYLE[c.feeFor] ?? FEE_FOR_STYLE.Other : ""}`}>{chargeName(c)}</Badge>
                        {c.dueDate && <span className="text-muted-foreground">due {c.dueDate}</span>}
                      </span>
                      <span className="text-red-600 font-semibold">{fmt(c.balance)}</span>
                    </div>
                  ))}
                  {collectStudent.charges.length > 1 && (
                    <p className="text-xs text-muted-foreground border-t pt-1.5 flex justify-between">
                      Total due <span className="text-red-600 font-bold">{fmt(collectStudent.charges.reduce((s, c) => s + (c.balance ?? 0), 0))}</span>
                    </p>
                  )}
                </div>

                {collectStudent.charges.length > 1 && (
                  <div className="space-y-2">
                    <Label>Pay towards</Label>
                    <Select value={collectTarget} onValueChange={v => {
                      setCollectTarget(v);
                      const c = collectStudent.charges.find(x => x.id === v);
                      setPayAmount(String(c ? c.balance : collectStudent.charges.reduce((s, x) => s + (x.balance ?? 0), 0)));
                    }}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">All fees — the one due first is paid first</SelectItem>
                        {collectStudent.charges.map(c => (
                          <SelectItem key={c.id} value={c.id}>{chargeName(c)} only ({fmt(c.balance)} due)</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Payment Amount *</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-muted-foreground text-sm">₹</span>
                    <Input
                      className="pl-7"
                      type="number"
                      value={payAmount}
                      onChange={e => setPayAmount(e.target.value)}
                      max={collectMax}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Max: {fmt(collectMax)}
                  </p>
                  {collectPreview.length > 1 && (
                    <p className="text-xs text-[#0D7C8F]">
                      This pays: {collectPreview.map(p => `${chargeName(collectStudent.charges.find(c => c.id === p.id)!)} ${fmt(p.amount)}`).join(" + ")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>Payment Mode</Label>
                  <Select value={payMode} onValueChange={v => setPayMode(v as PaymentMode)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(["Cash", "UPI", "Cheque", "NEFT"] as PaymentMode[]).map(m => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Payment Date</Label>
                  <Input
                    type="date"
                    value={payDate}
                    max={localToday()}
                    onChange={e => setPayDate(e.target.value)}
                  />
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setCollectStudent(null)} disabled={saving}>Cancel</Button>
              <Button
                className="bg-[#0D7C8F] hover:bg-[#0a6275]"
                onClick={handleCollect}
                disabled={saving}
              >
                {saving ? "Saving…" : "Confirm Payment"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
