"use client";

import { useMemo, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { classLabel, classNumberOf } from "@/config/academics";
import Link from "next/link";
import { ChevronRight, IndianRupee, TrendingDown, TrendingUp, AlertTriangle, Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { AccessDenied } from "@/components/auth/access-denied";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { useBranch } from "@/context/BranchContext";
import {
  Bar, BarChart, Pie, PieChart, Cell,
  ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, CartesianGrid,
} from "recharts";
import { scopeFees } from "@/lib/feeScope";

interface FeeDoc {
  id: string;
  studentId?: string;
  studentName?: string;
  name?: string;
  totalFee: number;
  amountPaid: number;
  balance: number;
  status: string;
  paymentDate?: string | null;
  dueDate?: string;
  mode?: string | null;
}

interface StudentDoc {
  id: string;
  name?: string;
  status?: string;
}


const fmt = (n: number) =>
  n.toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

const COLORS = ["#0D7C8F", "#1E2A4A", "#F59E0B", "#10B981", "#EF4444", "#8B5CF6"];

/**
 * Pie label drawn inside its slice, in white. Slices under 6% are left to the
 * legend — there is no room for text in them.
 */
const RAD = Math.PI / 180;
function renderSliceLabel({ cx, cy, midAngle, innerRadius, outerRadius, percent }: {
  cx: number; cy: number; midAngle: number; innerRadius: number; outerRadius: number; percent: number;
}) {
  if (percent < 0.06) return null;
  const r = innerRadius + (outerRadius - innerRadius) / 2;
  const x = cx + r * Math.cos(-midAngle * RAD);
  const y = cy + r * Math.sin(-midAngle * RAD);
  return (
    <text x={x} y={y} fill="#fff" textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={700}>
      {`${Math.round(percent * 100)}%`}
    </text>
  );
}

function getDateStr(raw: unknown): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  if (typeof (raw as { toDate?: () => Date }).toDate === "function") {
    const d = (raw as { toDate: () => Date }).toDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return String(raw);
}

function localYearMonth() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return { year: String(y), month: m };
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, "0"),
  short: new Date(2000, i, 1).toLocaleString("en-IN", { month: "short" }),
  long: new Date(2000, i, 1).toLocaleString("en-IN", { month: "long" }),
}));
const ALL = "all";

