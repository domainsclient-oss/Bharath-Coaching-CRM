"use client";

/**
 * The Fees, Attendance and Marks tabs of a student's profile, from the real
 * records (live — they update as fees are collected, attendance and marks saved):
 *
 *   Fees       → `fees`              (studentId) — the same records as Collect Fees
 *   Attendance → `studentAttendance` (studentId) — saved on Attendance → Students
 *   Marks      → `marks`             (studentId) — saved on Mark Entry
 *
 * Same look as the rest of the profile: summary cards, then only the latest
 * few entries — the full record is one click away ("View full …" opens the page
 * that holds it, filtered to this student).
 */

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { ArrowRight, ClipboardCheck, FileText, IndianRupee } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { anyDateKey } from "@/components/reports/period-filter";
import { feeBalance } from "@/lib/feeStudents";
import { feeForText } from "@/lib/studentFees";
import { normalizeAttStatus } from "@/lib/attendanceStatus";
import { DEFAULT_PASS_PCT } from "@/lib/performanceReport";
import { cn } from "@/lib/utils";

/** How many of the latest entries a tab shows. */
const LATEST = 5;

/** "View full …" — opens the full record for this student. */
function ViewFull({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button asChild size="sm" className="h-8 gap-1.5 bg-[#0D7C8F] hover:bg-[#1E2A4A]">
      <Link href={href}>{children} <ArrowRight className="h-3.5 w-3.5" /></Link>
    </Button>
  );
}
const latestTitle = (n: number, noun: string) => n > LATEST ? `Latest ${LATEST} of ${n} ${noun}` : `${n} ${noun}`;

const inr = (n: number) => `₹${(n ?? 0).toLocaleString("en-IN")}`;
const niceDate = (key: string) => {
  if (!key) return "—";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

/** A summary card in the profile's style (coloured left border). */
function Tile({ label, value, tone, text }: { label: string; value: ReactNode; tone: string; text: string }) {
  return (
    <Card className={cn("border-none shadow-sm border-l-4", tone)}>
      <CardContent className="pt-6">
        <p className="text-xs font-bold text-muted-foreground uppercase">{label}</p>
        <h3 className={cn("text-2xl font-bold mt-1", text)}>{value}</h3>
      </CardContent>
    </Card>
  );
}

function Empty({ icon: Icon, children }: { icon: typeof IndianRupee; children: ReactNode }) {
  return (
    <Card className="border-none shadow-sm">
      <CardContent className="p-8 text-center text-muted-foreground text-sm">
        <Icon className="h-10 w-10 mx-auto mb-3 opacity-20" />
        {children}
      </CardContent>
    </Card>
  );
}

function Loading() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">{[0, 1, 2].map(i => <Skeleton key={i} className="h-24" />)}</div>
      <Skeleton className="h-48" />
    </div>
  );
}

// ─── Fees ────────────────────────────────────────────────────────────────────

interface FeeDoc {
  id: string; billNo?: string; feeFor?: string; description?: string;
  totalFee?: number; amountPaid?: number; dueDate?: unknown; paymentDate?: unknown; mode?: string | null;
}

