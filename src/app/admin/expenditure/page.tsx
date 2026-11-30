"use client";

/**
 * Expenditure — one page for the summary and every expense. Merges the former
 * Overview (this page: KPI cards, Top Categories, recent expenses) and Search
 * Expenses (/admin/expenditure/search, now redirecting here: filters, full
 * list with Bill No / Payment Mode, total, Export CSV, Delete). The list is
 * newest first, so the recent expenses are at the top. Clicking a category bar
 * filters the list to it.
 */

import { useState, useMemo } from "react";
import Link from "next/link";
import {
  ChevronRight, TrendingDown, Plus, Search, IndianRupee, BarChart3, Download, Trash2, X,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import {
  EXPENSE_CATEGORIES, CATEGORY_COLORS, CATEGORY_ICONS, ExpenseCategory, ExpensePaymentMode,
} from "@/data/expenditureData";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface Expense {
  id: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  paymentMode: ExpensePaymentMode;
  paidTo: string;
  billNo?: string;
  notes?: string;
  branchId: string;
}

const PAYMENT_MODES: ExpensePaymentMode[] = ["Cash", "UPI", "Cheque", "NEFT", "Card"];

const ALL = "all";
const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, "0"),
  long: new Date(2000, i, 1).toLocaleString("en-IN", { month: "long" }),
}));

