"use client";

import { BOARD_FILTER_OPTIONS } from "@/config/boards";
import { CLASS_FILTER_OPTIONS } from "@/config/academics";
import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import {
  ChevronLeft, ChevronRight, Printer, Download, FileText, IndianRupee, Loader2, MessageCircle, Check, ExternalLink,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { useBranch } from "@/context/BranchContext";
import { useSettings } from "@/context/SettingsContext";
import { printOnlyCss } from "@/lib/printOnly";
import { createFeeReceiptPdf, downloadFeeReceiptPdf, downloadFeeReceiptsBulk, feeReceiptFileName, receiptShowsUpiQr, type ReceiptData } from "@/lib/feeReceipt";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { feeForText } from "@/lib/studentFees";
import { toast } from "@/hooks/use-toast";
import { usePaged } from "@/components/ui/table-pager";
import { feeStudentMap } from "@/lib/feeStudents";
import { studentWaNumber } from "@/lib/feeReminder";
import { downloadBlob } from "@/lib/reportFiles";
import { updateDocument } from "@/services/firestoreService";

const QR_ACCOUNTS = [
  { id: "bank-1", label: "Bank Account 1" },
  { id: "bank-2", label: "Bank Account 2" },
  { id: "bank-3", label: "Bank Account 3" },
] as const;
const PAYMENT_METHODS = ["Cash", "UPI", "Account Transfer"] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const paymentMethodOf = (mode?: string | null): PaymentMethod => {
  if (!mode) return "Cash";
  if (/upi/i.test(mode ?? "")) return "UPI";
  if (/cash/i.test(mode ?? "")) return "Cash";
  return "Account Transfer";
};

// Shape written by Add Fee Record and updated by Collect Fees
interface FeeDoc {
  id: string;
  studentId?: string;
  studentName?: string;
  name?: string;
  class?: string;
  board?: string;
  subjects?: string[];
  billNo?: string;
  totalFee?: number;
  amountPaid?: number;
  balance?: number;
  paymentDate?: string | null;
  mode?: string | null;
  notes?: string;
  feeFor?: string;
  description?: string;
  dueDate?: string;
  installments?: { amount: number; date: string }[];
  /** Last day the receipt was sent to the parent on WhatsApp (yyyy-mm-dd) */
  receiptSentOn?: string;
  /** Which receipt that send was: "due" (balance left) or "paid" (paid in full) */
  receiptSentFor?: "due" | "paid";
}

/** Status filter on the list */
const STATUS_FILTERS = [
  { value: "All",  label: "All Status" },
  { value: "Due",  label: "Fee Due" },
  { value: "Paid", label: "Fully Paid" },
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

// Class is typed free-form on Add Fee Record ("10", "Class 10", "10th"), so compare the number only
const classNumber = (c?: string) => (c ?? "").match(/\d+/)?.[0] ?? "";

const amountInWords = (amount: number) => {
  const n = Math.max(0, Math.floor(amount));
  if (!n) return "Zero";
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const underHundred = (v: number) => v < 20 ? ones[v] : `${tens[Math.floor(v / 10)]}${v % 10 ? ` ${ones[v % 10]}` : ""}`;
  const underThousand = (v: number) => v < 100 ? underHundred(v) : `${ones[Math.floor(v / 100)]} Hundred${v % 100 ? ` ${underHundred(v % 100)}` : ""}`;
  const parts: [number, string][] = [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [1, ""]];
  let remainder = n, words = "";
  for (const [divisor, label] of parts) {
    if (remainder >= divisor) {
      const count = Math.floor(remainder / divisor);
      words += `${underThousand(count)}${label ? ` ${label}` : ""} `;
      remainder %= divisor;
    }
  }
  return words.trim();
};

function ReceiptSlip({ receipt }: { receipt: ReceiptData }) {
  const classBoard = receipt.classBoard.match(/Class\s+([^—]+)\s*—\s*(.+)/);
  const nextPaymentDate = receipt.balance > 0 ? receipt.nextPaymentDate : "";
  const isUpiSelected = receiptShowsUpiQr(receipt);
  const isPaidInFull = receipt.collected > 0 && receipt.balance <= 0;
  const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  const dateLabel = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  };
  const statusLabel = isPaidInFull ? "Paid in full" : receipt.collected > 0 ? "Part payment received" : "Payment due";
  const statusStyle = isPaidInFull
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : receipt.collected > 0
      ? "border-amber-200 bg-amber-50 text-amber-700"
      : "border-rose-200 bg-rose-50 text-rose-700";

  return (
    <div className="receipt-slip-print overflow-hidden bg-white text-slate-800">
      <style>{`
        @media print {
          .receipt-slip-print {
            width: 100% !important;
            zoom: 0.78 !important;
            margin-left: 0 !important;
            break-inside: avoid-page !important;
            page-break-inside: avoid !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .receipt-page {
            break-inside: avoid-page !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>
      <header className="border-b border-slate-200 bg-white px-5 py-7 text-slate-800 sm:px-8 sm:py-8">
        <div className="flex flex-col items-center text-center">
          <img src="/Logo-bcc.webp" alt={receipt.appName} className="h-32 w-32 object-contain sm:h-36 sm:w-36" />
          <p className="mt-2 max-w-full break-words text-xl font-bold tracking-tight text-[#1E2A4A] sm:text-2xl">{receipt.appName}</p>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.24em] text-slate-500">Official fee receipt</p>
          <p className="mt-3 text-[9px] font-bold uppercase tracking-[0.2em] text-slate-400">Payment status</p>
          <span className={`mt-1 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide ${statusStyle}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isPaidInFull ? "bg-emerald-500" : receipt.collected > 0 ? "bg-amber-500" : "bg-rose-500"}`} />
            {statusLabel}
          </span>
        </div>
        <div className="mx-auto mt-5 grid max-w-lg grid-cols-2 gap-3 border-t border-slate-200 pt-4">
          <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-left">
            <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-400">Receipt number</p>
            <p className="mt-1 truncate font-mono text-sm font-semibold tracking-wide text-[#1E2A4A]">{receipt.billNo || "—"}</p>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-left">
            <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-400">Receipt date</p>
            <p className="mt-1 text-sm font-semibold text-[#1E2A4A]">{receipt.receiptDate}</p>
          </div>
        </div>
      </header>

      <div className="space-y-5 p-5 sm:p-8">
        <section>
          <div className="mb-3 flex items-center gap-2">
            <span className="h-4 w-1 rounded-full bg-[#0D7C8F]" />
            <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Student information</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: "Student name", value: receipt.studentName, featured: true },
              { label: "Standard", value: classBoard?.[1]?.trim() || "—" },
              { label: "Board", value: classBoard?.[2]?.trim() || "—" },
            ].map(item => (
              <div key={item.label} className={`min-w-0 rounded-xl border p-3.5 ${item.featured ? "border-teal-100 bg-teal-50/60 sm:col-span-1" : "border-slate-200 bg-slate-50/60"}`}>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">{item.label}</p>
                <p className="mt-1.5 break-words text-sm font-semibold text-slate-800">{item.value}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="h-4 w-1 rounded-full bg-[#0D7C8F]" />
              <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Subjects</h3>
            </div>
            <div className="flex flex-wrap gap-2">
              {receipt.subjects?.length ? receipt.subjects.map((subject, index) => (
                <span key={`${subject}-${index}`} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700">{subject}</span>
              )) : <span className="text-xs text-slate-400">—</span>}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="h-4 w-1 rounded-full bg-[#0D7C8F]" />
              <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Paid towards</h3>
            </div>
            <div className="flex flex-wrap gap-2">
              {[receipt.feeFor || "Tuition Fee", "Hand Book", "Book Material"].map((item, index) => (
                <span key={`${item}-${index}`} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700">{item}</span>
              ))}
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex items-center justify-between bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="h-4 w-1 rounded-full bg-[#0D7C8F]" />
              <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Payment details</h3>
            </div>
            {receipt.payments.length > 0 && <span className="text-[10px] font-medium text-slate-400">{receipt.payments.length} payment{receipt.payments.length === 1 ? "" : "s"}</span>}
          </div>
          <div className="hidden grid-cols-[1.2fr_1fr_1fr_auto] gap-3 border-y border-slate-100 px-4 py-2 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400 sm:grid">
            <span>Payment</span><span>Date</span><span>Mode</span><span className="text-right">Amount</span>
          </div>
          {receipt.payments.length ? receipt.payments.map((payment, index) => (
            <div key={`${payment.label}-${payment.date}-${index}`} className="grid gap-1 border-t border-slate-100 px-4 py-3 first:border-t-0 sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:items-center sm:gap-3">
              <div className="font-semibold text-sm text-slate-700">{payment.label || "Payment"}</div>
              <div className="text-xs text-slate-500"><span className="mr-1 text-[9px] font-bold uppercase text-slate-400 sm:hidden">Date</span>{payment.date && payment.date !== "—" ? dateLabel(payment.date) : "—"}</div>
              <div className="text-xs text-slate-500"><span className="mr-1 text-[9px] font-bold uppercase text-slate-400 sm:hidden">Mode</span>{payment.mode || "—"}</div>
              <div className="text-sm font-bold text-slate-800 sm:text-right">{fmt(payment.amount)}</div>
            </div>
          )) : (
            <div className="px-4 py-3 text-sm text-slate-400">No payment recorded</div>
          )}
        </section>

        <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: "Total fee", value: fmt(receipt.totalFee), style: "border-slate-200 bg-white text-slate-800" },
            { label: "Paid amount", value: fmt(receipt.collected), style: "border-emerald-100 bg-emerald-50/70 text-emerald-700" },
            { label: "Balance amount", value: fmt(receipt.balance), style: receipt.balance > 0 ? "border-amber-100 bg-amber-50/70 text-amber-800" : "border-slate-200 bg-slate-50 text-slate-600" },
            { label: "Next payment", value: nextPaymentDate ? dateLabel(nextPaymentDate) : "Paid", style: "border-slate-200 bg-slate-50 text-slate-700" },
          ].map(item => (
            <div key={item.label} className={`rounded-xl border px-3 py-3 ${item.style}`}>
              <p className="text-[9px] font-bold uppercase tracking-[0.13em] opacity-65">{item.label}</p>
              <p className="mt-1.5 break-words text-sm font-bold">{item.value}</p>
            </div>
          ))}
        </section>

        {isUpiSelected && (
          <section className="flex items-center gap-4 rounded-xl border border-teal-100 bg-gradient-to-r from-teal-50 to-white p-4">
            <div className="relative h-[86px] w-[86px] shrink-0 rounded-lg border border-slate-200 bg-white p-1.5">
              <img src="/dummy-qr.svg" alt="Placeholder QR code" className="h-full w-full object-contain" />
              <span className="absolute inset-x-1 bottom-2 bg-white/95 text-center text-[8px] font-bold text-rose-600">DEMO</span>
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-teal-700">
                {receipt.showUpiQr && receipt.balance > 0 ? `Pay balance by UPI — ${fmt(receipt.balance)}` : "UPI payment option"}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-800">{receipt.qrAccountLabel}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">This is a demo QR code and cannot be used for payment.</p>
            </div>
          </section>
        )}

        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
          <span className="shrink-0 whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">(In words Rupees)</span>
          <span className="min-w-0 flex-1 border-b border-dashed border-slate-300 pb-1 text-sm font-semibold text-slate-800">
            {amountInWords(receipt.collected)}{receipt.collected > 0 ? " Rupees only" : ""}
          </span>
        </div>

        {receipt.notes && (
          <div className="rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-3">
            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-amber-700">Note</p>
            <p className="mt-1 break-words text-sm text-slate-700">{receipt.notes}</p>
          </div>
        )}

        <footer className="flex flex-col gap-5 border-t border-slate-200 pt-5 sm:flex-row sm:items-end sm:justify-between">
          <p className="text-[10px] font-medium text-slate-500">* Your tuition fee cannot refund any circumstances</p>
          <div className="w-40 border-t border-slate-400 pt-1.5 text-center text-xs font-medium text-slate-600">Authorised Sign.</div>
        </footer>
      </div>
    </div>
  );
}

export default function FeesReceiptPage() {
  const { currentBranch } = useBranch();
  const { settings } = useSettings();
  const [classFilter, setClassFilter] = useState("All");
  const [boardFilter, setBoardFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<Set<string>>(new Set());
  const [printBatchIds, setPrintBatchIds] = useState<string[] | null>(null);
  const [qrAccountId, setQrAccountId] = useState<(typeof QR_ACCOUNTS)[number]["id"]>("bank-1");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Cash");
  const [savingPaymentMethod, setSavingPaymentMethod] = useState(false);
  const [sharingReceipt, setSharingReceipt] = useState(false);
  const { data: allRecords, loading: feesLoading } = useFirestoreCollection<FeeDoc>("fees", currentBranch);
  // Only fees of students on the All Students list (Active / Discontinued / Alumni) —
  // never a removed student's. Same rule as every fee page (lib/feeStudents).
  const { data: students, loading: studentsLoading } = useFirestoreCollection<{
    id: string; name?: string; whatsapp?: string; phone?: string; fatherMobile?: string; motherMobile?: string;
  }>("students", currentBranch);
  const loading = feesLoading || studentsLoading;
  const studentOf = useMemo(() => feeStudentMap(allRecords, students), [allRecords, students]);

  const records = useMemo(() =>
    allRecords
      .filter(r => studentOf.has(r.id))
      .map(r => {
        const totalFee = Number(r.totalFee) || 0;
        const collected = Number(r.amountPaid) || 0;
        return {
          ...r,
          // The student's name as it is now; the class stays as billed (a receipt is a record of that bill).
          studentName: studentOf.get(r.id)?.name || r.studentName || r.name || "—",
          totalFee,
          collected,
          // Worked out from total and paid (as on Collect Fees), never a stored copy.
          balance: Math.max(0, totalFee - collected),
        };
      })
      .filter(r =>
        (classFilter === "All" || classNumber(r.class) === classFilter) &&
        (boardFilter === "All" || (r.board ?? "").trim().toLowerCase() === boardFilter.toLowerCase()) &&
        (statusFilter === "All" || (statusFilter === "Paid" ? r.balance <= 0 : r.balance > 0))
      ),
    [allRecords, studentOf, classFilter, boardFilter, statusFilter]
  );

  // The list is a narrow column, so it pages 10 at a time with a compact bar.
  const recordPage = usePaged(records, 10);

  const selected = useMemo(() =>
    records.find(r => r.id === selectedId) ?? null,
    [records, selectedId]
  );
  useEffect(() => {
    setPaymentMethod(paymentMethodOf(selected?.mode));
  }, [selected?.id, selected?.mode]);

  const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  const handlePaymentMethodChange = async (method: PaymentMethod) => {
    if (!selected || method === paymentMethod) return;
    const receiptId = selected.id;
    const previousMethod = paymentMethod;
    setPaymentMethod(method);
    setSavingPaymentMethod(true);
    try {
      await updateDocument("fees", receiptId, { mode: method });
      toast({ title: "Payment method updated", description: `Receipt payment method set to ${method}.` });
    } catch (error) {
      console.error("[receipt payment method]", error);
      if (selectedId === receiptId) setPaymentMethod(previousMethod);
      toast({ variant: "destructive", title: "Could not update payment method", description: "Please try again." });
    } finally {
      setSavingPaymentMethod(false);
    }
  };

  type Rec = (typeof records)[number];
  // Records keep a running total plus the latest payment's date and mode
  const paymentRowsOf = (r: Rec) => r.collected > 0
    ? [{
        label: r.balance <= 0 ? "Full Payment" : "Amount Paid",
        date: r.paymentDate ?? "—",
        mode: r.mode ?? "—",
        amount: r.collected,
      }]
    : [];
  /**
   * One record as receipt data — the same for the single and the bulk download.
   * `upiAccountId`: a fee-due receipt shows that account's UPI QR so the parent
   * can pay the balance (chosen in the bulk WhatsApp send). The recorded payment
   * method of past payments is not changed by it.
   */
  const receiptDataOf = (r: Rec, upiAccountId?: string): ReceiptData => ({
    appName: settings.appName,
    billNo: r.billNo,
    receiptDate: (r.paymentDate ? new Date(r.paymentDate) : new Date())
      .toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }),
    studentName: r.studentName,
    classBoard: `Class ${classNumber(r.class) || r.class || "—"} — ${r.board || "—"}`,
    subjects: r.subjects,
    feeFor: feeForText(r),
    payments: paymentRowsOf(r).map(payment => ({
      ...payment,
      mode: r.id === selectedId ? paymentMethod : payment.mode,
    })),
    paymentMethod: r.id === selectedId ? paymentMethod : paymentMethodOf(r.mode),
    totalFee: r.totalFee,
    collected: r.collected,
    balance: r.balance,
    notes: r.notes,
    nextPaymentDate: r.installments?.find(i => i.amount > 0 && i.date)?.date || r.dueDate,
    qrAccountLabel: QR_ACCOUNTS.find(account => account.id === (upiAccountId && r.balance > 0 ? upiAccountId : qrAccountId))?.label,
    ...(upiAccountId && r.balance > 0 ? { showUpiQr: true } : {}),
  });

  // Bulk: every filtered record — fee due (nothing or part paid) and fully paid alike.
  const selectedBulkRecords = useMemo(
    () => records.filter(r => selectedReceiptIds.has(r.id)),
    [records, selectedReceiptIds]
  );
  const printBatchRecords = useMemo(
    () => printBatchIds ? records.filter(r => printBatchIds.includes(r.id)) : [],
    [records, printBatchIds]
  );
  const toggleReceiptSelection = (id: string) => {
    setSelectedReceiptIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const printReceipts = (list: Rec[]) => {
    if (list.length) setPrintBatchIds(list.map(r => r.id));
  };
  useEffect(() => {
    if (!printBatchIds?.length) return;
    const printFrame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => window.print());
    });
    const clearPrintBatch = () => setPrintBatchIds(null);
    window.addEventListener("afterprint", clearPrintBatch);
    return () => {
      window.cancelAnimationFrame(printFrame);
      window.removeEventListener("afterprint", clearPrintBatch);
    };
  }, [printBatchIds]);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const handleBulk = async (format: "pdf" | "zip", sourceRecords: Rec[] = records, selectedOnly = false) => {
    if (!sourceRecords.length) return;
    const tag = [classFilter !== "All" && `class-${classFilter}`, boardFilter !== "All" && boardFilter].filter(Boolean).join("-") || "all";
    setBulkProgress({ done: 0, total: sourceRecords.length });
    try {
      await downloadFeeReceiptsBulk(sourceRecords.map(r => receiptDataOf(r)), format,
        `Fee-Receipts-${selectedOnly ? "selected-" : ""}${tag}-${new Date().toISOString().slice(0, 10)}`,
        (done, total) => setBulkProgress({ done, total }));
      toast({ title: "Receipts downloaded", description: `${sourceRecords.length} receipt${sourceRecords.length > 1 ? "s" : ""} — ${format === "pdf" ? "one PDF" : "ZIP of PDFs"}.` });
    } catch (err) {
      console.error("[bulk receipts]", err);
      toast({ variant: "destructive", title: "Could not create the receipts", description: "Please try again." });
    } finally {
      setBulkProgress(null);
    }
  };

  // A real PDF file (drawn from the same data as the receipt on screen), not the print dialog.
  const [downloading, setDownloading] = useState(false);
  const handleDownloadPdf = async () => {
    if (!selected) return;
    setDownloading(true);
    try {
      await downloadFeeReceiptPdf(receiptDataOf(selected));
    } catch (err) {
      console.error("[receipt pdf]", err);
      toast({ variant: "destructive", title: "Could not create PDF", description: "Please try again, or use Print." });
    } finally {
      setDownloading(false);
    }
  };

  // ── WhatsApp ───────────────────────────────────────────────────────────────
  // No WhatsApp API is connected, so a receipt goes out through the parent's chat:
  //  · phone / tablet: the share menu sends the PDF itself (pick WhatsApp);
  //  · computer: the PDF is downloaded and WhatsApp opens on the parent's number
  //    with the message typed — attach the PDF and press send.
  // Used by the single "Send WhatsApp" button and the bulk send list alike.
  const parentPhoneOf = (r: Rec) => {
    const studentId = r.studentId || studentOf.get(r.id)?.id;
    return studentWaNumber(students.find(student => student.id === studentId) ?? {});
  };
  const receiptMessage = (r: Rec, upi = false) => {
    const bill = r.billNo ? ` (Receipt No. ${r.billNo})` : "";
    const next = r.installments?.find(i => i.amount > 0 && i.date)?.date || r.dueDate;
    const nextDate = next ? new Date(next) : null;
    const dueBy = (nextDate && !Number.isNaN(nextDate.getTime())
      ? ` Kindly pay by ${nextDate.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.`
      : " Kindly pay at the earliest.")
      + (upi ? " You can pay by UPI — scan the QR code in the attached receipt." : "");
    if (r.balance <= 0)
      return `Dear Parent, payment of ${fmt(r.collected)} for ${r.studentName} has been received${bill}. The fee is fully paid — please find the paid receipt attached. Thank you. — ${settings.appName}`;
    if (r.collected <= 0)
      return `Dear Parent, the ${feeForText(r) || "fee"} of ${fmt(r.balance)} for ${r.studentName} is due${bill}.${dueBy} Please find the fee details attached. — ${settings.appName}`;
    return `Dear Parent, please find the fee receipt for ${r.studentName}${bill}. Paid: ${fmt(r.collected)}; balance due: ${fmt(r.balance)}.${dueBy} — ${settings.appName}`;
  };
  // The two bulk sends: every fee still due, and fully-paid receipts the parent
  // hasn't had yet (including those who were sent only the due receipt before).
  const dueRecords = useMemo(() => records.filter(r => r.balance > 0), [records]);
  const paidToSend = useMemo(() => records.filter(r => r.collected > 0 && r.balance <= 0 && r.receiptSentFor !== "paid"), [records]);
  /** Send one receipt. Must be called straight from a click (it may open a window). */
  const sendReceiptOnWhatsApp = async (r: Rec, upiAccountId?: string): Promise<"shared" | "opened" | "popup-blocked" | "cancelled" | "failed"> => {
    const whatsappWindow = typeof navigator.share === "function" ? null : window.open("about:blank", "_blank");
    const message = receiptMessage(r, !!upiAccountId && r.balance > 0);
    try {
      const data = receiptDataOf(r, upiAccountId);
      const fileName = feeReceiptFileName(data);
      const pdf = await createFeeReceiptPdf(data);
      const file = new File([pdf], fileName, { type: "application/pdf" });
      if (typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "Fee receipt", text: message });
          whatsappWindow?.close();
          return "shared";
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            whatsappWindow?.close();
            return "cancelled";
          }
          console.error("[share fee receipt]", error);
        }
      }

      downloadBlob(pdf, fileName);
      const whatsappUrl = `https://wa.me/${parentPhoneOf(r)}?text=${encodeURIComponent(message)}`;
      if (whatsappWindow) {
        whatsappWindow.location.href = whatsappUrl;
        return "opened";
      }
      return window.open(whatsappUrl, "_blank") ? "opened" : "popup-blocked";
    } catch (error) {
      whatsappWindow?.close();
      console.error("[send fee receipt]", error);
      return "failed";
    }
  };
  /**
   * Remember the send on the fee record, and which receipt it was (due / paid),
   * so a parent who was sent the due receipt still shows up for the paid one
   * once the fee is cleared.
   */
  const markReceiptSent = (r: Rec) =>
    updateDocument("fees", r.id, {
      receiptSentOn: new Date().toISOString().slice(0, 10),
      receiptSentFor: r.balance <= 0 ? "paid" : "due",
    }).catch(err => console.error("[receipt sent mark]", err));

  const handleSendWhatsApp = async () => {
    if (!selected) return;
    setSharingReceipt(true);
    try {
      const result = await sendReceiptOnWhatsApp(selected);
      if (result === "shared" || result === "opened") void markReceiptSent(selected);
      if (result === "shared") toast({ title: "Receipt shared", description: "Choose WhatsApp in the share menu to send it to the parent." });
      else if (result === "opened") toast({ title: "Receipt downloaded", description: "Attach the PDF in WhatsApp to send it to the parent." });
      else if (result === "popup-blocked") toast({ title: "Receipt downloaded", description: "Allow pop-ups to open WhatsApp, then attach the downloaded PDF." });
      else if (result === "failed") toast({ variant: "destructive", title: "Could not prepare receipt", description: "Please try again or download the PDF." });
    } finally {
      setSharingReceipt(false);
    }
  };

  // Bulk send: a list to work through, one parent per click (WhatsApp needs a
  // click per chat). Each one is ticked off as it is opened.
  const [waQueue, setWaQueue] = useState<string[] | null>(null);
  const [waDone, setWaDone]   = useState<Set<string>>(new Set());
  const [waBusy, setWaBusy]   = useState<string | null>(null);
  const waQueueRows = useMemo(
    () => (waQueue ?? []).map(id => records.find(r => r.id === id)).filter((r): r is Rec => !!r),
    [waQueue, records]);
  const waNext = waQueueRows.find(r => !waDone.has(r.id)) ?? null;
  // How parents pay the balance on the fee-due receipts of this send:
  // "upi" → those receipts show the chosen account's UPI QR. Paid receipts are untouched.
  const [waPay, setWaPay] = useState<"recorded" | "upi">("recorded");
  const [waQrAccount, setWaQrAccount] = useState<(typeof QR_ACCOUNTS)[number]["id"]>("bank-1");
  const waUpiAccount = waPay === "upi" ? waQrAccount : undefined;
  const waDueCount = waQueueRows.filter(r => r.balance > 0).length;
  const startWhatsAppQueue = (list: Rec[]) => {
    if (!list.length) return;
    setWaDone(new Set());
    setWaPay("recorded");
    setWaQrAccount(qrAccountId);
    setWaQueue(list.map(r => r.id));
  };
  const sendFromQueue = async (r: Rec) => {
    setWaBusy(r.id);
    try {
      const result = await sendReceiptOnWhatsApp(r, waUpiAccount);
      if (result === "failed") {
        toast({ variant: "destructive", title: "Could not prepare receipt", description: r.studentName });
        return;
      }
      if (result === "cancelled") return;
      if (result === "popup-blocked") {
        toast({ variant: "destructive", title: "Allow pop-ups", description: "Your browser blocked WhatsApp. Allow pop-ups for this site, then click Send again." });
        return;
      }
      setWaDone(prev => new Set(prev).add(r.id));
      void markReceiptSent(r);
    } finally {
      setWaBusy(null);
    }
  };
  const closeWhatsAppQueue = () => {
    const n = waDone.size;
    if (n > 0) {
      toast({ title: "Receipts sent to WhatsApp", description: `${n} parent chat${n > 1 ? "s" : ""} opened. Make sure each message was sent.` });
      setSelectedReceiptIds(prev => { const next = new Set(prev); waDone.forEach(id => next.delete(id)); return next; });
    }
    setWaQueue(null);
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Fees Receipt" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Fees Receipt</span>
        </div>

        <h2 className="text-2xl font-bold text-[#1E2A4A]">Fees Receipt</h2>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left — filter + list */}
          <div className="space-y-4">
            {/* Filters */}
            <Card className="border-none shadow-sm">
              <CardContent className="p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase text-muted-foreground">Class</p>
                  <Select value={classFilter} onValueChange={v => { setClassFilter(v); setSelectedId(null); setSelectedReceiptIds(new Set()); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CLASS_FILTER_OPTIONS.map(c => (
                        <SelectItem key={c} value={c}>
                          {c === "All" ? "All Classes" : `Class ${c}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase text-muted-foreground">Board</p>
                  <Select value={boardFilter} onValueChange={v => { setBoardFilter(v); setSelectedId(null); setSelectedReceiptIds(new Set()); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {BOARD_FILTER_OPTIONS.map(b => (
                        <SelectItem key={b} value={b}>
                          {b === "All" ? "All Boards" : b}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase text-muted-foreground">Status</p>
                  <Select value={statusFilter} onValueChange={v => { setStatusFilter(v as StatusFilter); setSelectedId(null); setSelectedReceiptIds(new Set()); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {STATUS_FILTERS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {/* Bulk download — every filtered record */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full gap-2" disabled={loading || !records.length || !!bulkProgress || !!printBatchIds || savingPaymentMethod}>
                      {bulkProgress
                        ? <><Loader2 className="h-4 w-4 animate-spin" /> Preparing {bulkProgress.done}/{bulkProgress.total}…</>
                        : <><Download className="h-4 w-4" /> Print / Download Receipts ({records.length})</>}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                      {records.length} receipt{records.length !== 1 ? "s" : ""} for the selected filters
                    </DropdownMenuLabel>
                    <DropdownMenuItem className="cursor-pointer" disabled={!selectedBulkRecords.length || !!printBatchIds}
                      onClick={() => printReceipts(selectedBulkRecords)}>
                      <Printer className="mr-2 h-4 w-4" /> Print selected ({selectedBulkRecords.length})
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" disabled={!records.length || !!printBatchIds}
                      onClick={() => printReceipts(records)}>
                      <Printer className="mr-2 h-4 w-4" /> Print all filtered ({records.length})
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" disabled={!selectedBulkRecords.length || !!bulkProgress}
                      onClick={() => handleBulk("pdf", selectedBulkRecords, true)}>
                      <Download className="mr-2 h-4 w-4" /> Download selected as PDF
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" disabled={!selectedBulkRecords.length || !!bulkProgress}
                      onClick={() => handleBulk("zip", selectedBulkRecords, true)}>
                      <Download className="mr-2 h-4 w-4" /> Download selected as ZIP
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" onClick={() => handleBulk("pdf")}>
                      One PDF — all receipts (to print)
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" onClick={() => handleBulk("zip")}>
                      ZIP — one PDF per student (to send)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* Bulk send to parents on WhatsApp */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button className="w-full gap-2 bg-green-600 hover:bg-green-700" disabled={loading || !records.length || !!waQueue}>
                      <MessageCircle className="h-4 w-4" /> Send to Parents on WhatsApp
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                      Each parent gets their child&apos;s receipt. Tick students in the list to send only to them.
                    </DropdownMenuLabel>
                    <DropdownMenuItem className="cursor-pointer" disabled={!selectedBulkRecords.length}
                      onClick={() => startWhatsAppQueue(selectedBulkRecords)}>
                      <MessageCircle className="mr-2 h-4 w-4" /> Send selected ({selectedBulkRecords.length})
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" onClick={() => startWhatsAppQueue(records)}>
                      <MessageCircle className="mr-2 h-4 w-4" /> Send all filtered ({records.length})
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" disabled={!dueRecords.length}
                      onClick={() => startWhatsAppQueue(dueRecords)}>
                      <MessageCircle className="mr-2 h-4 w-4 text-red-500" /> Send fee-due receipts ({dueRecords.length})
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" disabled={!paidToSend.length}
                      onClick={() => startWhatsAppQueue(paidToSend)}>
                      <MessageCircle className="mr-2 h-4 w-4 text-green-600" /> Send paid receipts not sent yet ({paidToSend.length})
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardContent>
            </Card>

            {/* Record list */}
            <Card className="border-none shadow-sm overflow-hidden">
              <CardHeader className="bg-slate-50 border-b py-2 px-4 space-y-0 flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-sm">{loading ? "Loading…" : `${records.length} Record${records.length !== 1 ? "s" : ""}`}</CardTitle>
                {/* Tick every record shown (for bulk print / download / WhatsApp) */}
                {!loading && records.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="checkbox" className="h-3.5 w-3.5 accent-[#0D7C8F]"
                      checked={selectedBulkRecords.length === records.length}
                      onChange={e => setSelectedReceiptIds(e.target.checked ? new Set(records.map(r => r.id)) : new Set())} />
                    Select all{selectedBulkRecords.length ? ` (${selectedBulkRecords.length})` : ""}
                  </label>
                )}
              </CardHeader>
              <div className="divide-y max-h-[420px] overflow-y-auto">
                {loading ? (
                  <div className="p-8 flex justify-center text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                ) : records.length > 0 ? recordPage.items.map(r => (
                  <div key={r.id} className={`flex items-start gap-2 px-4 py-3 hover:bg-slate-50 transition-colors ${selectedId === r.id ? "bg-[#0D7C8F]/5 border-l-2 border-[#0D7C8F]" : ""}`}>
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0 accent-[#0D7C8F]"
                      aria-label={`Select receipt for ${r.studentName}`}
                      checked={selectedReceiptIds.has(r.id)}
                      onChange={() => toggleReceiptSelection(r.id)}
                      title="Select for bulk print / download / WhatsApp"
                    />
                    <button type="button" onClick={() => setSelectedId(r.id)} className="min-w-0 flex-1 text-left">
                      <p className="text-sm font-semibold text-[#1E2A4A] truncate">{r.studentName}</p>
                      <p className="text-xs text-muted-foreground font-mono">{r.billNo ?? "—"}</p>
                      {feeForText(r) && <p className="text-xs font-semibold text-[#0D7C8F] truncate">{feeForText(r)}</p>}
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-muted-foreground">Class {classNumber(r.class) || r.class || "—"} · {r.board || "—"}</span>
                        <Badge
                          variant="outline"
                          className={`text-xs py-0 ${r.balance <= 0 ? "text-green-600 border-green-200" : "text-red-500 border-red-200"}`}
                        >
                          {r.balance <= 0 ? "Paid" : `Due ${fmt(r.balance)}`}
                        </Badge>
                        {r.receiptSentOn && (
                          <span
                            className={`flex items-center gap-0.5 text-[10px] font-semibold ${r.receiptSentFor === "due" ? "text-amber-600" : "text-green-700"}`}
                            title={`${r.receiptSentFor === "due" ? "Fee-due" : r.receiptSentFor === "paid" ? "Paid" : ""} receipt sent on WhatsApp on ${r.receiptSentOn}`.trim()}
                          >
                            <Check className="h-3 w-3" /> {r.receiptSentFor === "due" ? "Due sent" : r.receiptSentFor === "paid" ? "Paid sent" : "Sent"}
                          </span>
                        )}
                      </div>
                    </button>
                  </div>
                )) : (
                  <div className="p-8 text-center text-muted-foreground text-sm">
                    No records found.
                  </div>
                )}
              </div>
              {recordPage.totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 border-t bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
                  <span>
                    <span className="font-semibold text-[#1E2A4A]">{recordPage.start + 1}–{recordPage.end}</span> of {recordPage.total}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button variant="outline" size="sm" className="h-7 px-2 bg-white" aria-label="Previous page"
                      onClick={() => recordPage.setPage(recordPage.page - 1)} disabled={recordPage.page === 0}>
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <span className="whitespace-nowrap">Page <span className="font-semibold text-[#1E2A4A]">{recordPage.page + 1}</span> / {recordPage.totalPages}</span>
                    <Button variant="outline" size="sm" className="h-7 px-2 bg-white" aria-label="Next page"
                      onClick={() => recordPage.setPage(recordPage.page + 1)} disabled={recordPage.page >= recordPage.totalPages - 1}>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* Right — Receipt */}
          <div className="lg:col-span-2">
            {!selected ? (
              <Card className="border-none shadow-sm h-64 flex items-center justify-center">
                <div className="text-center text-muted-foreground">
                  <FileText className="h-12 w-12 mx-auto mb-3 opacity-20" />
                  <p className="text-sm">Select a record to view the receipt</p>
                </div>
              </Card>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap justify-end gap-2">
                  <Button variant="outline" className="gap-2" onClick={() => window.print()} disabled={savingPaymentMethod}>
                    <Printer className="h-4 w-4" /> Print
                  </Button>
                  <div className="flex items-center gap-1 rounded-md border bg-white px-2">
                    <span className="whitespace-nowrap text-xs text-muted-foreground">Payment method</span>
                    <Select
                      value={paymentMethod}
                      onValueChange={value => { void handlePaymentMethodChange(value as PaymentMethod); }}
                      disabled={savingPaymentMethod}
                    >
                      <SelectTrigger className="w-36 border-0 shadow-none focus:ring-0" aria-label="Payment method">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAYMENT_METHODS.map(method => (
                          <SelectItem key={method} value={method}>{method}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {paymentMethod === "UPI" && (
                    <Select value={qrAccountId} onValueChange={v => setQrAccountId(v as typeof qrAccountId)}>
                      <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {QR_ACCOUNTS.map(account => (
                          <SelectItem key={account.id} value={account.id}>{account.label} (demo)</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Button variant="outline" className="gap-2" onClick={handleSendWhatsApp} disabled={sharingReceipt || savingPaymentMethod}>
                    {sharingReceipt ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
                    {sharingReceipt ? "Preparing..." : "Send WhatsApp"}
                  </Button>
                  <Button variant="outline" className="gap-2" onClick={handleDownloadPdf} disabled={downloading || savingPaymentMethod}>
                    {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download PDF
                  </Button>
                </div>

                <Card className="border shadow-md" id="receipt-print">
                  <style>{printBatchIds ? "" : printOnlyCss("receipt-print", "8mm")}</style>
                  <CardContent className="p-0">
                    <ReceiptSlip receipt={receiptDataOf(selected)} />
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </div>

        {printBatchIds && (
          <div id="receipt-print-batch" className="hidden print:block">
            <style>{`${printOnlyCss("receipt-print-batch", "8mm")}
              @media print {
                #receipt-print-batch {
                  border: 0 !important;
                  box-shadow: none !important;
                }
                #receipt-print-batch .receipt-page {
                  border: 0 !important;
                  box-shadow: none !important;
                }
              }
            `}</style>
            {printBatchRecords.map((record, index) => (
              <Card
                key={record.id}
                className="receipt-page border shadow-md"
                style={{ pageBreakAfter: index < printBatchRecords.length - 1 ? "always" : "auto" }}
              >
                <CardContent className="p-0">
                  <ReceiptSlip receipt={receiptDataOf(record)} />
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Bulk WhatsApp: one parent per click */}
        <Dialog open={!!waQueue} onOpenChange={v => { if (!v && !waBusy) closeWhatsAppQueue(); }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Send Receipts on WhatsApp</DialogTitle>
              <DialogDescription>
                Each click gets that student&apos;s receipt PDF ready and opens the parent&apos;s WhatsApp chat with the message typed.
                On a computer, attach the downloaded PDF and press send. On a phone, pick WhatsApp in the share menu.
                {" "}<span className="font-semibold text-foreground">{waDone.size} of {waQueueRows.length} done.</span>
              </DialogDescription>
            </DialogHeader>
            {/* Payment option for the fee-due receipts in this send */}
            {waDueCount > 0 && (
              <div className="rounded-lg border bg-slate-50 p-3 space-y-2">
                <p className="text-xs font-semibold text-[#1E2A4A]">
                  How should parents pay the balance? <span className="font-normal text-muted-foreground">({waDueCount} fee-due receipt{waDueCount !== 1 ? "s" : ""} in this list)</span>
                </p>
                <RadioGroup value={waPay} onValueChange={v => setWaPay(v as typeof waPay)} className="gap-1.5">
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="recorded" id="wa-pay-recorded" />
                    <Label htmlFor="wa-pay-recorded" className="font-normal cursor-pointer text-sm">No QR — receipt as recorded</Label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <RadioGroupItem value="upi" id="wa-pay-upi" />
                    <Label htmlFor="wa-pay-upi" className="font-normal cursor-pointer text-sm">UPI — show the QR code on the receipt</Label>
                    {waPay === "upi" && (
                      <Select value={waQrAccount} onValueChange={v => setWaQrAccount(v as typeof waQrAccount)}>
                        <SelectTrigger className="h-8 w-44 bg-white"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {QR_ACCOUNTS.map(a => <SelectItem key={a.id} value={a.id}>{a.label} (demo)</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </RadioGroup>
                <p className="text-[11px] text-muted-foreground">
                  Applies to the receipts sent from now on. Fully-paid receipts are not changed. The QR is still a demo image until the real bank QR codes are added.
                </p>
              </div>
            )}
            {waNext && (
              <div className="rounded-lg border border-green-200 bg-green-50 p-3">
                <p className="text-xs font-semibold text-green-800 mb-1">
                  Next: {waNext.studentName}{parentPhoneOf(waNext) ? ` (+${parentPhoneOf(waNext)})` : " — no phone on file, pick the contact in WhatsApp"}
                </p>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">{receiptMessage(waNext, !!waUpiAccount && waNext.balance > 0)}</p>
              </div>
            )}
            <div className="max-h-56 overflow-y-auto divide-y rounded-md border text-sm">
              {waQueueRows.map(r => (
                <div key={r.id} className="flex items-center gap-2 px-3 py-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{r.studentName}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.billNo || "—"} · Paid {fmt(r.collected)}{r.balance > 0 ? ` · Due ${fmt(r.balance)}` : ""}{parentPhoneOf(r) ? "" : " · no phone"}
                    </p>
                  </div>
                  {waDone.has(r.id)
                    ? <span className="flex items-center gap-1 text-xs text-green-700"><Check className="h-3 w-3" /> Sent</span>
                    : <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={!!waBusy} onClick={() => sendFromQueue(r)}>
                        {waBusy === r.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <ExternalLink className="mr-1 h-3 w-3" />} Send
                      </Button>}
                </div>
              ))}
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={closeWhatsAppQueue} disabled={!!waBusy}>{waNext ? "Stop" : "Done"}</Button>
              {waNext && (
                <Button className="bg-green-600 hover:bg-green-700 gap-2" disabled={!!waBusy} onClick={() => sendFromQueue(waNext)}>
                  {waBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
                  Send next ({waNext.studentName})
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
