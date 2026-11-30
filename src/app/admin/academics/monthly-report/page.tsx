"use client";

import { BOARD_FILTER_OPTIONS } from "@/config/boards";
import { ALL_BOARDS } from "@/config/academics";
import { STANDARD_TIMETABLES, facultySlots, type StandardTimetableDoc } from "@/lib/standardTimetable";
import { useState, useMemo, useEffect, useCallback } from "react";
import { PrintDocument } from "@/components/reports/print-document";
import { Input } from "@/components/ui/input";
import { ReportFooter, ReportLetterhead, StatTile, GOLD, NAVY, TEAL } from "@/components/work-done/report-letterhead";
import Link from "next/link";
import {
  ChevronRight, Printer, Download, TrendingUp, Users, CheckCircle, AlertCircle,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { db } from "@/config/firebase";
import { collection, query, where, getDocs } from "firebase/firestore";
import { toast } from "@/hooks/use-toast";
import { classNumberOf } from "@/config/academics";
import { StudentReportDownloads } from "@/components/reports/student-report-downloads";
import { buildStudentReport, reportPeriodRange, type ReportPeriod } from "@/lib/studentReport";
import { subjectWise, staffWise, type PerfSlot, type PerfStaff } from "@/lib/performanceReport";
import { SubjectPerformanceTable, StaffPerformanceTable } from "@/components/reports/performance-tables";
import { useAuth } from "@/lib/auth-context";
import { findStaffByEmail } from "@/lib/teacherSetup";
import { cn } from "@/lib/utils";
import { useSettings } from "@/context/SettingsContext";

type View = "students" | "subjects" | "staff";
const VIEWS: { key: View; label: string }[] = [
  { key: "students", label: "Student-wise" },
  { key: "subjects", label: "Subject-wise" },
  { key: "staff",    label: "Staff-wise" },
];

// ─── Types ────────────────────────────────────────────────────────────────────

interface StudentDoc {
  id: string;
  name: string;
  rollNo?: string;
  applicationNo?: string;
  appNo?: string;
  class: string;
  board: string;
  mode?: string;
  status: string;
  branchId: string;
}

interface ClassDoc {
  id: string;
  name: string;
  board: string;
  branchId: string;
}

interface AttendanceDoc {
  studentId: string;
  date: string;
  status: string;
  classId?: string;
}

interface MarkDoc {
  studentId: string;
  subject: string;
  marksObtained: number;
  maxMarks: number;
  date: string;
  status?: string;
  /** Pass mark of the exam (saved by Mark Entry) */
  passMarks?: number;
  /** The exam / test this mark belongs to, e.g. "Monthly Test". */
  testName?: string;
}

interface StudentMonthlyRecord {
  id: string;
  name: string;
  rollNo: string;
  class: string;
  board: string;
  subjects: { name: string; marks: number; maxMarks: number }[];
  attendanceDays: number;
  totalWorkingDays: number;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const YEARS = ["2026", "2025", "2024"];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getAvgMarks(subjects: StudentMonthlyRecord["subjects"]): number {
  if (!subjects.length) return 0;
  const total = subjects.reduce((s, sub) => s + sub.marks, 0);
  const max   = subjects.reduce((s, sub) => s + sub.maxMarks, 0);
  return max > 0 ? Math.round((total / max) * 100) : 0;
}

function getAttendancePct(record: StudentMonthlyRecord): number {
  if (!record.totalWorkingDays) return 0;
  return Math.round((record.attendanceDays / record.totalWorkingDays) * 100);
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function MonthlyReportPage() {
  const { currentBranch } = useBranch();
  const { settings } = useSettings();

  const currentMonth = MONTHS[new Date().getMonth()];
  const currentYear  = String(new Date().getFullYear());

  const [filters, setFilters] = useState({
    /** daily (one date) · monthly · quarterly (3 months ending with the chosen month) · yearly (Jan – Dec) */
    period: "monthly" as ReportPeriod,
    /** The date of a daily report, YYYY-MM-DD */
    day: (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })(),
    month: currentMonth,
    year:  currentYear,
    class: "All",
    board: "All",
    exam:  "All",
  });

  const { data: students, loading: studentsLoading } = useFirestoreCollection<StudentDoc>("students", currentBranch);
  const { data: classes }                            = useFirestoreCollection<ClassDoc>("classes", currentBranch);
  const { data: timetable }                          = useFirestoreCollection<PerfSlot & { id: string }>("timetable", currentBranch);
  // Faculty set on the Standard Timetables (class charts + Class 10 batch charts).
  const { data: stdCharts }                          = useFirestoreCollection<StandardTimetableDoc>(STANDARD_TIMETABLES, currentBranch);
  const { data: staff }                              = useFirestoreCollection<PerfStaff & { email?: string }>("staff", currentBranch);
  const { user } = useAuth();
  // Student-wise is the "Parent Report Cards" list at the top; the tabs below are Subject-wise and Staff-wise.
  const [view, setView] = useState<View>("subjects");

  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceDoc[]>([]);
  const [markRecords,       setMarkRecords]       = useState<MarkDoc[]>([]);
  const [prevMarkRecords,   setPrevMarkRecords]   = useState<MarkDoc[]>([]);

  const range = useMemo(
    () => reportPeriodRange(filters.period, MONTHS.indexOf(filters.month), parseInt(filters.year, 10), filters.day),
    [filters.month, filters.year, filters.period, filters.day],
  );
  const isQuarterly = filters.period === "quarterly";
  const reportTitle = { daily: "Daily Academic Report", monthly: "Monthly Academic Report", quarterly: "Quarterly Progress Report", yearly: "Yearly Academic Report" }[filters.period];
  const [dataLoading,       setDataLoading]       = useState(false);

  // Fetch attendance + marks whenever month, year, or branch changes.
  // Query by branchId only (single-field index, no composite needed) and filter dates client-side.
  useEffect(() => {
    if (!currentBranch) return;
    const { start, end, prevStart, prevEnd } = range;
    setDataLoading(true);

    const attQ  = query(collection(db, "studentAttendance"), where("branchId", "==", currentBranch));
    const markQ = query(collection(db, "marks"),             where("branchId", "==", currentBranch));

    Promise.all([getDocs(attQ), getDocs(markQ)])
      .then(([attSnap, markSnap]) => {
        setAttendanceRecords(
          attSnap.docs
            .map(d => d.data() as AttendanceDoc)
            .filter(a => a.date >= start && a.date <= end)
        );
        const allMarks = markSnap.docs.map(d => d.data() as MarkDoc);
        setMarkRecords(allMarks.filter(m => m.date >= start && m.date <= end));
        // The period before, for each subject's trend (improved / declined).
        setPrevMarkRecords(allMarks.filter(m => m.date >= prevStart && m.date <= prevEnd));
      })
      .catch(err => console.error("[MonthlyReport] fetch error:", err))
      .finally(() => setDataLoading(false));
  }, [range, currentBranch]);

  // Total working days = distinct dates that have any attendance record for the branch/month
  const totalWorkingDays = useMemo(() => {
    const dates = new Set(attendanceRecords.map(a => a.date));
    return dates.size || 0;
  }, [attendanceRecords]);

  // Class list for filter dropdown
  const classOptions = useMemo(() => {
    const names = Array.from(new Set(classes.map(c => c.name))).sort();
    return ["All", ...names];
  }, [classes]);

  // Exams (tests) that have marks this month, for the Exam filter.
  const examOptions = useMemo(() => {
    const names = new Set(markRecords.map(m => (m.testName ?? "").trim()).filter(Boolean));
    return ["All", ...[...names].sort()];
  }, [markRecords]);
  useEffect(() => {
    if (!examOptions.includes(filters.exam)) setFilters(f => ({ ...f, exam: "All" }));
  }, [examOptions, filters.exam]);

  // The month's marks for the chosen exam.
  const examMarks = useMemo(
    () => filters.exam === "All" ? markRecords : markRecords.filter(m => (m.testName ?? "").trim() === filters.exam),
    [markRecords, filters.exam],
  );

  // Students matching the filters. Classes are named "Class 10" while students
  // store "10", so compare the class numbers.
  const filteredStudents = useMemo(() => students
    .filter(s => s.status === "Active" || s.status === "active")
    .filter(s => filters.class === "All" || classNumberOf(s.class) === classNumberOf(filters.class))
    .filter(s => filters.board === "All" || s.board === filters.board),
  [students, filters.class, filters.board]);

  const data = useMemo<StudentMonthlyRecord[]>(() => {
    return filteredStudents
      .map(student => {
        // Attendance
        const stuAtt = attendanceRecords.filter(a => a.studentId === student.id);
        const presentDays = stuAtt.filter(
          a => a.status === "Present" || a.status === "Half-Day"
        ).length;

        // Marks — group by subject, average if multiple tests
        const stuMarks = examMarks.filter(
          m => m.studentId === student.id && m.status !== "Absent"
        );
        const subjectMap = new Map<string, { total: number; maxTotal: number; count: number }>();
        stuMarks.forEach(m => {
          const existing = subjectMap.get(m.subject);
          if (existing) {
            existing.total    += m.marksObtained;
            existing.maxTotal += m.maxMarks;
            existing.count    += 1;
          } else {
            subjectMap.set(m.subject, { total: m.marksObtained, maxTotal: m.maxMarks, count: 1 });
          }
        });
        const subjects = Array.from(subjectMap.entries()).map(([name, d]) => ({
          name,
          marks:    Math.round(d.total / d.count),
          maxMarks: Math.round(d.maxTotal / d.count),
        }));

        return {
          id:               student.id,
          name:             student.name,
          rollNo:           student.rollNo ?? student.applicationNo ?? "—",
          class:            student.class,
          board:            student.board,
          subjects,
          attendanceDays:   presentDays,
          totalWorkingDays,
        };
      });
  }, [filteredStudents, attendanceRecords, examMarks, totalWorkingDays]);

  // Improved / declined subjects per student — the same calculation as the report card.
  const progressBySid = useMemo(() => {
    const map = new Map<string, { improved: string[]; declined: string[] }>();
    filteredStudents.forEach(s => {
      const r = buildStudentReport(s, examMarks, attendanceRecords, totalWorkingDays,
        { month: range.label, year: range.year, exam: filters.exam }, prevMarkRecords);
      map.set(s.id, { improved: r.improved, declined: r.declined });
    });
    return map;
  }, [filteredStudents, examMarks, attendanceRecords, totalWorkingDays, range.label, range.year, filters.exam, prevMarkRecords]);

  // Subject-wise: class + board + subject, for the filtered students.
  const subjectRows = useMemo(
    () => subjectWise(examMarks, prevMarkRecords, filteredStudents),
    [examMarks, prevMarkRecords, filteredStudents],
  );
  // Staff-wise: who teaches what comes from the Faculty on the Standard Timetables
  // (and the weekly Class Timetable, if used), limited to the Class/Board filters.
  // Classes 1–5 charts are "All Boards", so they show under any board filter.
  // A teacher sees only their own row.
  const staffRows = useMemo(() => {
    const inFilter = (cn: string, board: string) =>
      (filters.class === "All" || cn === classNumberOf(filters.class))
      && (filters.board === "All" || board === filters.board || board === ALL_BOARDS);
    const me = user?.role === "teacher" ? findStaffByEmail(staff, user.email) : null;
    const std = facultySlots(stdCharts);
    return staffWise(subjectRows, [...timetable, ...std.slots], [...classes, ...std.batches], staff, g => inFilter(g.classNumber, g.board))
      .filter(t => user?.role !== "teacher" || t.teacherId === me?.id);
  }, [subjectRows, timetable, stdCharts, classes, staff, filters.class, filters.board, user]);

  // Summary stats
  const totalStudents  = data.length;
  const avgMarks       = totalStudents ? Math.round(data.reduce((s, r) => s + getAvgMarks(r.subjects), 0) / totalStudents) : 0;
  const avgAttendance  = totalStudents ? Math.round(data.reduce((s, r) => s + getAttendancePct(r), 0) / totalStudents) : 0;
  const passCount      = data.filter(r => r.subjects.length > 0 && getAvgMarks(r.subjects) >= 50).length;
  const failCount      = data.filter(r => r.subjects.length > 0 && getAvgMarks(r.subjects) < 50).length;

  const loading = studentsLoading || dataLoading;

  const downloadCsv = (rows: (string | number)[][], name: string) => {
    const esc = (v: string | number) => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const blob = new Blob([rows.map(r => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}-${range.label.replace(/[^\w]+/g, "-")}-${range.year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExport = (which: View = view) => {
    if (which === "subjects") {
      downloadCsv([
        ["Class", "Board", "Subject", "Students", "Average %", "Highest %", "Highest Student", "Lowest %", "Lowest Student", "Pass %", "Passed"],
        ...subjectRows.map(r => [r.classNumber, r.board, r.subject, r.students, r.avgPct, r.highest.pct, r.highest.name, r.lowest.pct, r.lowest.name, r.passPct, r.passed]),
      ], "subject-performance");
      toast({ title: "Exported", description: `${subjectRows.length} subject rows exported as CSV.` });
      return;
    }
    if (which === "staff") {
      downloadCsv([
        ["Teacher", "Subject", "Class", "Board", "Students", "Average %", "Pass %", "Shared With"],
        ...staffRows.flatMap(t => [
          [t.teacherName, "ALL", "", "", t.students, t.avgPct ?? "", t.passPct ?? "", ""],
          ...t.groups.map(g => [t.teacherName, g.subject, g.classNumber, g.board, g.row?.students ?? "", g.row?.avgPct ?? "", g.row?.passPct ?? "", g.sharedWith.join("; ")]),
        ]),
      ], "staff-performance");
      toast({ title: "Exported", description: `${staffRows.length} teachers exported as CSV.` });
      return;
    }
    const headers = ["Roll No", "Student Name", "Class", "Board", "Subjects & Marks", "Avg %", "Attendance Days", "Total Working Days", "Attendance %", "Result", "Improved", "Needs Attention"];
    const rows = data.map(r => {
      const avg     = getAvgMarks(r.subjects);
      const attPct  = getAttendancePct(r);
      const passed  = r.subjects.length > 0 && avg >= 50;
      const subjectStr = r.subjects.map(s => `${s.name}:${s.marks}/${s.maxMarks}`).join("; ");
      return [
        r.rollNo, r.name, r.class, r.board,
        `"${subjectStr}"`,
        r.subjects.length > 0 ? `${avg}%` : "—",
        r.attendanceDays, r.totalWorkingDays,
        r.totalWorkingDays > 0 ? `${attPct}%` : "—",
        r.subjects.length > 0 ? (passed ? "Pass" : "Fail") : "Pending",
        `"${(progressBySid.get(r.id)?.improved ?? []).join("; ")}"`,
        `"${(progressBySid.get(r.id)?.declined ?? []).join("; ")}"`,
      ];
    });
    const csv = [headers, ...rows].map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filters.period}-report-${range.label.replace(/[^\w]+/g, "-")}-${range.year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Exported", description: `${data.length} records exported as CSV.` });
  };

  // Print: a separate, clean document for the selected view (not the screen).
  const [printing, setPrinting] = useState<View | null>(null);   // which list is being printed
  const stopPrinting = useCallback(() => setPrinting(null), []);
  const classLbl = (cn: string, board: string) => `${cn ? `Class ${cn}` : "—"}${board ? ` · ${board}` : ""}`;

  const printDoc = printing && (
    <PrintDocument onDone={stopPrinting} orientation="portrait" footer={<ReportFooter />}>
      <div className="keep">
        <ReportLetterhead
          title={reportTitle}
          subtitle={`${VIEWS.find(v => v.key === printing)!.label} report`}
          meta={[
            { label: "Period", value: `${range.label} ${range.year}` },
            { label: "Class", value: filters.class === "All" ? "All Classes" : filters.class },
            { label: "Board", value: filters.board === "All" ? "All Boards" : filters.board },
            ...(filters.exam !== "All" ? [{ label: "Exam", value: filters.exam }] : []),
            { label: "Printed on", value: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) },
          ]}
        />
      </div>
      <div className="keep" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, margin: "12px 0" }}>
        <StatTile label="Total Students" value={totalStudents} accent={NAVY} />
        <StatTile label="Avg. Marks" value={`${avgMarks}%`} accent={TEAL} />
        <StatTile label="Avg. Attendance" value={`${avgAttendance}%`} accent="#059669" />
        <StatTile label="Pass / Fail" value={`${passCount} / ${failCount}`} accent={GOLD} />
      </div>

      {printing === "students" && (
        <table className="pd-table">
          <thead><tr>
            <th>#</th><th>Roll</th><th>Student</th><th>Class</th><th>Subjects &amp; Marks</th>
            <th className="center nowrap">Avg %</th><th className="center">Attendance</th><th className="center">Result</th><th>Progress</th>
          </tr></thead>
          <tbody>
            {data.length === 0 ? (
              <tr><td colSpan={9} className="center pd-muted" style={{ padding: 16 }}>No students for the selected filters.</td></tr>
            ) : data.map((r, i) => {
              const has = r.subjects.length > 0;
              const avg = getAvgMarks(r.subjects);
              const pr = progressBySid.get(r.id);
              return (
                <tr key={r.id}>
                  <td className="pd-muted">{i + 1}</td>
                  <td className="nowrap">{r.rollNo || "—"}</td>
                  <td className="strong">{r.name}</td>
                  <td className="nowrap">{r.class || "—"}{r.board ? <span className="sub">{r.board}</span> : null}</td>
                  <td>{has ? r.subjects.map(s => `${s.name} ${s.marks}/${s.maxMarks}`).join(" · ") : <span className="pd-muted">No marks recorded</span>}</td>
                  <td className="center strong">{has ? `${avg}%` : "—"}</td>
                  <td className="center nowrap">
                    {r.totalWorkingDays > 0 ? <>{getAttendancePct(r)}%<span className="sub">{r.attendanceDays}/{r.totalWorkingDays} days</span></> : "—"}
                  </td>
                  <td className="center">
                    {!has ? <span className="pd-muted">Pending</span>
                      : avg >= 50 ? <span className="pd-pill" style={{ background: "#dcfce7", color: "#15803d" }}>Pass</span>
                      : <span className="pd-pill" style={{ background: "#fee2e2", color: "#b91c1c" }}>Fail</span>}
                  </td>
                  <td>
                    {pr?.improved.length ? <span className="pd-up nowrap">▲ {pr.improved.join(", ")}</span> : null}
                    {pr?.improved.length && pr?.declined.length ? <br /> : null}
                    {pr?.declined.length ? <span className="pd-down nowrap">▼ {pr.declined.join(", ")}</span> : null}
                    {!pr?.improved.length && !pr?.declined.length ? <span className="pd-muted">—</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {printing === "subjects" && (
        <table className="pd-table">
          <thead><tr>
            <th>Class</th><th>Subject</th><th className="center">Students</th><th className="center">Average</th>
            <th>Highest</th><th>Lowest</th><th className="center">Pass %</th>
          </tr></thead>
          <tbody>
            {subjectRows.length === 0 ? (
              <tr><td colSpan={7} className="center pd-muted" style={{ padding: 16 }}>No marks recorded for the selected filters.</td></tr>
            ) : subjectRows.map(r => (
              <tr key={r.key}>
                <td className="nowrap">{classLbl(r.classNumber, r.board)}</td>
                <td className="strong">{r.subject}</td>
                <td className="center">{r.students}</td>
                <td className="center strong">{r.avgPct}%</td>
                <td><b>{r.highest.pct}%</b> <span className="pd-muted">{r.highest.name}</span></td>
                <td><b>{r.lowest.pct}%</b> <span className="pd-muted">{r.lowest.name}</span></td>
                <td className="center"><b>{r.passPct}%</b><span className="sub">{r.passed}/{r.students}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {printing === "staff" && (
        <table className="pd-table">
          <thead><tr>
            <th>Teacher</th><th>Subjects &amp; Classes</th><th className="center">Students</th>
            <th className="center">Average</th><th className="center">Pass %</th>
          </tr></thead>
          <tbody>
            {staffRows.length === 0 ? (
              <tr><td colSpan={5} className="center pd-muted" style={{ padding: 16 }}>No teachers on the Class Timetable for these filters.</td></tr>
            ) : staffRows.map(t => (
              <tr key={t.teacherId}>
                <td className="strong nowrap">{t.teacherName}</td>
                <td>{t.groups.map(g => `${g.subject} (${classLbl(g.classNumber, g.board)})`).join(" · ")}</td>
                <td className="center">{t.students || "—"}</td>
                <td className="center strong">{t.avgPct !== null ? `${t.avgPct}%` : <span className="pd-muted">No marks</span>}</td>
                <td className="center">{t.passPct !== null ? `${t.passPct}%` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

    </PrintDocument>
  );

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      {printDoc}
      <div className="print-hide"><SharedHeader title="Monthly Report" /></div>

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">
        {/* Breadcrumb */}
        <div className="print-hide flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/academics" className="hover:text-[#0D7C8F]">Academics</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Monthly Report</span>
        </div>

        <div className="print-hide flex items-center justify-between flex-wrap gap-3">
          <h2 className="text-2xl font-bold text-[#1E2A4A]">{reportTitle}</h2>
        </div>

        {/* Summary Cards */}
        <div className="print-hide">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total Students",  value: totalStudents,                       icon: Users,        bg: "bg-blue-100",   ic: "text-blue-600"   },
            { label: "Avg. Marks",       value: `${avgMarks}%`,                      icon: TrendingUp,   bg: "bg-emerald-100",ic: "text-emerald-600"},
            { label: "Avg. Attendance",  value: `${avgAttendance}%`,                 icon: CheckCircle,  bg: "bg-teal-100",   ic: "text-teal-600"   },
            { label: "Pass / Fail",      value: `${passCount} / ${failCount}`,       icon: AlertCircle,  bg: "bg-amber-100",  ic: "text-amber-600"  },
          ].map(c => {
            const Icon = c.icon;
            return (
              <Card key={c.label} className="border-none shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`h-10 w-10 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-5 w-5 ${c.ic}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    <p className="text-2xl font-bold text-[#1E2A4A]">{loading ? "—" : c.value}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
        </div>

        {/* Filters */}
        <Card className="print-hide border-none shadow-sm">
          <CardContent className="p-4">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Period</Label>
                <Select value={filters.period} onValueChange={v => setFilters(f => ({ ...f, period: v as ReportPeriod }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily">Daily (one date)</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="quarterly">Quarterly (3 months)</SelectItem>
                    <SelectItem value="yearly">Yearly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {filters.period === "daily" ? (
                <div className="space-y-1 col-span-2">
                  <Label className="text-xs text-muted-foreground">Date</Label>
                  <Input type="date" value={filters.day} onChange={e => e.target.value && setFilters(f => ({ ...f, day: e.target.value }))} />
                </div>
              ) : (<>
                {filters.period !== "yearly" ? (
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">{isQuarterly ? "Ending Month" : "Month"}</Label>
                    <Select value={filters.month} onValueChange={v => setFilters(f => ({ ...f, month: v }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{MONTHS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                ) : <div className="hidden md:block" />}
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Year</Label>
                  <Select value={filters.year} onValueChange={v => setFilters(f => ({ ...f, year: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{YEARS.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </>)}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Class</Label>
                <Select value={filters.class} onValueChange={v => setFilters(f => ({ ...f, class: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{classOptions.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Board</Label>
                <Select value={filters.board} onValueChange={v => setFilters(f => ({ ...f, board: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{BOARD_FILTER_OPTIONS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Exam</Label>
                <Select value={filters.exam} onValueChange={v => setFilters(f => ({ ...f, exam: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{examOptions.map(e => <SelectItem key={e} value={e}>{e === "All" ? "All Exams" : e}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Individual + bulk student report download (PDF / JPEG) */}
        <StudentReportDownloads
          students={filteredStudents}
          marks={examMarks}
          attendance={attendanceRecords}
          workingDays={totalWorkingDays}
          month={range.label}
          year={range.year}
          title={reportTitle.toUpperCase()}
          previousMarks={prevMarkRecords}
          exam={filters.exam === "All" ? "All Exams" : filters.exam}
          scopeLabel={filters.class === "All" ? "All Classes" : `Class ${classNumberOf(filters.class) || filters.class}`}
          loading={loading}
          actions={<>
            <Button variant="outline" size="sm" className="gap-2" onClick={() => setPrinting("students")} disabled={loading || !!printing || data.length === 0}>
              <Printer className="h-4 w-4" /> Print List
            </Button>
            <Button variant="outline" size="sm" className="gap-2" onClick={() => handleExport("students")} disabled={loading || data.length === 0}>
              <Download className="h-4 w-4" /> Excel
            </Button>
          </>}
        />

        {/* ── Printable region ── */}
        <div className="print-area space-y-6">

        {/* Print-only title */}
        <div className="print-only-block text-center mb-4">
          {/* Centre logo (it carries the centre name) and address */}
          <img src="/Logo-bcc.webp" alt="Bharath Coaching Centre" className="h-16 w-auto mx-auto mb-1 object-contain" />
          {settings.address && <p className="text-xs text-muted-foreground mb-2">{settings.address}</p>}
          <h1 className="text-xl font-bold text-[#1E2A4A]">{reportTitle}</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {range.label} {range.year}
            {filters.class !== "All" && ` · ${filters.class}`}
            {filters.board !== "All" && ` · ${filters.board}`}
          </p>
        </div>

        {/* Summary cards (printed copy — the on-screen ones are at the top) */}
        <div className="print-only-block">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total Students",  value: totalStudents,                       icon: Users,        bg: "bg-blue-100",   ic: "text-blue-600"   },
            { label: "Avg. Marks",       value: `${avgMarks}%`,                      icon: TrendingUp,   bg: "bg-emerald-100",ic: "text-emerald-600"},
            { label: "Avg. Attendance",  value: `${avgAttendance}%`,                 icon: CheckCircle,  bg: "bg-teal-100",   ic: "text-teal-600"   },
            { label: "Pass / Fail",      value: `${passCount} / ${failCount}`,       icon: AlertCircle,  bg: "bg-amber-100",  ic: "text-amber-600"  },
          ].map(c => {
            const Icon = c.icon;
            return (
              <Card key={c.label} className="border-none shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`h-10 w-10 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-5 w-5 ${c.ic}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    <p className="text-2xl font-bold text-[#1E2A4A]">{loading ? "—" : c.value}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
        </div>

        {/* Period label — screen only (print title already has this) */}
        <div className="print-hide text-sm font-medium text-muted-foreground">
          Showing report for <span className="text-foreground font-semibold">{range.label} {range.year}</span>
          {isQuarterly && <> (3 months; trends compared with the 3 months before)</>}
          {filters.period === "yearly" && <> (whole year; trends compared with the year before)</>}
          {filters.period === "daily" && <> (one day; trends compared with the day before)</>}
          {filters.class !== "All" && <> · {filters.class}</>}
          {filters.board !== "All" && <> · {filters.board}</>}
        </div>

        {/* Subject-wise / Staff-wise (Student-wise is the report-card list above) */}
        <div className="print-hide flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border bg-white p-1 shadow-sm">
            {VIEWS.filter(v => v.key !== "students").map(v => (
              <button key={v.key} type="button" onClick={() => setView(v.key)}
                className={cn("px-4 py-1.5 text-sm font-medium rounded-md transition-colors",
                  view === v.key ? "bg-[#1E2A4A] text-white" : "text-slate-600 hover:bg-slate-100")}>
                {v.label}
              </button>
            ))}
          </div>
          {/* Downloads the table below — whichever view is selected */}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="gap-2" onClick={() => setPrinting(view)} disabled={loading || !!printing}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button size="sm" className="gap-2 bg-[#0D7C8F] hover:bg-[#1E2A4A]" onClick={() => handleExport()} disabled={loading || (view === "subjects" ? subjectRows.length : staffRows.length) === 0}>
              <Download className="h-4 w-4" /> Download {VIEWS.find(v => v.key === view)!.label} Data (Excel)
            </Button>
          </div>
        </div>

        {view === "subjects" && <SubjectPerformanceTable rows={subjectRows} loading={loading} />}
        {view === "staff" && (
          <StaffPerformanceTable rows={staffRows} loading={loading}
            emptyText={user?.role === "teacher" ? "You are not set as Faculty on any Standard Timetable period for these filters." : undefined} />
        )}

        </div>{/* end print-area */}
      </main>
    </div>
  );
}