export default function ExpenditurePage() {
  const { currentBranch } = useBranch();
  const { data: expenses, loading } = useFirestoreCollection<Expense>("expenses", currentBranch);

  const fmt = (n: number) => `₹${(n ?? 0).toLocaleString("en-IN")}`;

  // ── Period: Year + Month (default this month; local date, not UTC) ─────
  const nowD = new Date();
  const thisYear = String(nowD.getFullYear());
  const thisMonthNo = String(nowD.getMonth() + 1).padStart(2, "0");
  const [year, setYear] = useState(thisYear);       // "2026" or ALL
  const [month, setMonth] = useState(thisMonthNo);  // "01".."12" or ALL
  const periodKey = year === ALL ? "" : month === ALL ? year : `${year}-${month}`;
  const monthName = MONTHS.find(m => m.value === month)?.long ?? "";
  const periodLabel = year === ALL ? "All Time" : month === ALL ? `Year ${year}` : `${monthName} ${year}`;
  const yearOptions = useMemo(() => {
    const set = new Set([thisYear]);
    expenses.forEach(e => { const y = e.date?.slice(0, 4); if (y && /^\d{4}$/.test(y)) set.add(y); });
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [expenses, thisYear]);

  // ── Summary for the chosen period ──────────────────────────────────────
  const periodExpenses = useMemo(
    () => expenses.filter(e => !periodKey || e.date?.startsWith(periodKey)),
    [expenses, periodKey],
  );
  const periodTotal = periodExpenses.reduce((s, e) => s + (e.amount ?? 0), 0);
  // The year's total (or all time when "All Years").
  const yearExpenses = useMemo(
    () => expenses.filter(e => year === ALL || e.date?.startsWith(year)),
    [expenses, year],
  );
  const yearTotal = yearExpenses.reduce((s, e) => s + (e.amount ?? 0), 0);
  const avgPerMonth = useMemo(() => {
    const months = new Set(yearExpenses.map(e => e.date?.slice(0, 7)).filter(Boolean)).size;
    return months ? Math.round(yearTotal / months) : 0;
  }, [yearExpenses, yearTotal]);
  const categoryTotals = useMemo(() => {
    const map: Record<string, number> = {};
    periodExpenses.forEach(e => { if (e.category) map[e.category] = (map[e.category] ?? 0) + (e.amount ?? 0); });
    return Object.entries(map).sort(([, a], [, b]) => b - a).slice(0, 6) as [ExpenseCategory, number][];
  }, [periodExpenses]);
  const maxCatAmount = Math.max(...categoryTotals.map(([, v]) => v), 1);

  // ── Filters + list (from Search Expenses) ──────────────────────────────
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [paymentMode, setPaymentMode] = useState("All");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ id: string; desc: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return periodExpenses.filter(e =>
      (category === "All" || e.category === category) &&
      (paymentMode === "All" || e.paymentMode === paymentMode) &&
      (!dateFrom || e.date >= dateFrom) &&
      (!dateTo || e.date <= dateTo) &&
      (!q || (e.description ?? "").toLowerCase().includes(q) || (e.paidTo ?? "").toLowerCase().includes(q) || (e.billNo ?? "").toLowerCase().includes(q))
    ).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  }, [periodExpenses, category, paymentMode, dateFrom, dateTo, search]);
  const page = usePaged(filtered);
  const total = filtered.reduce((s, e) => s + (e.amount ?? 0), 0);
  const hasFilters = !!(search || category !== "All" || paymentMode !== "All" || dateFrom || dateTo);
  const clearFilters = () => { setSearch(""); setCategory("All"); setPaymentMode("All"); setDateFrom(""); setDateTo(""); };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteDocument("expenses", pendingDelete.id);
      toast({ title: "Deleted", description: `Expense "${pendingDelete.desc}" removed.` });
      setPendingDelete(null);
    } catch {
      toast({ title: "Error", description: "Failed to delete expense.", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["Date", "Category", "Description", "Paid To", "Bill No", "Amount", "Payment Mode", "Notes"],
      ...filtered.map(e => [e.date, e.category, e.description, e.paidTo, e.billNo ?? "", String(e.amount ?? 0), e.paymentMode, e.notes ?? ""]),
    ];
    const blob = new Blob([rows.map(r => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `expenses-${periodKey || "all"}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Expenditure" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Expenditure</span>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2 className="text-2xl font-bold text-[#1E2A4A]">Expenditure</h2>
          <div className="flex gap-2">
            <Button variant="outline" className="gap-2" onClick={handleExport} disabled={loading || filtered.length === 0}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Link href="/admin/expenditure/add">
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2">
                <Plus className="h-4 w-4" /> Add Expense
              </Button>
            </Link>
          </div>
        </div>

        {/* Period */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase text-muted-foreground">Year</p>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All Years</SelectItem>
                  {yearOptions.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase text-muted-foreground">Month</p>
              <Select value={year === ALL ? ALL : month} onValueChange={setMonth} disabled={year === ALL}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All Months</SelectItem>
                  {MONTHS.map(m => <SelectItem key={m.value} value={m.value}>{m.long}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground ml-auto">
              Showing <span className="font-semibold text-[#1E2A4A]">{periodLabel}</span>
            </p>
          </CardContent>
        </Card>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { label: periodLabel,                                        value: fmt(periodTotal), sub: `${periodExpenses.length} transactions`, icon: IndianRupee,  bg: "bg-red-100",   color: "text-red-600"   },
            { label: year === ALL ? "Total Expenses" : `Total (Year ${year})`, value: fmt(yearTotal), sub: `${yearExpenses.length} records`,     icon: TrendingDown, bg: "bg-slate-100", color: "text-slate-600" },
            { label: year === ALL ? "Avg per Month" : `Avg per Month (${year})`, value: fmt(avgPerMonth), sub: "months with expenses",          icon: BarChart3,    bg: "bg-amber-100", color: "text-amber-600" },
          ].map(c => {
            const Icon = c.icon;
            return (
              <Card key={c.label} className="border-none shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`h-10 w-10 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-5 w-5 ${c.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    {loading ? <Skeleton className="h-7 w-24 mt-1" /> : <p className="text-2xl font-bold text-[#1E2A4A]">{c.value}</p>}
                    {c.sub && <p className="text-xs text-muted-foreground">{c.sub}</p>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Top Categories — click one to filter the list */}
          <Card className="border-none shadow-sm lg:col-span-2">
            <CardHeader className="border-b py-3 px-5">
              <CardTitle className="text-sm">Top Categories — {periodLabel}</CardTitle>
              <p className="text-[11px] text-muted-foreground">Click a category to see its expenses below.</p>
            </CardHeader>
            <CardContent className="p-3 space-y-1">
              {loading ? (
                [...Array(4)].map((_, i) => <Skeleton key={i} className="h-6 w-full" />)
              ) : categoryTotals.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No data yet</p>
              ) : categoryTotals.map(([cat, catTotal]) => (
                <button key={cat} type="button"
                  onClick={() => setCategory(category === cat ? "All" : cat)}
                  className={cn("w-full text-left rounded-md px-2 py-1.5 transition-colors",
                    category === cat ? "bg-[#0D7C8F]/10 ring-1 ring-[#0D7C8F]/30" : "hover:bg-slate-50")}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-[#1E2A4A] flex items-center gap-1">{CATEGORY_ICONS[cat]} {cat}</span>
                    <span className="text-xs font-bold text-[#0D7C8F]">{fmt(catTotal)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-[#0D7C8F]" style={{ width: `${(catTotal / maxCatAmount) * 100}%` }} />
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>

          {/* Filters */}
          <Card className="border-none shadow-sm lg:col-span-3">
            <CardHeader className="border-b py-3 px-5">
              <CardTitle className="text-sm">Find Expenses</CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input autoCapitalize="off" className="pl-10" placeholder="Description, vendor, bill no..."
                  value={search} onChange={e => setSearch(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger><SelectValue placeholder="All Categories" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Categories</SelectItem>
                    {EXPENSE_CATEGORIES.map(c => <SelectItem key={c} value={c}>{CATEGORY_ICONS[c]} {c}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={paymentMode} onValueChange={setPaymentMode}>
                  <SelectTrigger><SelectValue placeholder="All Modes" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Payment Modes</SelectItem>
                    {PAYMENT_MODES.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase text-muted-foreground">From</p>
                  <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase text-muted-foreground">To</p>
                  <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
                </div>
              </div>
              {hasFilters && (
                <Button variant="ghost" size="sm" className="text-xs text-muted-foreground gap-1" onClick={clearFilters}>
                  <X className="h-3.5 w-3.5" /> Clear filters
                </Button>
              )}
            </CardContent>
          </Card>
        </div>

        {/* All expenses — newest first */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b py-3 px-5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <CardTitle className="text-sm">
                {hasFilters ? "Matching Expenses" : "Expenses"} · {periodLabel}{" "}
                <span className="font-normal text-muted-foreground">— {loading ? "…" : `${filtered.length} record${filtered.length !== 1 ? "s" : ""}`}, newest first</span>
              </CardTitle>
              <span className="text-sm font-bold text-[#1E2A4A] flex items-center gap-1">
                <IndianRupee className="h-4 w-4 text-[#0D7C8F]" /> Total: {loading ? "…" : fmt(total)}
              </span>
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Paid To</TableHead>
                  <TableHead>Bill No</TableHead>
                  <TableHead>Payment Mode</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i}>{[...Array(8)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
                  ))
                ) : filtered.length > 0 ? page.items.map(e => (
                  <TableRow key={e.id} className="hover:bg-slate-50/50">
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{e.date}</TableCell>
                    <TableCell>
                      <Badge className={`text-xs whitespace-nowrap ${CATEGORY_COLORS[e.category] ?? ""}`}>{CATEGORY_ICONS[e.category]} {e.category}</Badge>
                    </TableCell>
                    <TableCell>
                      <p className="text-sm font-medium text-[#1E2A4A] max-w-[200px]">{e.description}</p>
                      {e.notes && <p className="text-xs text-muted-foreground truncate max-w-[200px]">{e.notes}</p>}
                    </TableCell>
                    <TableCell className="text-sm">{e.paidTo}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{e.billNo || "—"}</TableCell>
                    <TableCell>{e.paymentMode ? <Badge variant="outline" className="text-xs">{e.paymentMode}</Badge> : <span className="text-xs text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-right font-bold text-[#1E2A4A] whitespace-nowrap">{fmt(e.amount)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600" title="Delete"
                        onClick={() => setPendingDelete({ id: e.id, desc: e.description })}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                )) : (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <Search className="h-8 w-8 opacity-20" />
                        <p>{hasFilters ? "No expenses found matching your filters." : "No expenses recorded yet."}</p>
                        <Link href="/admin/expenditure/add">
                          <Button size="sm" variant="outline" className="mt-1 gap-1.5"><Plus className="h-3.5 w-3.5" /> Add Expense</Button>
                        </Link>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <TablePager pager={page} label="expenses" />
          {filtered.length > 0 && (
            <div className="bg-slate-50 border-t px-6 py-3 flex justify-end">
              <p className="text-sm font-bold text-[#1E2A4A]">Total: {fmt(total)}</p>
            </div>
          )}
        </Card>
      </main>

      {/* Delete Confirmation */}
      <Dialog open={!!pendingDelete} onOpenChange={v => { if (!v) setPendingDelete(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle className="text-[#1E2A4A]">Delete Expense</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to delete <span className="font-semibold text-foreground">&quot;{pendingDelete?.desc}&quot;</span>? This action cannot be undone.
          </p>
          <DialogFooter className="gap-2 mt-2">
            <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={deleting}>Cancel</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={deleting}>{deleting ? "Deleting…" : "Delete"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
