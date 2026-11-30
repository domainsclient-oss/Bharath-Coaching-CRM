"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, CalendarCheck, UserCheck, UserX, Download, Users } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { reportYears } from "@/lib/reportYears";
import { BackToReports } from "@/components/reports/back-to-reports";

type AttendanceStatus = string;

interface StudentAttendanceDoc {
  id: string;
  branchId: string;
  date: string;
  studentId: string;
  studentName: string;
  classId: string;
  className: string;
  status: AttendanceStatus;
  notes?: string;
}

interface StaffAttendanceDoc {
  id: string;
  branchId: string;
  date: string;
  staffId: string;
  staffName?: string;
  status: AttendanceStatus;
  notes?: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const ALL = "All";

// HR → Staff Attendance saves "Half Day"; everywhere else uses "Half-Day". Show them as one.
const normStatus = (s?: string) => (s ?? "").trim().toLowerCase().replace(/[\s-]+/g, "-") === "half-day" ? "Half-Day" : (s ?? "");

const STATUS_COLOR: Record<string, string> = {
  Present:    "bg-green-100 text-green-700",
  Absent:     "bg-red-100 text-red-700",
  Leave:      "bg-amber-100 text-amber-700",
  "Half-Day": "bg-blue-100 text-blue-700",
  Late:       "bg-orange-100 text-orange-700",
  Excused:    "bg-purple-100 text-purple-700",
};

export default function AttendanceReportPage() {
  const { currentBranch } = useBranch();

  const { data: studentDocs, loading: studentLoading } =
    useFirestoreCollection<StudentAttendanceDoc>("studentAttendance", currentBranch);
  const { data: staffDocs, loading: staffLoading } =
    useFirestoreCollection<StaffAttendanceDoc>("staffAttendance", currentBranch);

  const [typeF,   setTypeF]   = useState("All");
  const [statusF, setStatusF] = useState("All");
  // Month / Year — default to the current month. "All" widens the period.
  const now = new Date();
  const [monthF, setMonthF] = useState(String(now.getMonth() + 1).padStart(2, "0"));
  const [yearF,  setYearF]  = useState(String(now.getFullYear()));

  const loading = studentLoading || staffLoading;

  // Last 5 years up to next year, plus any older year that has records.
  const yearOptions = useMemo(() => {
    const ys = new Set<string>();
    [...studentDocs, ...staffDocs].forEach(d => { if (/^\d{4}/.test(d.date ?? "")) ys.add(d.date.slice(0, 4)); });
    return reportYears(ys);
  }, [studentDocs, staffDocs]);

  const inPeriod = (date: string) =>
    (yearF === ALL || (date ?? "").slice(0, 4) === yearF) && (monthF === ALL || (date ?? "").slice(5, 7) === monthF);
  const periodLabel = monthF === ALL
    ? (yearF === ALL ? "All time" : `Year ${yearF}`)
    : `${MONTHS[Number(monthF) - 1]} ${yearF === ALL ? "(all years)" : yearF}`;

  // Unified rows, limited to the chosen month / year
  const allRows = useMemo(() => [
    ...studentDocs.map(d => ({ date: d.date, name: d.studentName, entityId: d.studentId, entityType: "student" as const, status: normStatus(d.status), className: d.className })),
    ...staffDocs.map(d => ({ date: d.date, name: d.staffName ?? d.staffId, entityId: d.staffId, entityType: "staff" as const, status: normStatus(d.status), className: "" })),
  ].filter(r => inPeriod(r.date)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [studentDocs, staffDocs, monthF, yearF]);

  const filtered = useMemo(() =>
    allRows.filter(r =>
      (typeF   === "All" || r.entityType === typeF) &&
      (statusF === "All" || r.status     === statusF)
    ).sort((a, b) => b.date.localeCompare(a.date)),
    [allRows, typeF, statusF]
  );

  // KPI — counts from all rows
  const kpi = useMemo(() => {
    const present = allRows.filter(r => r.status === "Present").length;
    const halfDays = allRows.filter(r => r.status === "Half-Day").length;
    const absent  = allRows.filter(r => r.status === "Absent").length;
    // A half-day counts as half a day present.
    const pct     = allRows.length > 0 ? Math.round(((present + halfDays * 0.5) / allRows.length) * 100) : 0;
    return { total: allRows.length, present, absent, pct };
  }, [allRows]);

  // Daily summary (students): every day of the chosen month; the latest 10 days for a longer period.
  const daySummary = useMemo(() => {
    const map: Record<string, { present: number; absent: number; total: number }> = {};
    allRows.filter(r => r.entityType === "student").forEach(r => {
      if (!map[r.date]) map[r.date] = { present: 0, absent: 0, total: 0 };
      map[r.date].total++;
      if (r.status === "Present") map[r.date].present++;
      if (r.status === "Absent")  map[r.date].absent++;
    });
    const days = Object.entries(map).sort((a, b) => b[0].localeCompare(a[0]));
    return monthF === ALL ? days.slice(0, 10) : days;
  }, [allRows, monthF]);

  // Export: its own Month / Year / Type / Status, starting from what's on screen.
  const [exportOpen, setExportOpen] = useState(false);
  const [exp, setExp] = useState({ month: monthF, year: yearF, type: typeF, status: statusF });
  const openExport = (o: boolean) => {
    if (o) setExp({ month: monthF, year: yearF, type: typeF, status: statusF });
    setExportOpen(o);
  };
  const exportRows = useMemo(() => [
    ...studentDocs.map(d => ({ date: d.date, name: d.studentName, entityType: "student", status: normStatus(d.status), className: d.className })),
    ...staffDocs.map(d => ({ date: d.date, name: d.staffName ?? d.staffId, entityType: "staff", status: normStatus(d.status), className: "" })),
  ].filter(r =>
    (exp.year === ALL || (r.date ?? "").slice(0, 4) === exp.year) &&
    (exp.month === ALL || (r.date ?? "").slice(5, 7) === exp.month) &&
    (exp.type === "All" || r.entityType === exp.type) &&
    (exp.status === "All" || r.status === exp.status),
  ).sort((a, b) => a.date.localeCompare(b.date) || (a.name ?? "").localeCompare(b.name ?? "")),
  [studentDocs, staffDocs, exp]);

  const handleExport = () => {
    const esc = (v: string | number) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const headers = ["#", "Name", "Type", "Class", "Date", "Status"];
    const rows = exportRows.map((r, i) => [i + 1, r.name, r.entityType, r.className || "—", r.date, r.status]);
    const csv = [headers, ...rows].map(r => r.map(esc).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const label = exp.month === ALL ? (exp.year === ALL ? "all-time" : exp.year) : `${MONTHS[Number(exp.month) - 1]}-${exp.year === ALL ? "all-years" : exp.year}`;
    const a = document.createElement("a"); a.href = url; a.download = `attendance-report-${label}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Report Exported", description: `${exportRows.length} records exported.` });
    setExportOpen(false);
  };

  // Records table is paged (it used to stop at 100 rows); Export includes every row.
  const pageRows = usePaged(filtered);

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Attendance Report" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <BackToReports />
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/reports" className="hover:text-[#0D7C8F]">Reports</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Attendance</span>
        </div>

        {/* Period */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs font-bold uppercase text-muted-foreground">Month</Label>
              <Select value={monthF} onValueChange={setMonthF}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All Months</SelectItem>
                  {MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1).padStart(2, "0")}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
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
            <p className="text-sm text-muted-foreground pb-2">
              Showing <span className="font-semibold text-[#1E2A4A]">{periodLabel}</span>
            </p>
          </CardContent>
        </Card>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: "Total Records",   value: kpi.total,     color: "text-[#1E2A4A]", bg: "bg-blue-100",  icon: Users        },
            { label: "Present",         value: kpi.present,   color: "text-green-600", bg: "bg-green-100", icon: UserCheck    },
            { label: "Absent",          value: kpi.absent,    color: "text-red-600",   bg: "bg-red-100",   icon: UserX        },
            { label: "Avg. Attendance", value: `${kpi.pct}%`, color: "text-teal-600",  bg: "bg-teal-100",  icon: CalendarCheck },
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
                    {loading
                      ? <Skeleton className="h-7 w-10 mt-0.5" />
                      : <p className={`text-2xl font-bold ${c.color}`}>{c.value}</p>
                    }
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Daily summary */}
        <Card className="border-none shadow-sm">
          <CardHeader className="border-b py-3 px-6">
            <CardTitle className="text-sm font-bold text-[#1E2A4A]">
              {monthF === ALL ? "Recent Daily Summary (Students)" : `Daily Summary (Students) — ${periodLabel}`}
            </CardTitle>
          </CardHeader>
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-center">Total</TableHead>
                <TableHead className="text-center">Present</TableHead>
                <TableHead className="text-center">Absent</TableHead>
                <TableHead>Attendance %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {studentLoading ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i}>
                    {[...Array(5)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                  </TableRow>
                ))
              ) : daySummary.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="h-16 text-center text-muted-foreground">No student attendance for {periodLabel}.</TableCell></TableRow>
              ) : daySummary.map(([date, d]) => {
                const pct = d.total > 0 ? Math.round((d.present / d.total) * 100) : 0;
                return (
                  <TableRow key={date} className="hover:bg-slate-50/50">
                    <TableCell className="font-semibold text-sm text-[#1E2A4A]">{date}</TableCell>
                    <TableCell className="text-center text-sm">{d.total}</TableCell>
                    <TableCell className="text-center font-semibold text-green-600">{d.present}</TableCell>
                    <TableCell className="text-center font-semibold text-red-600">{d.absent}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-2 bg-slate-100 rounded-full">
                          <div className={`h-full rounded-full ${pct >= 80 ? "bg-green-400" : pct >= 60 ? "bg-amber-400" : "bg-red-400"}`} style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-xs">{pct}%</span>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>

        {/* Detail records */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="border-b py-3 px-6 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold text-[#1E2A4A]">Attendance Records — {filtered.length}</CardTitle>
            <div className="flex gap-2">
              <Select value={typeF} onValueChange={setTypeF}>
                <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Types</SelectItem>
                  <SelectItem value="student">Students</SelectItem>
                  <SelectItem value="staff">Staff</SelectItem>
                </SelectContent>
              </Select>
              <Select value={statusF} onValueChange={setStatusF}>
                <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["All", "Present", "Absent", "Half-Day", "Leave"].map(s =>
                    <SelectItem key={s} value={s}>{s === "All" ? "All Status" : s}</SelectItem>
                  )}
                </SelectContent>
              </Select>
              <Popover open={exportOpen} onOpenChange={openExport}>
                <PopoverTrigger asChild>
                  <Button size="sm" className="h-8 bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-1.5" disabled={loading}>
                    <Download className="h-3.5 w-3.5" /> Export
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 p-4 space-y-3">
                  <p className="text-sm font-semibold text-[#1E2A4A]">Export attendance (Excel)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">Month</Label>
                      <Select value={exp.month} onValueChange={v => setExp(e => ({ ...e, month: v }))}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL}>All Months</SelectItem>
                          {MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1).padStart(2, "0")}>{m}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Year</Label>
                      <Select value={exp.year} onValueChange={v => setExp(e => ({ ...e, year: v }))}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL}>All Years</SelectItem>
                          {yearOptions.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Type</Label>
                      <Select value={exp.type} onValueChange={v => setExp(e => ({ ...e, type: v }))}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="All">All Types</SelectItem>
                          <SelectItem value="student">Students</SelectItem>
                          <SelectItem value="staff">Staff</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Status</Label>
                      <Select value={exp.status} onValueChange={v => setExp(e => ({ ...e, status: v }))}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {["All", "Present", "Absent", "Half-Day", "Leave"].map(st =>
                            <SelectItem key={st} value={st}>{st === "All" ? "All Status" : st}</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{exportRows.length} record{exportRows.length === 1 ? "" : "s"} will be exported.</p>
                  <Button size="sm" className="w-full bg-[#0D7C8F] hover:bg-[#1E2A4A] gap-1.5" onClick={handleExport} disabled={exportRows.length === 0}>
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                </PopoverContent>
              </Popover>
            </div>
          </CardHeader>
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                [...Array(6)].map((_, i) => (
                  <TableRow key={i}>
                    {[...Array(6)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                  </TableRow>
                ))
              ) : filtered.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="h-24 text-center text-muted-foreground">No records found for {periodLabel}.</TableCell></TableRow>
              ) : pageRows.items.map((r, i) => (
                <TableRow key={`${r.date}-${r.entityId}`} className="hover:bg-slate-50/50">
                  <TableCell className="text-xs text-muted-foreground">{pageRows.start + i + 1}</TableCell>
                  <TableCell className="text-sm font-medium text-[#1E2A4A]">{r.name}</TableCell>
                  <TableCell>
                    <Badge className={`text-[10px] ${r.entityType === "student" ? "bg-blue-100 text-blue-700" : "bg-purple-100 text-purple-700"}`}>
                      {r.entityType}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.className || "—"}</TableCell>
                  <TableCell className="text-xs">{r.date}</TableCell>
                  <TableCell>
                    <Badge className={`text-[10px] ${STATUS_COLOR[r.status] ?? "bg-gray-100 text-gray-700"}`}>{r.status}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePager pager={pageRows} label="records" />
        </Card>
      </main>
    </div>
  );
}
