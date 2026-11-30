"use client";

/**
 * Finance Report — fees and expenses from the real records:
 *  - Fees from the `fees` records (what Collect Fees writes), counted by the
 *    shared rule in lib/feeScope (same as Fees Analytics): collections from
 *    Active students; pending also includes Discontinued and Alumni students;
 *    deleted students and unlinked entries are left out.
 *  - Expenses from `expenses`.
 * One Year / Month filter drives the cards, the class table and the expense list.
 * A fee record keeps a running total and its latest payment date, so collections
 * are counted in the month of the latest payment (as in Fees Analytics).
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, IndianRupee, TrendingUp, TrendingDown, Download, AlertCircle } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { BackToReports } from "@/components/reports/back-to-reports";
import { classNumberOf } from "@/config/academics";
import { reportYears } from "@/lib/reportYears";
import { feeDateKey, scopeFees, type ScopeFee, type ScopeStudent } from "@/lib/feeScope";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const ALL = "All";

function fmt(n: number) { return `₹${Math.round(n || 0).toLocaleString("en-IN")}`; }

interface Expense { id: string; date: string; category: string; description: string; amount: number; paidTo?: string; branchId: string }

export default function FinanceReportPage() {
  const { currentBranch } = useBranch();
  const { data: fees, loading: feeLoading } = useFirestoreCollection<ScopeFee>("fees", currentBranch);
  const { data: students, loading: stuLoading } = useFirestoreCollection<ScopeStudent>("students", currentBranch);
  const { data: expenses, loading: expLoading } = useFirestoreCollection<Expense>("expenses", currentBranch);
  const loading = feeLoading || stuLoading || expLoading;

  // ── Period: Year + Month (defaults to this year, all months) ───────────
  const now = new Date();
  const [yearF, setYearF] = useState(String(now.getFullYear()));
  const [monthF, setMonthF] = useState(ALL);
  const [catF, setCatF] = useState(ALL);

  const { active, due } = useMemo(() => scopeFees(fees, students), [fees, students]);

  const yearOptions = useMemo(() => {
    const ys = new Set<string>();
    expenses.forEach(e => { if (/^\d{4}/.test(e.date ?? "")) ys.add(e.date.slice(0, 4)); });
    active.forEach(r => [r.createdAt, r.dueDate, r.paymentDate].forEach(d => { const k = feeDateKey(d); if (k) ys.add(k.slice(0, 4)); }));
    return reportYears(ys);
  }, [expenses, active]);

  const inPeriod = (key: string) =>
    !!key && (yearF === ALL || key.slice(0, 4) === yearF) &&
    (monthF === ALL || key.slice(5, 7) === String(MONTHS.indexOf(monthF) + 1).padStart(2, "0"));
  const periodLabel = `${monthF === ALL ? "" : monthF + " "}${yearF === ALL ? "All years" : yearF}`;

  // ── Cards ──────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const collected = active.filter(r => inPeriod(feeDateKey(r.paymentDate))).reduce((s, r) => s + (Number(r.amountPaid) || 0), 0);
    const spent = expenses.filter(e => inPeriod(e.date)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // Pending is what is still owed today (not tied to the period).
    const pending = due.reduce((s, r) => s + Math.max(0, Number(r.balance) || 0), 0);
    const pendingOthers = due.filter(r => r.studentStatus !== "Active").reduce((s, r) => s + Math.max(0, Number(r.balance) || 0), 0);
    return { collected, spent, pending, pendingOthers, net: collected - spent };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, due, expenses, yearF, monthF]);

  // ── Class-wise fees (Active students, in the chosen period) ──────────────
  // A record counts when it was created, is due, or was last paid in the period
  // (All Years + All Months = every record).
  const periodActive = useMemo(() =>
    yearF === ALL && monthF === ALL ? active
      : active.filter(r => [feeDateKey(r.createdAt), feeDateKey(r.dueDate), feeDateKey(r.paymentDate)].some(inPeriod)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, yearF, monthF]);
  const classSummary = useMemo(() => {
    const map = new Map<string, { students: Set<string>; due: number; collected: number; pending: number }>();
    periodActive.forEach(r => {
      const cls = classNumberOf(r.studentClass) || r.studentClass || "—";
      const c = map.get(cls) ?? { students: new Set(), due: 0, collected: 0, pending: 0 };
      c.students.add(r.sid);
      c.due += Number(r.totalFee) || 0;
      c.collected += Number(r.amountPaid) || 0;
      c.pending += Math.max(0, Number(r.balance) || 0);
      map.set(cls, c);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [periodActive]);
  const classTotals = classSummary.reduce((t, [, d]) => ({ due: t.due + d.due, collected: t.collected + d.collected, pending: t.pending + d.pending, students: t.students + d.students.size }),
    { due: 0, collected: 0, pending: 0, students: 0 });

  // ── Expenses in the period ─────────────────────────────────────────────
  const categories = useMemo(() => [ALL, ...Array.from(new Set(expenses.map(e => e.category).filter(Boolean))).sort()], [expenses]);
  const filteredExp = useMemo(() =>
    expenses.filter(e => inPeriod(e.date) && (catF === ALL || e.category === catF))
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expenses, yearF, monthF, catF]);
  const pageRows = usePaged(filteredExp);
  const expTotal = filteredExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);

  const handleExport = () => {
    const esc = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const rows = [
      ["#", "Date", "Category", "Description", "Paid To", "Amount"],
      ...filteredExp.map((e, i) => [i + 1, e.date, e.category, e.description, e.paidTo ?? "", e.amount]),
    ];
    const blob = new Blob([rows.map(r => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `finance-expenses-${periodLabel.replace(/\s+/g, "-")}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Report Exported", description: `${filteredExp.length} records exported.` });
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Finance Report" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <BackToReports />
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/reports" className="hover:text-[#0D7C8F]">Reports</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Finance</span>
        </div>

        {/* Period */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Year</Label>
              <Select value={yearF} onValueChange={setYearF}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All Years</SelectItem>
                  {yearOptions.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Month</Label>
              <Select value={monthF} onValueChange={setMonthF}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All Months</SelectItem>
                  {MONTHS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <p className="text-sm text-muted-foreground pb-2">Showing <span className="font-semibold text-[#1E2A4A]">{periodLabel}</span></p>
          </CardContent>
        </Card>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: "Fees Collected", sub: periodLabel, value: fmt(stats.collected), color: "text-green-600", bg: "bg-green-100", icon: TrendingUp },
            { label: "Fees Pending", sub: stats.pendingOthers ? `as of today · incl. ${fmt(stats.pendingOthers)} discontinued / alumni` : "as of today", value: fmt(stats.pending), color: "text-amber-600", bg: "bg-amber-100", icon: AlertCircle },
            { label: "Expenses", sub: periodLabel, value: fmt(stats.spent), color: "text-red-600", bg: "bg-red-100", icon: TrendingDown },
            { label: "Net Balance", sub: "collected − expenses", value: fmt(stats.net), color: stats.net < 0 ? "text-red-600" : "text-[#1E2A4A]", bg: "bg-blue-100", icon: IndianRupee },
          ].map(c => {
            const Icon = c.icon;
            return (
              <Card key={c.label} className="border-none shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`h-10 w-10 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-5 w-5 ${c.color}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    {loading ? <Skeleton className="h-6 w-24 mt-0.5" /> : <p className={`text-lg font-bold ${c.color}`}>{c.value}</p>}
                    <p className="text-[10px] text-muted-foreground">{c.sub}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Class-wise fee collection */}
        <Card className="border-none shadow-sm">
          <CardHeader className="border-b py-3 px-6">
            <CardTitle className="text-sm font-bold text-[#1E2A4A]">Class-wise Fee Collection — {periodLabel}</CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Active students&apos; fee records {yearF === ALL && monthF === ALL ? "(all time)" : "created, due or paid in this period"}. Discontinued / alumni balances are in the Fees Pending card.
            </p>
          </CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead className="text-right">Students</TableHead>
                  <TableHead className="text-right">Total Fees</TableHead>
                  <TableHead className="text-right">Collected</TableHead>
                  <TableHead className="text-right">Pending</TableHead>
                  <TableHead className="text-center">Collection %</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {feeLoading || stuLoading ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i}>{[...Array(6)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
                  ))
                ) : classSummary.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="h-16 text-center text-muted-foreground">{active.length ? `No fee records in ${periodLabel}.` : "No fee records yet."}</TableCell></TableRow>
                ) : (
                  <>
                    {classSummary.map(([cls, d]) => {
                      const pct = d.due > 0 ? Math.round((d.collected / d.due) * 100) : 0;
                      return (
                        <TableRow key={cls} className="hover:bg-slate-50/50">
                          <TableCell className="font-semibold text-sm text-[#1E2A4A]">{cls === "—" ? "No class" : `Class ${cls}`}</TableCell>
                          <TableCell className="text-right text-sm">{d.students.size}</TableCell>
                          <TableCell className="text-right text-sm">{fmt(d.due)}</TableCell>
                          <TableCell className="text-right font-semibold text-green-600">{fmt(d.collected)}</TableCell>
                          <TableCell className="text-right text-amber-600 font-medium">{fmt(d.pending)}</TableCell>
                          <TableCell className="text-center">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 bg-slate-100 rounded-full">
                                <div className={`h-full rounded-full ${pct >= 90 ? "bg-green-400" : pct >= 70 ? "bg-amber-400" : "bg-red-400"}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                              </div>
                              <span className="text-xs w-9 text-right">{pct}%</span>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    <TableRow className="bg-slate-50 font-semibold">
                      <TableCell className="text-sm text-[#1E2A4A]">Total</TableCell>
                      <TableCell className="text-right text-sm">{classTotals.students}</TableCell>
                      <TableCell className="text-right text-sm">{fmt(classTotals.due)}</TableCell>
                      <TableCell className="text-right text-green-600">{fmt(classTotals.collected)}</TableCell>
                      <TableCell className="text-right text-amber-600">{fmt(classTotals.pending)}</TableCell>
                      <TableCell className="text-center text-xs">{classTotals.due > 0 ? Math.round((classTotals.collected / classTotals.due) * 100) : 0}%</TableCell>
                    </TableRow>
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        </Card>

        {/* Expenditure records */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="border-b py-3 px-6 flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm font-bold text-[#1E2A4A]">
              Expenses — {periodLabel} <span className="font-normal text-muted-foreground">({filteredExp.length} · {fmt(expTotal)})</span>
            </CardTitle>
            <div className="flex gap-2">
              <Select value={catF} onValueChange={setCatF}>
                <SelectTrigger className="w-40 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{categories.map(c => <SelectItem key={c} value={c}>{c === ALL ? "All Categories" : c}</SelectItem>)}</SelectContent>
              </Select>
              <Button size="sm" className="h-8 bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-1.5" onClick={handleExport} disabled={expLoading || filteredExp.length === 0}>
                <Download className="h-3.5 w-3.5" /> Export
              </Button>
            </div>
          </CardHeader>
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Paid To</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expLoading ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i}>{[...Array(6)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
                ))
              ) : filteredExp.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">No expenses in {periodLabel}.</TableCell></TableRow>
              ) : pageRows.items.map((e, i) => (
                <TableRow key={e.id} className="hover:bg-slate-50/50">
                  <TableCell className="text-xs text-muted-foreground">{pageRows.start + i + 1}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{e.date}</TableCell>
                  <TableCell><Badge className="bg-slate-100 text-slate-700 text-[10px] hover:bg-slate-100">{e.category}</Badge></TableCell>
                  <TableCell className="text-sm text-[#1E2A4A]">{e.description}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{e.paidTo || "—"}</TableCell>
                  <TableCell className="text-right font-semibold text-red-600">{fmt(e.amount ?? 0)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePager pager={pageRows} label="expenses" />
        </Card>
      </main>
    </div>
  );
}
