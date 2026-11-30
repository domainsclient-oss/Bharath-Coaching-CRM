"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Laptop, Download, CheckCircle, FileText, BookOpen, BarChart2, XCircle, ThumbsUp } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { BackToReports } from "@/components/reports/back-to-reports";
import { PeriodFilter, usePeriod } from "@/components/reports/period-filter";
import { examStatus, passedOnline, ONLINE_PASS_PCT, TEST_RESULTS, type TestResultDoc } from "@/lib/onlineExam";

interface SubjectDoc {
  id: string;
  name: string;
  branchId: string;
}

interface ClassDoc {
  id: string;
  name: string;
  branchId: string;
}

interface OnlineExam {
  id: string;
  title: string;
  subject: string;
  class: string;
  dateTime: string;
  durationMins: number;
  totalMarks: number;
  questionIds: string[];
  /** Saved Draft / Published; Live and Completed come from the clock (examStatus). */
  status: string;
  instructions?: string;
  branchId: string;
}

const STATUS_COLOR: Record<string, string> = {
  Published: "bg-green-100 text-green-700",
  Live:      "bg-red-100 text-red-700",
  Completed: "bg-blue-100 text-blue-700",
  Draft:     "bg-amber-100 text-amber-700",
};
/** "Published" is shown as Upcoming (published, not started yet). */
const statusLabel = (st: string) => (st === "Published" ? "Upcoming" : st);