export function StudentFeesTab({ studentId, branchId, legacy }: {
  studentId: string;
  branchId: string;
  /** Totals saved on a discontinued student's record — shown when they have no fee records. */
  legacy?: { total?: number; collected?: number; balance?: number } | null;
}) {
  const { data, loading } = useFirestoreCollection<FeeDoc>("fees", branchId,
    { conditions: [{ field: "studentId", operator: "==", value: studentId }] });
  const records = useMemo(() => data.map(r => {
    const total = Number(r.totalFee) || 0, paid = Number(r.amountPaid) || 0, balance = feeBalance(r);
    return { ...r, total, paid, balance, due: anyDateKey(r.dueDate), lastPaid: anyDateKey(r.paymentDate),
      status: total <= 0 ? "—" : paid <= 0 ? "Unpaid" : balance <= 0 ? "Paid" : "Partially Paid" };
  }), [data]);

  if (loading) return <Loading />;

  if (records.length === 0) {
    if (legacy && legacy.total != null) {
      return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Tile label="Total Fees" value={inr(legacy.total ?? 0)} tone="border-[#1E2A4A]" text="text-[#1E2A4A]" />
          <Tile label="Collected" value={inr(legacy.collected ?? 0)} tone="border-green-600" text="text-green-600" />
          <Tile label="Balance Due" value={inr(legacy.balance ?? 0)} tone="border-red-500" text="text-red-500" />
        </div>
      );
    }
    return <Empty icon={IndianRupee}><p>No fee records for this student yet.</p></Empty>;
  }

  const total = records.reduce((s, r) => s + r.total, 0);
  const paid = records.reduce((s, r) => s + r.paid, 0);
  const balance = records.reduce((s, r) => s + r.balance, 0);
  const today = anyDateKey(new Date());
  const statusTone: Record<string, string> = {
    Paid: "bg-green-100 text-green-700", "Partially Paid": "bg-amber-100 text-amber-700", Unpaid: "bg-red-100 text-red-700",
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Tile label="Total Fees" value={inr(total)} tone="border-[#1E2A4A]" text="text-[#1E2A4A]" />
        <Tile label="Collected" value={inr(paid)} tone="border-green-600" text="text-green-600" />
        <Tile label="Balance Due" value={inr(balance)} tone="border-red-500" text="text-red-500" />
      </div>
      <Card className="border-none shadow-sm overflow-hidden">
        <CardHeader className="bg-slate-50 border-b py-3 px-6 flex flex-row items-center justify-between">
          <CardTitle className="text-base">{latestTitle(records.length, records.length === 1 ? "fee record" : "fee records")}</CardTitle>
          <ViewFull href={`/admin/fees/collect?studentId=${encodeURIComponent(studentId)}`}>View full fees</ViewFull>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>Bill No</TableHead><TableHead>Fee For</TableHead>
                <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Balance</TableHead><TableHead>Due Date</TableHead>
                <TableHead>Last Paid</TableHead><TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.slice(0, LATEST).map(r => {
                const overdue = r.balance > 0 && !!r.due && r.due < today;
                return (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs">{r.billNo || "—"}</TableCell>
                    <TableCell className="text-sm">{feeForText(r) || "—"}</TableCell>
                    <TableCell className="text-right">{inr(r.total)}</TableCell>
                    <TableCell className="text-right text-green-600">{inr(r.paid)}</TableCell>
                    <TableCell className={cn("text-right font-bold", r.balance > 0 ? "text-red-600" : "text-green-600")}>{inr(r.balance)}</TableCell>
                    <TableCell className={cn("text-xs", overdue ? "text-red-600 font-semibold" : "text-muted-foreground")}>
                      {r.balance > 0 ? niceDate(r.due) : "—"}{overdue && <Badge className="ml-1 bg-red-100 text-red-700 text-[10px] hover:bg-red-100">Overdue</Badge>}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.lastPaid ? `${niceDate(r.lastPaid)}${r.mode ? ` · ${r.mode}` : ""}` : "—"}</TableCell>
                    <TableCell><Badge className={cn("text-[10px]", statusTone[r.status] ?? "bg-slate-100 text-slate-600")}>{r.status}</Badge></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}

// ─── Attendance ──────────────────────────────────────────────────────────────

interface AttDoc { id: string; date: string; status: string; notes?: string; subjects?: Record<string, { subject: string; status: string }> }

export function StudentAttendanceTab({ studentId, branchId, action }: { studentId: string; branchId: string; action?: ReactNode }) {
  const { data, loading } = useFirestoreCollection<AttDoc>("studentAttendance", branchId,
    { conditions: [{ field: "studentId", operator: "==", value: studentId }], orderByField: "date", orderByDir: "desc" });
  const records = useMemo(() => data
    .map(r => ({ ...r, date: anyDateKey(r.date), status: normalizeAttStatus(r.status) }))
    .filter(r => r.date)
    .sort((a, b) => b.date.localeCompare(a.date)), [data]);

  if (loading) return <Loading />;

  const count = (s: string) => records.filter(r => r.status === s).length;
  const present = count("Present"), absent = count("Absent"), half = count("Half-Day"), leave = count("Leave");
  const pct = records.length ? Math.round(((present + half * 0.5) / records.length) * 100) : null;
  const tone: Record<string, string> = {
    Present: "bg-green-100 text-green-700", Absent: "bg-red-100 text-red-700", "Half-Day": "bg-blue-100 text-blue-700", Leave: "bg-amber-100 text-amber-700",
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile label="Attendance" value={pct === null ? "—" : `${pct}%`} tone="border-[#0D7C8F]"
          text={pct === null ? "text-[#1E2A4A]" : pct >= 75 ? "text-green-600" : "text-red-500"} />
        <Tile label="Present" value={present} tone="border-green-600" text="text-green-600" />
        <Tile label="Absent" value={absent} tone="border-red-500" text="text-red-500" />
        <Tile label="Half-Day / Leave" value={`${half} / ${leave}`} tone="border-amber-500" text="text-amber-600" />
      </div>
      <Card className="border-none shadow-sm overflow-hidden">
        <CardHeader className="bg-slate-50 border-b py-3 px-6 flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{latestTitle(records.length, records.length === 1 ? "day marked" : "days marked")}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {action}
            <ViewFull href={`/admin/attendance/reports?studentId=${encodeURIComponent(studentId)}`}>View full attendance</ViewFull>
          </div>
        </CardHeader>
        {records.length === 0 ? (
          <CardContent className="p-8 text-center text-muted-foreground text-sm">
            <ClipboardCheck className="h-10 w-10 mx-auto mb-3 opacity-20" />
            <p>No attendance marked for this student yet.</p>
          </CardContent>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead>Subjects</TableHead><TableHead>Note</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {records.slice(0, LATEST).map(r => (
                    <TableRow key={r.id}>
                      <TableCell className="text-sm whitespace-nowrap">
                        {niceDate(r.date)}
                        <span className="block text-[10px] text-muted-foreground">
                          {new Date(`${r.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long" })}
                        </span>
                      </TableCell>
                      <TableCell><Badge className={cn("text-[10px]", tone[r.status] ?? "bg-slate-100 text-slate-600")}>{r.status || "—"}</Badge></TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {r.subjects && Object.keys(r.subjects).length
                          ? Object.values(r.subjects).map(sm => `${sm.subject}: ${normalizeAttStatus(sm.status)}`).join(" · ")
                          : "Whole day"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.notes || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

// ─── Marks ───────────────────────────────────────────────────────────────────

interface MarkDoc {
  id: string; subject?: string; testName?: string; date?: unknown;
  marksObtained?: number; maxMarks?: number; passMarks?: number; status?: string;
}

export function StudentMarksTab({ studentId, branchId }: { studentId: string; branchId: string }) {
  const { data, loading } = useFirestoreCollection<MarkDoc>("marks", branchId,
    { conditions: [{ field: "studentId", operator: "==", value: studentId }], orderByField: "date", orderByDir: "desc" });
  const records = useMemo(() => data.map(m => {
    const max = Number(m.maxMarks) || 0, got = Number(m.marksObtained) || 0;
    const absent = m.status === "Absent";
    const pct = !absent && max > 0 ? Math.round((got / max) * 100) : null;
    const pass = absent ? null
      : typeof m.passMarks === "number" && m.passMarks >= 0 ? got >= m.passMarks
      : pct !== null ? pct >= DEFAULT_PASS_PCT : null;
    return { ...m, key: anyDateKey(m.date), got, max, absent, pct, result: absent ? "Absent" : pass === null ? "—" : pass ? "Pass" : "Fail" };
  }).sort((a, b) => b.key.localeCompare(a.key)), [data]);

  if (loading) return <Loading />;
  if (records.length === 0) return <Empty icon={FileText}><p>No marks entered for this student yet.</p></Empty>;

  const scored = records.filter(r => r.pct !== null);
  const totalGot = scored.reduce((s, r) => s + r.got, 0), totalMax = scored.reduce((s, r) => s + r.max, 0);
  const avg = totalMax ? Math.round((totalGot / totalMax) * 100) : null;
  const passed = records.filter(r => r.result === "Pass").length, failed = records.filter(r => r.result === "Fail").length;
  const tone: Record<string, string> = { Pass: "bg-green-100 text-green-700", Fail: "bg-red-100 text-red-700", Absent: "bg-slate-100 text-slate-600" };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile label="Tests" value={records.length} tone="border-[#1E2A4A]" text="text-[#1E2A4A]" />
        <Tile label="Average" value={avg === null ? "—" : `${avg}%`} tone="border-[#0D7C8F]"
          text={avg === null ? "text-[#1E2A4A]" : avg >= DEFAULT_PASS_PCT ? "text-green-600" : "text-red-500"} />
        <Tile label="Passed" value={passed} tone="border-green-600" text="text-green-600" />
        <Tile label="Failed" value={failed} tone="border-red-500" text="text-red-500" />
      </div>
      <Card className="border-none shadow-sm overflow-hidden">
        <CardHeader className="bg-slate-50 border-b py-3 px-6 flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{latestTitle(records.length, records.length === 1 ? "test" : "tests")}</CardTitle>
          <ViewFull href={`/admin/examination/student-marks?studentId=${encodeURIComponent(studentId)}`}>View full marks</ViewFull>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>Date</TableHead><TableHead>Exam</TableHead><TableHead>Subject</TableHead>
                <TableHead className="text-right">Marks</TableHead><TableHead className="text-right">%</TableHead><TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.slice(0, LATEST).map(r => (
                <TableRow key={r.id}>
                  <TableCell className="text-sm whitespace-nowrap">{niceDate(r.key)}</TableCell>
                  <TableCell className="text-sm">{r.testName || "—"}</TableCell>
                  <TableCell><Badge variant="secondary" className="text-[10px]">{r.subject || "—"}</Badge></TableCell>
                  <TableCell className="text-right font-semibold text-[#1E2A4A]">{r.absent ? "—" : `${r.got} / ${r.max}`}</TableCell>
                  <TableCell className="text-right">{r.pct === null ? "—" : `${r.pct}%`}</TableCell>
                  <TableCell><Badge className={cn("text-[10px]", tone[r.result] ?? "bg-slate-100 text-slate-600")}>{r.result}</Badge></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