export default function FeeAnalyticsPage() {
  const { user } = useAuth();
  const { currentBranch } = useBranch();

  // Loaded exactly as All Students loads them, so this page counts the same
  // students (old demo records that no page lists are not picked up).
  const { data: allFees, loading } = useFirestoreCollection<FeeDoc>(
    "fees",
    currentBranch,
    { orderByField: "createdAt", orderByDir: "desc" }
  );
  const { data: allStudents } = useFirestoreCollection<StudentDoc>(
    "students",
    currentBranch,
    { orderByField: "createdAt", orderByDir: "desc" }
  );

  // Filters: Year + Month (default: this month) and Class.
  const now = localYearMonth();
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.month);        // "01".."12" or ALL (whole year)
  const [classFilter, setClassFilter] = useState(ALL);  // class number ("10") or ALL

  /**
   * Which fee records count, by the status of the student they belong to:
   *   Active                → everything (collected, pending, overdue, charts)
   *   Discontinued / Alumni → pending balance and overdue only (they may still owe)
   *   Deleted / not found   → nothing (incl. demo data and unlinked entries)
   * A record is linked by studentId; one with no link, or whose linked student
   * was deleted, is matched by the same student name.
   */
  const { activeFees, dueFees, breakdown } = useMemo(() => {
    // Shared with Reports → Finance (lib/feeScope) so both pages count the same records.
    const { active, due, breakdown: b } = scopeFees(allFees, allStudents);
    return {
      activeFees: active,
      dueFees: due,
      breakdown: {
        total: allFees.length,
        activeStudents: allStudents.filter(s => (s.status ?? "Active") === "Active").length,
        activeWithFees: new Set(active.map(r => r.sid)).size,
        ...b,
      },
    };
  }, [allFees, allStudents]);


  // Classes that have fee records (Class 1–12 order) for the Class dropdown.
  const classOptions = useMemo(() => {
    const set = new Set(dueFees.map(r => classNumberOf(r.studentClass)).filter(Boolean));
    return [...set].sort((a, b) => (Number(a) || 99) - (Number(b) || 99) || a.localeCompare(b));
  }, [dueFees]);

  // Years with payments, plus this year, newest first.
  const yearOptions = useMemo(() => {
    const set = new Set([now.year]);
    activeFees.forEach(r => { const y = getDateStr(r.paymentDate).slice(0, 4); if (/^\d{4}$/.test(y)) set.add(y); });
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [activeFees, now.year]);

  const inClass = <T extends { studentClass: string }>(r: T) =>
    classFilter === ALL || classNumberOf(r.studentClass) === classFilter;

  const monthName = MONTHS.find(m => m.value === month)?.long ?? "";
  const periodLabel = month === ALL ? `Year ${year}` : `${monthName} ${year}`;
  const classText = classFilter === ALL ? "All Classes" : classLabel(classFilter);

  const analytics = useMemo(() => {
    const allFees = activeFees.filter(inClass);
    const dueInClass = dueFees.filter(inClass);
    const paid = allFees.filter(r => (r.amountPaid ?? 0) > 0);
    const periodKey = month === ALL ? year : `${year}-${month}`;

    // KPIs
    const totalCollectedYTD = paid
      .filter(r => getDateStr(r.paymentDate).startsWith(year))
      .reduce((s, r) => s + (r.amountPaid ?? 0), 0);

    const collectedThisMonth = paid
      .filter(r => getDateStr(r.paymentDate).startsWith(periodKey))
      .reduce((s, r) => s + (r.amountPaid ?? 0), 0);

    // Pending and overdue include Discontinued and Alumni students — they may still owe.
    // A balance is only known as of today, so these follow the Class filter, not the month / year.
    const totalOutstanding = dueInClass.reduce((s, r) => s + Math.max(0, r.balance ?? 0), 0);

    // Local date (toISOString is UTC: before 5:30 am in India it was still "yesterday").
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    // Students (each once) with a balance whose due date has passed.
    const defaulters = new Set(
      dueInClass
        .filter(r => (r.balance ?? 0) > 0 && r.dueDate && r.dueDate < today)
        .map(r => r.sid)
    ).size;

    // Monthly collection — Jan to Dec of the chosen year
    const monthlyCollection = MONTHS.map(m => ({ month: m.short, key: `${year}-${m.value}`, amount: 0 }));
    paid.forEach(r => {
      const pd = getDateStr(r.paymentDate);
      if (!pd) return;
      const entry = monthlyCollection.find(m => m.key === pd.slice(0, 7));
      if (entry) entry.amount += r.amountPaid ?? 0;
    });

    // Payment mode breakdown — for the chosen month (or whole year)
    const modeMap: Record<string, number> = {};
    paid.filter(r => getDateStr(r.paymentDate).startsWith(periodKey)).forEach(r => {
      const k = r.mode || "Unknown";
      modeMap[k] = (modeMap[k] ?? 0) + (r.amountPaid ?? 0);
    });
    const paymentModes = Object.entries(modeMap).map(([name, value]) => ({ name, value }));

    return { totalCollectedYTD, collectedThisMonth, totalOutstanding, defaulters, monthlyCollection, paymentModes };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFees, dueFees, year, month, classFilter]);

  if (user?.role !== "super_admin") return <AccessDenied />;

  const kpis = [
    { label: `Collected (Year ${year})`, value: fmt(analytics.totalCollectedYTD),    icon: TrendingUp,     iconBg: "bg-green-100",         iconColor: "text-green-600",  valueColor: "text-green-700" },
    month === ALL
      ? { label: `Avg per Month (${year})`, value: fmt(analytics.totalCollectedYTD / 12), icon: IndianRupee, iconBg: "bg-[#0D7C8F]/10", iconColor: "text-[#0D7C8F]", valueColor: "text-[#0D7C8F]" }
      : { label: `Collected (${monthName} ${year})`, value: fmt(analytics.collectedThisMonth), icon: IndianRupee, iconBg: "bg-[#0D7C8F]/10", iconColor: "text-[#0D7C8F]", valueColor: "text-[#0D7C8F]" },
    { label: "Total Fees Pending (as of today)", value: fmt(analytics.totalOutstanding),     icon: TrendingDown,   iconBg: "bg-red-100",            iconColor: "text-red-600",    valueColor: "text-red-600" },
    { label: "Students with Overdue Fees (today)", value: String(analytics.defaulters),        icon: AlertTriangle,  iconBg: "bg-amber-100",          iconColor: "text-amber-600",  valueColor: "text-amber-600" },
  ];

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Fee Analytics" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/fees/collect" className="hover:text-[#0D7C8F]">Fees</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Fee Analytics</span>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-[#1E2A4A]">Fee Analytics</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Collections from Active students; pending and overdue fees also include Discontinued and Alumni students
          </p>
        </div>

        {!loading && breakdown.activeWithFees < breakdown.activeStudents && (
          <p className="text-xs text-muted-foreground bg-slate-100 rounded-md px-3 py-2">
            {breakdown.activeStudents - breakdown.activeWithFees} Active student(s) have no fee record yet —
            use <Link href="/admin/fees/collect" className="underline font-semibold">Create missing fee records</Link> on Collect Fees.
          </p>
        )}

        {/* Filters */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Year</Label>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {yearOptions.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Month</Label>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All Months</SelectItem>
                  {MONTHS.map(m => <SelectItem key={m.value} value={m.value}>{m.long}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Class</Label>
              <Select value={classFilter} onValueChange={setClassFilter}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All Classes</SelectItem>
                  {classOptions.map(c => <SelectItem key={c} value={c}>{classLabel(c)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground ml-auto">
              Showing <span className="font-semibold text-[#1E2A4A]">{periodLabel}</span> · <span className="font-semibold text-[#1E2A4A]">{classText}</span>
            </p>
          </CardContent>
        </Card>

        {/* KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {kpis.map(k => (
            <Card key={k.label} className="border-none shadow-sm">
              <CardContent className="p-5 flex items-start gap-4">
                <div className={`h-11 w-11 flex-shrink-0 rounded-xl flex items-center justify-center ${k.iconBg}`}>
                  <k.icon className={`h-5 w-5 ${k.iconColor}`} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground leading-tight mb-1">{k.label}</p>
                  {loading
                    ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground mt-1" />
                    : <p className={`text-xl font-bold leading-tight truncate ${k.valueColor}`}>{k.value}</p>
                  }
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Charts row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Bar chart — monthly collection */}
          <Card className="border-none shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold text-[#1E2A4A]">Monthly Collection — {year}</CardTitle>
            </CardHeader>
            <CardContent className="pt-2">
              {loading ? (
                <div className="h-[280px] flex items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={analytics.monthlyCollection} barSize={22} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={v => `${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={40} />
                    <Tooltip formatter={(v: number) => [fmt(v), "Collected"]} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                    <Bar dataKey="amount" fill="#0D7C8F" radius={[4, 4, 0, 0]}>
                      {/* The chosen month stands out; the rest are lighter. */}
                      {analytics.monthlyCollection.map(m => (
                        <Cell key={m.key} fill={month === ALL || m.key === `${year}-${month}` ? "#0D7C8F" : "#9CCFD8"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* Pie chart — payment mode */}
          <Card className="border-none shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold text-[#1E2A4A]">Payment Mode Breakdown — {periodLabel}</CardTitle>
            </CardHeader>
            <CardContent className="pt-2">
              {loading ? (
                <div className="h-[280px] flex items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : analytics.paymentModes.length === 0 ? (
                <div className="h-[280px] flex items-center justify-center text-sm text-muted-foreground">
                  No payments in {periodLabel}{classFilter !== ALL ? ` for ${classText}` : ""}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={analytics.paymentModes}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="45%"
                      outerRadius={95}
                      innerRadius={50}
                      paddingAngle={3}
                      // Percentage inside its slice (outside labels were cut off at the card's edge).
                      label={renderSliceLabel}
                      labelLine={false}
                    >
                      {analytics.paymentModes.map((_, i) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => fmt(v)} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                    <Legend
                      iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                      formatter={(name: string) => {
                        const total = analytics.paymentModes.reduce((s, m) => s + m.value, 0);
                        const m = analytics.paymentModes.find(x => x.name === name);
                        const pct = total && m ? Math.round((m.value / total) * 100) : 0;
                        return <span className="text-[#1E2A4A]">{name} <span className="font-semibold">{pct}%</span></span>;
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>

      </main>
    </div>
  );
}