export default function OnlineExamsReportPage() {
  const { currentBranch } = useBranch();

  const { data: rawExams, loading } = useFirestoreCollection<OnlineExam>(
    "onlineExams", currentBranch, { orderByField: "createdAt", orderByDir: "desc" }
  );
  // Live / Completed from each exam's start time and duration.
  const exams = useMemo(() => {
    const now = new Date();
    return rawExams.map(e => ({ ...e, status: examStatus(e, now) as string }));
  }, [rawExams]);
  // Students' submitted results (written when a student finishes a test).
  const { data: results } = useFirestoreCollection<TestResultDoc>(TEST_RESULTS, currentBranch);
  const resultsByExam = useMemo(() => {
    const map = new Map<string, { attempts: number; pctSum: number; passed: number }>();
    results.forEach(r => {
      const m = map.get(r.examId) ?? { attempts: 0, pctSum: 0, passed: 0 };
      m.attempts++;
      m.pctSum += Number(r.percentage) || 0;
      if (passedOnline(r.percentage)) m.passed++;
      map.set(r.examId, m);
    });
    return map;
  }, [results]);
  const avgOf = (examId: string) => {
    const m = resultsByExam.get(examId);
    return m && m.attempts ? Math.round(m.pctSum / m.attempts) : null;
  };
  const { data: allSubjects } = useFirestoreCollection<SubjectDoc>("subjects", currentBranch);
  const { data: allClasses  } = useFirestoreCollection<ClassDoc>("classes",  currentBranch);

  const [subjectF, setSubjectF] = useState("All");
  const [classF,   setClassF]   = useState("All");
  const [statusF,  setStatusF]  = useState("All");

  // Year + Month filter on each exam's date & time (attempts stay tied to their exam).
  const examDates = useMemo(() => exams.map(e => e.dateTime), [exams]);
  const period = usePeriod(examDates);
  const periodExams = useMemo(() => exams.filter(e => period.match(e.dateTime)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exams, period.year, period.month]);

  // Merge subjects from Firestore subjects collection + any found in exam records
  const subjects = useMemo(() => {
    const fromCollection = allSubjects.map(s => s.name).filter(Boolean);
    const fromExams      = exams.map(e => e.subject).filter(Boolean);
    const merged         = Array.from(new Set([...fromCollection, ...fromExams])).sort();
    return ["All", ...merged];
  }, [allSubjects, exams]);

  // Merge classes from Firestore classes collection + any found in exam records
  // Classes stored as "Class 6", "Class 7" — strip prefix for value, show full for label
  const classes = useMemo(() => {
    const fromCollection = allClasses.map(c => {
      const n = (c.name ?? "").trim();
      return n.toLowerCase().startsWith("class ") ? n.slice(6).trim() : n;
    }).filter(Boolean);
    const fromExams = exams.map(e => e.class).filter(Boolean);
    const merged    = Array.from(new Set([...fromCollection, ...fromExams])).sort((a, b) => {
      const na = parseInt(a, 10), nb = parseInt(b, 10);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return a.localeCompare(b);
    });
    return ["All", ...merged];
  }, [allClasses, exams]);

  const filtered = useMemo(() =>
    periodExams.filter(e =>
      (subjectF === "All" || e.subject === subjectF) &&
      (classF   === "All" || e.class   === classF)   &&
      (statusF  === "All" || e.status  === statusF)
    ), [periodExams, subjectF, classF, statusF]);

  const kpi = useMemo(() => {
    const ids = new Set(periodExams.map(e => e.id));
    const own = results.filter(r => ids.has(r.examId));
    return {
      total:     periodExams.length,
      upcoming:  periodExams.filter(e => e.status === "Published" || e.status === "Live").length,
      completed: periodExams.filter(e => e.status === "Completed").length,
      draft:     periodExams.filter(e => e.status === "Draft").length,
      totalQs:   periodExams.reduce((s, e) => s + (e.questionIds?.length ?? 0), 0),
      attempts:  own.length,
      passed:    own.filter(r => passedOnline(r.percentage)).length,
      failed:    own.filter(r => !passedOnline(r.percentage)).length,
      avgPct:    own.length ? Math.round(own.reduce((s, r) => s + (Number(r.percentage) || 0), 0) / own.length) : null,
    };
  }, [periodExams, results]);

  // Students who failed (below the pass mark) in the exams of the chosen period.
  const examById = useMemo(() => new Map(exams.map(e => [e.id, e])), [exams]);
  const failedList = useMemo(() => {
    const ids = new Set(periodExams.map(e => e.id));
    return results
      .filter(r => ids.has(r.examId) && !passedOnline(r.percentage))
      .sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""));
  }, [periodExams, results]);
  const failedPage = usePaged(failedList);

  const exportFailed = () => {
    const headers = ["#", "Student", "Class", "Exam", "Subject", "Exam Date", "Score", "Total", "%", "Submitted"];
    const rows = failedList.map((r, i) => {
      const e = examById.get(r.examId);
      return [i + 1, `"${r.studentName ?? ""}"`, `"${r.className ?? e?.class ?? ""}"`, `"${r.examTitle ?? e?.title ?? ""}"`,
        `"${e?.subject ?? ""}"`, e?.dateTime ? `"${new Date(e.dateTime).toLocaleDateString("en-IN")}"` : "—",
        r.score ?? 0, r.totalMarks ?? e?.totalMarks ?? "", `${Math.round(Number(r.percentage) || 0)}%`,
        r.submittedAt ? `"${new Date(r.submittedAt).toLocaleString("en-IN")}"` : "—"];
    });
    const csv = [headers, ...rows].map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `online-exams-failed-${period.fileTag}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Failed List Exported", description: `${failedList.length} record${failedList.length !== 1 ? "s" : ""} exported.` });
  };
  const scrollToFailed = () => document.getElementById("failed-list")?.scrollIntoView({ behavior: "smooth", block: "start" });

  // Subject-wise breakdown
  const subjectBreakdown = useMemo(() => {
    const map: Record<string, { total: number; published: number; totalMarks: number }> = {};
    periodExams.forEach(e => {
      const sub = e.subject ?? "Unknown";
      if (!map[sub]) map[sub] = { total: 0, published: 0, totalMarks: 0 };
      map[sub].total++;
      if (e.status !== "Draft") map[sub].published++;
      map[sub].totalMarks += e.totalMarks ?? 0;
    });
    return Object.entries(map).sort((a, b) => b[1].total - a[1].total);
  }, [periodExams]);

  const handleExport = () => {
    const headers = ["#", "Title", "Subject", "Class", "Date & Time", "Duration (min)", "Total Marks", "Questions", "Status", "Attempts", "Avg Score %"];
    const rows = filtered.map((e, i) => [
      i + 1,
      `"${e.title}"`,
      e.subject,
      `Class ${e.class}`,
      e.dateTime,
      e.durationMins,
      e.totalMarks,
      e.questionIds?.length ?? 0,
      statusLabel(e.status),
      resultsByExam.get(e.id)?.attempts ?? 0,
      avgOf(e.id) ?? "",
    ]);
    const csv = [headers, ...rows].map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `online-exams-report-${period.fileTag}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Report Exported", description: `${filtered.length} records exported.` });
  };

  // Long tables are paged (export, if any, still includes every row).
  const pageRows = usePaged(filtered);

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Online Examinations Report" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <BackToReports />
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/reports" className="hover:text-[#0D7C8F]">Reports</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Online Examinations</span>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: "Total Exams",      value: kpi.total,     color: "text-[#1E2A4A]", bg: "bg-blue-100",  icon: Laptop      },
            { label: "Upcoming / Live",  value: kpi.upcoming,  color: "text-green-600", bg: "bg-green-100", icon: CheckCircle },
            { label: "Completed",        value: kpi.completed, color: "text-blue-600",  bg: "bg-blue-100",  icon: CheckCircle },
            { label: "Drafts",           value: kpi.draft,     color: "text-amber-600", bg: "bg-amber-100", icon: FileText    },
            { label: "Student Attempts", value: kpi.attempts,  color: "text-indigo-600",bg: "bg-indigo-100",icon: Laptop      },
            { label: "Average Score",    value: kpi.avgPct === null ? "—" : `${kpi.avgPct}%`, color: "text-teal-600", bg: "bg-teal-100", icon: BookOpen },
            { label: "Passed",           value: kpi.passed,    color: "text-green-600", bg: "bg-green-100", icon: ThumbsUp    },
            { label: "Failed",           value: kpi.failed,    color: "text-red-600",   bg: "bg-red-100",   icon: XCircle, onClick: scrollToFailed },
          ].map(c => {
            const Icon = c.icon;
            const onClick = "onClick" in c ? c.onClick : undefined;
            return (
              <Card key={c.label} className={`border-none shadow-sm${onClick ? " cursor-pointer transition-shadow hover:shadow-md" : ""}`}
                onClick={onClick} title={onClick ? "Show the failed students list" : undefined}>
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

        {/* Subject breakdown */}
        <Card className="border-none shadow-sm">
          <CardHeader className="border-b py-3 px-6">
            <CardTitle className="text-sm font-bold text-[#1E2A4A] flex items-center gap-2">
              <BarChart2 className="h-4 w-4" /> Subject-wise Breakdown
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5 space-y-3">
            {loading ? (
              [...Array(4)].map((_, i) => <Skeleton key={i} className="h-5 w-full" />)
            ) : subjectBreakdown.length === 0 ? (
              <p className="text-sm text-center text-muted-foreground py-4">No exams created yet.</p>
            ) : subjectBreakdown.map(([sub, d]) => (
              <div key={sub} className="flex items-center gap-4">
                <span className="w-32 text-xs font-medium text-[#1E2A4A] truncate">{sub}</span>
                <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0D7C8F]"
                    style={{ width: kpi.total > 0 ? `${Math.round((d.total / kpi.total) * 100)}%` : "0%" }}
                  />
                </div>
                <span className="text-xs font-bold w-8 text-right">{d.total}</span>
                <Badge className={`text-[10px] ${d.published > 0 ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                  {d.published} published
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Exams table */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="border-b py-3 px-6 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold text-[#1E2A4A]">Online Exams — {filtered.length}</CardTitle>
            <div className="flex gap-2">
              <Select value={statusF} onValueChange={setStatusF}>
                <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Status</SelectItem>
                  <SelectItem value="Published">Upcoming</SelectItem>
                  <SelectItem value="Live">Live</SelectItem>
                  <SelectItem value="Completed">Completed</SelectItem>
                  <SelectItem value="Draft">Draft</SelectItem>
                </SelectContent>
              </Select>
              <Select value={subjectF} onValueChange={setSubjectF}>
                <SelectTrigger className="w-36 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{subjects.map(s => <SelectItem key={s} value={s}>{s === "All" ? "All Subjects" : s}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={classF} onValueChange={setClassF}>
                <SelectTrigger className="w-28 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{classes.map(c => <SelectItem key={c} value={c}>{c === "All" ? "All Classes" : `Class ${c}`}</SelectItem>)}</SelectContent>
              </Select>
              <PeriodFilter period={period} />
              <Button size="sm" className="h-8 bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-1.5"
                onClick={handleExport} disabled={loading || filtered.length === 0}>
                <Download className="h-3.5 w-3.5" /> Export
              </Button>
            </div>
          </CardHeader>
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Exam Title</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead className="text-center">Class</TableHead>
                <TableHead>Date &amp; Time</TableHead>
                <TableHead className="text-center">Duration</TableHead>
                <TableHead className="text-center">Marks</TableHead>
                <TableHead className="text-center">Questions</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-center">Attempts</TableHead>
                <TableHead className="text-center">Avg Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i}>
                    {[...Array(11)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                  </TableRow>
                ))
              ) : filtered.length === 0 ? (
                <TableRow><TableCell colSpan={11} className="h-20 text-center text-muted-foreground">No exams found.</TableCell></TableRow>
              ) : pageRows.items.map((e, i) => (
                <TableRow key={e.id} className="hover:bg-slate-50/50">
                  <TableCell className="text-xs text-muted-foreground">{pageRows.start + i + 1}</TableCell>
                  <TableCell className="font-semibold text-sm text-[#1E2A4A]">{e.title}</TableCell>
                  <TableCell><Badge className="bg-indigo-100 text-indigo-700 text-[10px]">{e.subject}</Badge></TableCell>
                  <TableCell className="text-center text-sm">Class {e.class}</TableCell>
                  <TableCell className="text-xs">{e.dateTime ? new Date(e.dateTime).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }) : "—"}</TableCell>
                  <TableCell className="text-center text-sm">{e.durationMins ?? "—"} min</TableCell>
                  <TableCell className="text-center font-semibold text-sm">{e.totalMarks ?? "—"}</TableCell>
                  <TableCell className="text-center text-sm">{e.questionIds?.length ?? 0}</TableCell>
                  <TableCell className="text-center">
                    <Badge className={`text-[10px] ${STATUS_COLOR[e.status] ?? "bg-slate-100 text-slate-700"}`}>{statusLabel(e.status)}</Badge>
                  </TableCell>
                  <TableCell className="text-center text-sm">{resultsByExam.get(e.id)?.attempts ?? 0}</TableCell>
                  <TableCell className="text-center text-sm font-semibold">{avgOf(e.id) === null ? "—" : `${avgOf(e.id)}%`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePager pager={pageRows} label="results" />
        </Card>

        {/* Failed students */}
        <Card id="failed-list" className="border-none shadow-sm overflow-hidden scroll-mt-4">
          <CardHeader className="border-b py-3 px-6 flex flex-row items-center justify-between gap-2 flex-wrap">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E2A4A] flex items-center gap-2">
                <XCircle className="h-4 w-4 text-red-600" /> Failed Students — {failedList.length}
              </CardTitle>
              <p className="text-[11px] text-muted-foreground">Scored below {ONLINE_PASS_PCT}% · {period.label}</p>
            </div>
            <Button size="sm" className="h-8 bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-1.5"
              onClick={exportFailed} disabled={loading || failedList.length === 0}>
              <Download className="h-3.5 w-3.5" /> Export
            </Button>
          </CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead className="text-center">Class</TableHead>
                  <TableHead>Exam</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Exam Date</TableHead>
                  <TableHead className="text-center">Score</TableHead>
                  <TableHead className="text-center">%</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  [...Array(3)].map((_, i) => (
                    <TableRow key={i}>{[...Array(9)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
                  ))
                ) : failedList.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="h-16 text-center text-muted-foreground">No failed students{period.isAll ? "" : ` in ${period.label}`}.</TableCell></TableRow>
                ) : failedPage.items.map((r, i) => {
                  const e = examById.get(r.examId);
                  const cls = r.className || e?.class || "";
                  return (
                    <TableRow key={r.id} className="hover:bg-slate-50/50">
                      <TableCell className="text-xs text-muted-foreground">{failedPage.start + i + 1}</TableCell>
                      <TableCell className="font-semibold text-sm text-[#1E2A4A]">{r.studentName || "—"}</TableCell>
                      <TableCell className="text-center text-sm">{cls ? (/^\d+$/.test(cls) ? `Class ${cls}` : cls) : "—"}</TableCell>
                      <TableCell className="text-sm">{r.examTitle || e?.title || "—"}</TableCell>
                      <TableCell>{e?.subject ? <Badge className="bg-indigo-100 text-indigo-700 text-[10px]">{e.subject}</Badge> : "—"}</TableCell>
                      <TableCell className="text-xs">{e?.dateTime ? new Date(e.dateTime).toLocaleDateString("en-IN") : "—"}</TableCell>
                      <TableCell className="text-center text-sm">{r.score ?? 0}/{r.totalMarks ?? e?.totalMarks ?? "—"}</TableCell>
                      <TableCell className="text-center text-sm font-semibold text-red-600">{Math.round(Number(r.percentage) || 0)}%</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <TablePager pager={failedPage} label="students" />
        </Card>
      </main>
    </div>
  );
}
