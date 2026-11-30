"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { normalizeAttStatus } from "@/lib/attendanceStatus";
import Link from "next/link";
import {
  ChevronRight, Calendar as CalendarIcon, CheckCircle2, XCircle,
  Clock, Save, Edit2, Check, X, Users, AlertCircle, Download, FileDown, FileText, ChevronDown,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { downloadBlob } from "@/lib/reportFiles";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { db } from "@/config/firebase";
import {
  collection, doc, getDocs, query, where, writeBatch,
} from "firebase/firestore";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { AttendanceStatus } from "@/data/attendanceData";
import { logAuditAuto } from "@/lib/auditLogger";
import { StaffMonthlyReportDialog } from "@/components/attendance/staff-monthly-report";

// ── types ──────────────────────────────────────────────────────────────────────
interface StaffMember {
  id: string;
  staffId?: string;
  name: string;
  role: string;
  status: string;
  branchId: string;
}

// ── constants ──────────────────────────────────────────────────────────────────
const STATUS_OPTIONS = [
  { label: "Present",  short: "P",  value: "Present"  as AttendanceStatus, active: "bg-green-600 text-white border-green-600",  border: "hover:border-green-300" },
  { label: "Absent",   short: "A",  value: "Absent"   as AttendanceStatus, active: "bg-red-600 text-white border-red-600",       border: "hover:border-red-300"   },
  { label: "Half-Day", short: "HD", value: "Half-Day" as AttendanceStatus, active: "bg-blue-500 text-white border-blue-500",     border: "hover:border-blue-300"  },
  { label: "Leave",    short: "L",  value: "Leave"    as AttendanceStatus, active: "bg-amber-500 text-white border-amber-500",   border: "hover:border-amber-300" },
];

const ROLE_COLORS: Record<string, string> = {
  Principal: "bg-purple-100 text-purple-700",
  Admin:     "bg-blue-100 text-blue-700",
  Teacher:   "bg-teal-100 text-teal-700",
  Support:   "bg-orange-100 text-orange-700",
};

// Local date (not UTC), so "today" is right in India before 5:30 AM too.
const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = localDay();
const thisMonth = today.slice(0, 7);
const thisYear = today.slice(0, 4);

type Period = "daily" | "monthly" | "yearly";

const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

/** One staff member's totals for the chosen month / year. */
interface SummaryRow {
  id: string; staffId: string; name: string; role: string;
  present: number; absent: number; halfDay: number; leave: number; marked: number; pct: number;
}

function toCsv(rows: (string | number)[][]) {
  return "\uFEFF" + rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
}

function getInitials(name: string) {
  return name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
}

// Deterministic Firestore doc ID per staff-per-day
function attDocId(branchId: string, date: string, staffId: string) {
  return `${branchId}_${date}_${staffId}`;
}

// ── component ──────────────────────────────────────────────────────────────────
export default function StaffAttendancePage() {
  const { currentBranch } = useBranch();

  const { data: allStaff, loading: staffLoading } = useFirestoreCollection<StaffMember>(
    "staff", currentBranch,
  );

  const staffList = useMemo(
    () => allStaff.filter(s => s.status === "Active"),
    [allStaff],
  );

  const [selectedDate,    setSelectedDate]    = useState(today);
  const [isMarking,       setIsMarking]       = useState(true);
  const [isAlreadyMarked, setIsAlreadyMarked] = useState(false);
  const [attendanceMap,   setAttendanceMap]   = useState<Record<string, { status: AttendanceStatus; notes: string }>>({});
  const [attLoading,      setAttLoading]      = useState(false);
  const [saving,          setSaving]          = useState(false);

  // ── Period filter (Daily = the marking sheet; Monthly / Yearly = saved totals) ──
  const [period,       setPeriod]       = useState<Period>("daily");
  const [month,        setMonth]        = useState(thisMonth);
  const [year,         setYear]         = useState(thisYear);
  const [rangeRecords, setRangeRecords] = useState<{ staffId: string; staffName?: string; role?: string; status: string }[]>([]);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);

  const yearOptions = useMemo(() => {
    const y = Number(thisYear);
    return Array.from({ length: 6 }, (_, i) => String(y - i));
  }, []);

  const range = useMemo(() => (
    period === "monthly" ? { start: `${month}-01`, end: `${month}-31`, label: monthLabel(month) }
    : period === "yearly" ? { start: `${year}-01-01`, end: `${year}-12-31`, label: `Year ${year}` }
    : null
  ), [period, month, year]);

  // Date-range query only (no extra index needed); branch is filtered here.
  useEffect(() => {
    if (!range || !currentBranch) { setRangeRecords([]); return; }
    let cancelled = false;
    setRangeLoading(true);
    getDocs(query(
      collection(db, "staffAttendance"),
      where("date", ">=", range.start),
      where("date", "<=", range.end),
    ))
      .then(snap => {
        if (cancelled) return;
        setRangeRecords(snap.docs
          .map(d => d.data())
          .filter(d => d.branchId === currentBranch && d.staffId)
          .map(d => ({ staffId: d.staffId, staffName: d.staffName, role: d.role, status: normalizeAttStatus(d.status) })));
      })
      .catch(err => {
        console.error("Failed to load attendance range:", err);
        if (!cancelled) toast({ title: "Error", description: "Could not load attendance records.", variant: "destructive" });
      })
      .finally(() => { if (!cancelled) setRangeLoading(false); });
    return () => { cancelled = true; };
  }, [range, currentBranch]);

  // Per-staff totals: every active staff member, plus anyone with saved records in the range.
  const summaryRows = useMemo<SummaryRow[]>(() => {
    const byId = new Map<string, SummaryRow>();
    const blank = (id: string, name: string, role: string, staffId: string): SummaryRow =>
      ({ id, staffId, name, role, present: 0, absent: 0, halfDay: 0, leave: 0, marked: 0, pct: 0 });
    staffList.forEach(s => byId.set(s.id, blank(s.id, s.name, s.role, s.staffId ?? s.id)));
    rangeRecords.forEach(r => {
      if (!byId.has(r.staffId)) {
        const s = allStaff.find(x => x.id === r.staffId);
        byId.set(r.staffId, blank(r.staffId, s?.name ?? r.staffName ?? "—", s?.role ?? r.role ?? "", s?.staffId ?? r.staffId));
      }
      const row = byId.get(r.staffId)!;
      row.marked += 1;
      if (r.status === "Present") row.present += 1;
      else if (r.status === "Absent") row.absent += 1;
      else if (r.status === "Half-Day") row.halfDay += 1;
      else if (r.status === "Leave") row.leave += 1;
    });
    return [...byId.values()].map(r => ({
      ...r, pct: r.marked ? Math.round(((r.present + r.halfDay * 0.5) / r.marked) * 100) : 0,
    }));
  }, [staffList, allStaff, rangeRecords]);

  const rangeTotals = useMemo(() => {
    const t = { present: 0, absent: 0, halfDay: 0, leave: 0, marked: 0 };
    summaryRows.forEach(r => { t.present += r.present; t.absent += r.absent; t.halfDay += r.halfDay; t.leave += r.leave; t.marked += r.marked; });
    return { ...t, pct: t.marked ? Math.round(((t.present + t.halfDay * 0.5) / t.marked) * 100) : 0 };
  }, [summaryRows]);

  // ── Load attendance from Firestore when date or staff list changes ───────────
  const loadAttendance = useCallback(async () => {
    if (!currentBranch || staffList.length === 0) return;
    setAttLoading(true);
    try {
      const q = query(
        collection(db, "staffAttendance"),
        where("branchId", "==", currentBranch),
        where("date", "==", selectedDate),
      );
      const snap = await getDocs(q);

      const map: Record<string, { status: AttendanceStatus; notes: string }> = {};

      if (!snap.empty) {
        snap.docs.forEach(d => {
          const data = d.data();
          // "Half Day" (saved by the old HR page) reads as "Half-Day", so it shows selected.
          map[data.staffId] = { status: normalizeAttStatus(data.status) as AttendanceStatus, notes: data.notes ?? "" };
        });
        // fill any staff not yet in map with Present default
        staffList.forEach(s => { if (!map[s.id]) map[s.id] = { status: "Present", notes: "" }; });
        setIsAlreadyMarked(true);
        setIsMarking(false);
      } else {
        // No records for this date — fresh sheet
        staffList.forEach(s => { map[s.id] = { status: "Present", notes: "" }; });
        setIsAlreadyMarked(false);
        setIsMarking(true);
      }
      setAttendanceMap(map);
    } catch (err) {
      console.error("Failed to load attendance:", err);
      toast({ title: "Error", description: "Could not load attendance records.", variant: "destructive" });
    } finally {
      setAttLoading(false);
    }
  }, [currentBranch, selectedDate, staffList]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  // ── Handlers ──────────────────────────────────────────────────────────────────
  const updateStatus = (id: string, status: AttendanceStatus) => {
    if (!isMarking) return;
    setAttendanceMap(prev => ({ ...prev, [id]: { ...prev[id], status } }));
  };

  const updateNotes = (id: string, notes: string) => {
    if (!isMarking) return;
    setAttendanceMap(prev => ({ ...prev, [id]: { ...prev[id], notes } }));
  };

  const handleBulkMark = (status: AttendanceStatus) => {
    const map = { ...attendanceMap };
    staffList.forEach(s => { map[s.id] = { ...map[s.id], status }; });
    setAttendanceMap(map);
  };

  // ── Save to Firestore using batch write with deterministic doc IDs ─────────
  const handleSubmit = async () => {
    if (staffList.length === 0) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);

      staffList.forEach(staff => {
        const entry = attendanceMap[staff.id] ?? { status: "Present" as AttendanceStatus, notes: "" };
        const docRef = doc(db, "staffAttendance", attDocId(currentBranch, selectedDate, staff.id));
        batch.set(docRef, {
          branchId:   currentBranch,
          date:       selectedDate,
          staffId:    staff.id,
          staffName:  staff.name,
          role:       staff.role,
          status:     entry.status,
          notes:      entry.notes ?? "",
          updatedAt:  new Date().toISOString(),
        });
      });

      await batch.commit();
      {
        const tally: Record<string, number> = {};
        staffList.forEach(s => { const st = attendanceMap[s.id]?.status ?? "Present"; tally[st] = (tally[st] ?? 0) + 1; });
        logAuditAuto("Update", "staffAttendance",
          `Saved staff attendance: ${selectedDate} — ${staffList.length} staff (${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(", ")})`);
      }

      toast({
        title: "Attendance Saved",
        description: `${selectedDate} — ${staffList.length} staff members updated.`,
      });
      setIsAlreadyMarked(true);
      setIsMarking(false);
    } catch (err) {
      console.error("Save failed:", err);
      toast({ title: "Error", description: "Could not save attendance.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // ── Summary ────────────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    const vals = staffList.map(s => attendanceMap[s.id]?.status ?? "Present");
    return {
      total:   staffList.length,
      present: vals.filter(v => v === "Present").length,
      absent:  vals.filter(v => v === "Absent").length,
      halfDay: vals.filter(v => v === "Half-Day").length,
      leave:   vals.filter(v => v === "Leave").length,
    };
  }, [staffList, attendanceMap]);

  const attendancePct = counts.total > 0
    ? Math.round(((counts.present + counts.halfDay * 0.5) / counts.total) * 100)
    : 0;

  const isLoading = staffLoading || attLoading;

  // ── Download (follows the chosen period) ───────────────────────────────────
  const downloadCsv = () => {
    if (period === "daily") {
      const grid: (string | number)[][] = [
        [`Staff Attendance — ${selectedDate}${isAlreadyMarked ? "" : " (not saved yet)"}`], [],
        ["#", "Staff ID", "Name", "Role", "Status", "Reason / Note"],
        ...staffList.map((s, i) => {
          const e = attendanceMap[s.id] ?? { status: "Present", notes: "" };
          return [i + 1, s.staffId ?? s.id, s.name, s.role, e.status, e.notes ?? ""];
        }),
        [],
        ["Present", counts.present], ["Absent", counts.absent], ["Half-Day", counts.halfDay], ["Leave", counts.leave],
        ["Attendance %", `${attendancePct}%`],
      ];
      downloadBlob(new Blob([toCsv(grid)], { type: "text/csv;charset=utf-8" }), `staff-attendance-${selectedDate}.csv`);
      if (!isAlreadyMarked) toast({ title: "Not saved yet", description: "This day's attendance is not saved — the file shows the sheet as it is now." });
      return;
    }
    const grid: (string | number)[][] = [
      [`Staff Attendance Summary — ${range?.label ?? ""}`], [],
      ["#", "Staff ID", "Name", "Role", "Present", "Absent", "Half-Day", "Leave", "Days Marked", "Attendance %"],
      ...summaryRows.map((r, i) => [i + 1, r.staffId, r.name, r.role, r.present, r.absent, r.halfDay, r.leave, r.marked, `${r.pct}%`]),
      [],
      ["", "", "Total", "", rangeTotals.present, rangeTotals.absent, rangeTotals.halfDay, rangeTotals.leave, rangeTotals.marked, `${rangeTotals.pct}%`],
    ];
    downloadBlob(new Blob([toCsv(grid)], { type: "text/csv;charset=utf-8" }), `staff-attendance-${period === "monthly" ? month : year}.csv`);
  };

  // Cards: today / chosen day = live sheet; month / year = saved staff-days.
  const cardCounts = period === "daily"
    ? { total: counts.total, present: counts.present, absent: counts.absent, halfDay: counts.halfDay, leave: counts.leave, pct: attendancePct }
    : { total: summaryRows.length, present: rangeTotals.present, absent: rangeTotals.absent, halfDay: rangeTotals.halfDay, leave: rangeTotals.leave, pct: rangeTotals.pct };
  const cardsLoading = period === "daily" ? isLoading : staffLoading || rangeLoading;

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Staff Attendance" />

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/hr" className="hover:text-[#0D7C8F]">Human Resource</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Staff Attendance</span>
        </div>

        {/* Date bar */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="flex flex-wrap gap-4 items-end">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Period</Label>
                <Select value={period} onValueChange={v => setPeriod(v as Period)}>
                  <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily">Daily</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="yearly">Yearly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {period === "daily" && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Attendance Date</Label>
                  <div className="relative">
                    <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      type="date"
                      className="pl-10 w-48"
                      value={selectedDate}
                      max={today}
                      onChange={e => setSelectedDate(e.target.value || today)}
                    />
                  </div>
                </div>
              )}
              {period === "monthly" && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Month</Label>
                  <Input
                    type="month"
                    className="w-48"
                    value={month}
                    max={thisMonth}
                    onChange={e => setMonth(e.target.value || thisMonth)}
                  />
                </div>
              )}
              {period === "yearly" && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Year</Label>
                  <Select value={year} onValueChange={setYear}>
                    <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {yearOptions.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 rounded-md border text-sm font-medium text-slate-600">
                <Users className="h-4 w-4 text-[#0D7C8F]" />
                {staffLoading ? "Loading..." : `${staffList.length} Active Staff Members`}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="ml-auto gap-2" disabled={cardsLoading}>
                    <Download className="h-4 w-4" /> Download Report <ChevronDown className="h-3.5 w-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem className="gap-2" onClick={downloadCsv}>
                    <FileDown className="h-4 w-4" /> Excel (CSV) — {period === "daily" ? selectedDate : range?.label}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="gap-2" onClick={() => setRegisterOpen(true)}>
                    <FileText className="h-4 w-4" /> Monthly Register (PDF / CSV) — {monthLabel(period === "monthly" ? month : period === "daily" ? selectedDate.slice(0, 7) : thisMonth)}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <StaffMonthlyReportDialog
                open={registerOpen}
                onOpenChange={setRegisterOpen}
                initialMonth={period === "monthly" ? month : period === "daily" ? selectedDate.slice(0, 7) : thisMonth}
              />
            </div>
          </CardContent>
        </Card>

        {/* Summary Cards */}
        {period !== "daily" && (
          <p className="text-xs text-muted-foreground -mb-3">
            {range?.label}: totals of saved attendance (staff-days) · Attendance {cardCounts.pct}%
          </p>
        )}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { label: period === "daily" ? "Total" : "Total Staff", value: cardCounts.total,   color: "text-[#1E2A4A]", bg: "bg-blue-100",  icon: Users        },
            { label: "Present",  value: cardCounts.present, color: "text-green-600", bg: "bg-green-100", icon: CheckCircle2 },
            { label: "Absent",   value: cardCounts.absent,  color: "text-red-500",   bg: "bg-red-100",   icon: XCircle      },
            { label: "Half-Day", value: cardCounts.halfDay, color: "text-blue-600",  bg: "bg-blue-100",  icon: Clock        },
            { label: "Leave",    value: cardCounts.leave,   color: "text-amber-600", bg: "bg-amber-100", icon: AlertCircle  },
          ].map(c => {
            const Icon = c.icon;
            return (
              <Card key={c.label} className="border-none shadow-sm">
                <CardContent className="p-3 flex items-center gap-2">
                  <div className={`h-8 w-8 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-4 w-4 ${c.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    {cardsLoading
                      ? <Skeleton className="h-6 w-10 mt-1" />
                      : <p className={`text-xl font-bold ${c.color}`}>{c.value}</p>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Monthly / Yearly: per-staff summary (marking stays on Daily) */}
        {period !== "daily" && (
          <Card className="border-none shadow-sm overflow-hidden">
            <CardHeader className="bg-white border-b py-3 px-6">
              <CardTitle className="text-base font-bold text-[#1E2A4A]">Staff Summary — {range?.label}</CardTitle>
              <p className="text-xs text-muted-foreground">To mark or edit attendance, choose Daily.</p>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="w-10 text-center">#</TableHead>
                    <TableHead>Staff Member</TableHead>
                    <TableHead className="w-28">Role</TableHead>
                    <TableHead className="text-center">Present</TableHead>
                    <TableHead className="text-center">Absent</TableHead>
                    <TableHead className="text-center">Half-Day</TableHead>
                    <TableHead className="text-center">Leave</TableHead>
                    <TableHead className="text-center">Days Marked</TableHead>
                    <TableHead className="text-center">Attendance %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cardsLoading ? (
                    [...Array(5)].map((_, i) => (
                      <TableRow key={i}><TableCell colSpan={9}><Skeleton className="h-6 w-full" /></TableCell></TableRow>
                    ))
                  ) : summaryRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                        No staff or saved attendance for {range?.label}.
                      </TableCell>
                    </TableRow>
                  ) : summaryRows.map((r, idx) => (
                    <TableRow key={r.id} className="hover:bg-slate-50/50">
                      <TableCell className="text-center text-xs text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell>
                        <p className="text-sm font-bold text-[#1E2A4A]">{r.name}</p>
                        <p className="text-[10px] text-muted-foreground font-mono">{r.staffId}</p>
                      </TableCell>
                      <TableCell>
                        {r.role && <Badge className={`text-xs ${ROLE_COLORS[r.role] ?? "bg-slate-100 text-slate-600"}`}>{r.role}</Badge>}
                      </TableCell>
                      <TableCell className="text-center font-semibold text-green-600">{r.present}</TableCell>
                      <TableCell className="text-center font-semibold text-red-500">{r.absent}</TableCell>
                      <TableCell className="text-center font-semibold text-blue-600">{r.halfDay}</TableCell>
                      <TableCell className="text-center font-semibold text-amber-600">{r.leave}</TableCell>
                      <TableCell className="text-center">{r.marked}</TableCell>
                      <TableCell className="text-center font-semibold text-[#0D7C8F]">{r.marked ? `${r.pct}%` : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="bg-slate-50 border-t px-6 py-3 flex gap-5 text-xs flex-wrap">
              <span>Present: <strong className="text-green-600">{rangeTotals.present}</strong></span>
              <span>Absent: <strong className="text-red-500">{rangeTotals.absent}</strong></span>
              <span>Half-Day: <strong className="text-blue-600">{rangeTotals.halfDay}</strong></span>
              <span>Leave: <strong className="text-amber-600">{rangeTotals.leave}</strong></span>
              <span className="font-semibold text-[#0D7C8F]">Attendance: {rangeTotals.pct}%</span>
            </div>
          </Card>
        )}

        {/* Attendance Sheet */}
        {period === "daily" && (
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-white border-b flex flex-row items-center justify-between py-3 px-6 flex-wrap gap-3">
            <div className="space-y-0.5">
              <CardTitle className="text-base font-bold text-[#1E2A4A]">
                Staff Registry — {new Date(selectedDate + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
              </CardTitle>
              <div className="flex items-center gap-2">
                {isAlreadyMarked ? (
                  <Badge className="bg-green-100 text-green-700 border-green-200 text-xs gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Records Saved
                  </Badge>
                ) : (
                  <Badge className="bg-amber-100 text-amber-700 border-amber-200 text-xs gap-1">
                    <Clock className="h-3 w-3" /> Not Yet Marked
                  </Badge>
                )}
              </div>
            </div>

            <div className="flex gap-2">
              {isMarking && (
                <>
                  <Button variant="outline" size="sm" className="text-green-600 border-green-200 hover:bg-green-50 hover:text-green-600 gap-1" onClick={() => handleBulkMark("Present")}>
                    <Check className="h-3.5 w-3.5" /> All Present
                  </Button>
                  <Button variant="outline" size="sm" className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-600 gap-1" onClick={() => handleBulkMark("Absent")}>
                    <X className="h-3.5 w-3.5" /> All Absent
                  </Button>
                </>
              )}
              {!isMarking && isAlreadyMarked && (
                <Button variant="outline" size="sm" className="gap-2" onClick={() => setIsMarking(true)}>
                  <Edit2 className="h-3.5 w-3.5" /> Edit Attendance
                </Button>
              )}
            </div>
          </CardHeader>

          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Staff Member</TableHead>
                <TableHead className="w-28">Role</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="w-56">Reason / Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-4 w-6 mx-auto" /></TableCell>
                    <TableCell><div className="flex items-center gap-2"><Skeleton className="h-9 w-9 rounded-full" /><Skeleton className="h-4 w-32" /></div></TableCell>
                    <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                    <TableCell><Skeleton className="h-8 w-full" /></TableCell>
                    <TableCell><Skeleton className="h-8 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : staffList.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                    No active staff found. Add staff first under HR → Staff Directory.
                  </TableCell>
                </TableRow>
              ) : staffList.map((staff, idx) => {
                const entry = attendanceMap[staff.id] ?? { status: "Present" as AttendanceStatus, notes: "" };
                const showReason = entry.status === "Absent" || entry.status === "Leave";
                return (
                  <TableRow key={staff.id} className={cn("hover:bg-slate-50/50", entry.status === "Absent" && "bg-red-50/20")}>
                    <TableCell className="text-center text-xs text-muted-foreground">{idx + 1}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Avatar className="h-9 w-9 border flex-shrink-0">
                          <AvatarFallback className="bg-[#1E2A4A]/10 text-[#1E2A4A] text-xs font-bold">
                            {getInitials(staff.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <p className="text-sm font-bold text-[#1E2A4A]">{staff.name}</p>
                          <p className="text-[10px] text-muted-foreground font-mono">{staff.staffId ?? staff.id}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge className={`text-xs ${ROLE_COLORS[staff.role] ?? "bg-slate-100 text-slate-600"}`}>
                        {staff.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-center gap-1">
                        {STATUS_OPTIONS.map(opt => (
                          <button
                            key={opt.value}
                            disabled={!isMarking}
                            onClick={() => updateStatus(staff.id, opt.value)}
                            className={cn(
                              "flex-1 py-1.5 rounded-md text-[11px] font-bold transition-all border",
                              entry.status === opt.value
                                ? opt.active
                                : `bg-white text-slate-400 border-slate-200 ${opt.border}`,
                              !isMarking && "cursor-default opacity-75",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Input
                        placeholder={showReason ? "Enter reason (required)..." : "Optional note..."}
                        className={cn(
                          "h-8 text-xs",
                          showReason
                            ? "bg-red-50/40 border-red-200 focus:border-red-300 placeholder:text-red-300"
                            : "border-transparent hover:border-slate-200 focus:border-slate-200",
                        )}
                        value={entry.notes}
                        onChange={e => updateNotes(staff.id, e.target.value)}
                        disabled={!isMarking}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {/* Footer */}
          <div className="bg-slate-50 border-t px-6 py-3 flex items-center justify-between flex-wrap gap-3">
            <div className="flex gap-5 text-xs">
              <span>Present: <strong className="text-green-600">{counts.present}</strong></span>
              <span>Absent: <strong className="text-red-500">{counts.absent}</strong></span>
              <span>Half-Day: <strong className="text-blue-600">{counts.halfDay}</strong></span>
              <span>Leave: <strong className="text-amber-600">{counts.leave}</strong></span>
              <span className="font-semibold text-[#0D7C8F]">Attendance: {attendancePct}%</span>
            </div>
            {isMarking && (
              <Button className="bg-[#0D7C8F] hover:bg-[#1E2A4A] gap-2" onClick={handleSubmit} disabled={saving || staffList.length === 0}>
                <Save className="h-4 w-4" /> {saving ? "Saving..." : "Save Attendance"}
              </Button>
            )}
          </div>
        </Card>
        )}
      </main>
    </div>
  );
}
