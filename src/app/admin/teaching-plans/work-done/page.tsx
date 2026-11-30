"use client";

/**
 * Daily Work Done — teachers log what they taught each day; admins read a
 * monthly report: teacher list → that teacher's entries grouped by class.
 *
 * A teacher's login is tied to their staff record by email (case-insensitive).
 * There is no separate link field, so the Staff Directory email is the one
 * thing that has to be right.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, ClipboardList, Pencil, Plus, Trash2, AlertCircle, Loader2, Eye, CalendarDays, Clock, BookOpen, GraduationCap, User } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument, deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { ALL_BOARDS, CLASSES, classLabel, isCommonBoardClass, teachingBoard } from "@/config/academics";
import { BOARDS } from "@/config/boards";
import { TimeField } from "@/components/timetable/time-field";
import { useClassSubjects } from "@/hooks/use-class-subjects";
import { WORK_LOGS, localDateKey, type WorkLogDoc, workTimeLabel, workTimeKey } from "@/lib/workLogs";
import { TeacherReport, type MarkDoc, type StudentDoc } from "@/components/work-done/teacher-report";
import { DailyWorkReport } from "@/components/work-done/daily-report";

/** Teacher dropdown value for "every teacher" (daily report only). */
const ALL_TEACHERS = "__all";

// ─── Types ────────────────────────────────────────────────────────────────────

interface StaffDoc {
  id: string;
  name: string;
  role?: string;
  email?: string;
  status?: string;
  branchId: string;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function formatDate(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", weekday: "short" });
}

const byClassThenBoard = (a: string, b: string) => {
  const [ca, ba] = a.split("|");
  const [cb, bb] = b.split("|");
  return Number(ca) - Number(cb) || ba.localeCompare(bb);
};

/** Default timing: the current hour to the next hour. */
const defaultTimes = () => {
  const h = new Date().getHours();
  const hh = (n: number) => `${String(n % 24).padStart(2, "0")}:00`;
  return { startTime: hh(h), endTime: hh(h + 1) };
};
const emptyForm = (date = localDateKey()) => ({ date, classNumber: "", board: "", subject: "", description: "", ...defaultTimes() });
type WorkForm = ReturnType<typeof emptyForm>;

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function WorkDonePage() {
  const { user } = useAuth();
  const { currentBranch, branches, branchReady } = useBranch();
  const isTeacher = user?.role === "teacher";

  // Admin view: the work log, or the downloadable report (?view=report opens it, e.g. from the dashboard).
  const [view, setView] = useState<"log" | "report">("log");
  const [period, setPeriod] = useState<"daily" | "monthly" | "yearly">("monthly");
  const [day, setDay] = useState(localDateKey());
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "report") setView("report");
  }, []);
  const showReport = !isTeacher && view === "report";
  // Work Log period: one day (today / a picked date) or a whole month.
  const [logMode, setLogMode] = useState<"today" | "date" | "month">("month");
  const logDayMode = !showReport && logMode !== "month";
  const logDay = logMode === "today" ? localDateKey() : day;

  const today = new Date();
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [year, setYear] = useState(today.getFullYear());
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;

  const { data: staff, loading: staffLoading } = useFirestoreCollection<StaffDoc>("staff", currentBranch);
  const { data: logs, loading: logsLoading } = useFirestoreCollection<WorkLogDoc>(WORK_LOGS, currentBranch);
  // Only the report needs marks and students; teachers never load them.
  const { data: marks } = useFirestoreCollection<MarkDoc>("marks", isTeacher ? null : currentBranch);
  const { data: students } = useFirestoreCollection<StudentDoc>("students", isTeacher ? null : currentBranch);

  // The signed-in teacher's own staff record.
  const me = useMemo(() => {
    const email = user?.email?.trim().toLowerCase();
    if (!isTeacher || !email) return null;
    return staff.find(s => s.email?.trim().toLowerCase() === email) ?? null;
  }, [staff, user?.email, isTeacher]);

  const monthLogs = useMemo(
    () => logs.filter(l => l.date?.startsWith(monthPrefix)).sort((a, b) => b.date.localeCompare(a.date) || workTimeKey(a).localeCompare(workTimeKey(b))),
    [logs, monthPrefix],
  );

  // Teachers list: every teacher on staff plus anyone else who has entries this month.
  const teacherRows = useMemo(() => {
    const counts = new Map<string, number>();
    monthLogs.forEach(l => counts.set(l.staffId, (counts.get(l.staffId) ?? 0) + 1));
    return staff
      .filter(s => (s.role?.toLowerCase() === "teacher" && s.status !== "Inactive") || counts.has(s.id))
      .map(s => ({ ...s, entries: counts.get(s.id) ?? 0 }))
      .sort((a, b) => b.entries - a.entries || a.name.localeCompare(b.name));
  }, [staff, monthLogs]);

  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const showDaily = showReport && period === "daily";
  // "All Teachers" is offered for the daily report; elsewhere it falls back to the first teacher.
  const oneDay = showDaily || logDayMode;
  const allTeachers = !isTeacher && oneDay && selectedStaffId === ALL_TEACHERS;
  const viewedStaffId = isTeacher ? me?.id ?? null
    : (selectedStaffId && selectedStaffId !== ALL_TEACHERS ? selectedStaffId : teacherRows[0]?.id) ?? null;
  // Entry counts in the dropdown: that day's for the daily report, the month's otherwise.
  const activeDay = showDaily ? day : logDay;
  const dayCounts = useMemo(() => {
    const m = new Map<string, number>();
    logs.forEach(l => { if (l.date === activeDay) m.set(l.staffId, (m.get(l.staffId) ?? 0) + 1); });
    return m;
  }, [logs, activeDay]);
  const countFor = (t: { id: string; entries: number }) => (oneDay ? dayCounts.get(t.id) ?? 0 : t.entries);
  const viewedStaff = staff.find(s => s.id === viewedStaffId) ?? null;

  const viewedLogs = useMemo(
    () => logDayMode
      ? logs.filter(l => l.date === logDay && (allTeachers || l.staffId === viewedStaffId))
      : monthLogs.filter(l => l.staffId === viewedStaffId),
    [logDayMode, logs, logDay, allTeachers, monthLogs, viewedStaffId],
  );
  const staffNameOf = (l: WorkLogDoc) => l.staffName || staff.find(s => s.id === l.staffId)?.name || "—";
  const logPeriodLabel = logDayMode ? formatDate(logDay) : `${MONTHS[month - 1]} ${year}`;

  // Group "Class 9 · CBSE" → entries
  const groups = useMemo(() => {
    const map = new Map<string, WorkLogDoc[]>();
    viewedLogs.forEach(l => {
      const key = `${l.classNumber}|${teachingBoard(l.classNumber, l.board)}`;
      map.set(key, [...(map.get(key) ?? []), l]);
    });
    return [...map.entries()].sort(([a], [b]) => byClassThenBoard(a, b));
  }, [viewedLogs]);

  // One table for every class; the class chips (with counts) narrow it to one class.
  const [classKey, setClassKey] = useState<string>("all");
  useEffect(() => { setClassKey("all"); }, [viewedStaffId, month, year, logMode, logDay, allTeachers]);
  // The chosen class's last entry was deleted → back to all classes.
  useEffect(() => {
    if (classKey !== "all" && !groups.some(([k]) => k === classKey)) setClassKey("all");
  }, [groups, classKey]);
  const keyOf = (l: WorkLogDoc) => `${l.classNumber}|${teachingBoard(l.classNumber, l.board)}`;
  const shownLogs = useMemo(() => {
    const rows = classKey === "all" ? viewedLogs : viewedLogs.filter(l => keyOf(l) === classKey);
    // Newest day first, then teacher (all-teachers day), then by time within the day.
    return [...rows].sort((a, b) => b.date.localeCompare(a.date)
      || (allTeachers ? staffNameOf(a).localeCompare(staffNameOf(b)) : 0)
      || workTimeKey(a).localeCompare(workTimeKey(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewedLogs, classKey, allTeachers]);
  const logPage = usePaged(shownLogs, 25, `${viewedStaffId}|${month}|${year}|${classKey}|${logMode}|${logDay}|${allTeachers}`);
  const [viewing, setViewing] = useState<WorkLogDoc | null>(null);
  const classText = (classNumber: string, board: string) => `${classLabel(classNumber)} · ${board}`;

  // ─── Entry form (teachers) ────────────────────────────────────────────────
  const [form, setForm] = useState<WorkForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WorkLogDoc | null>(null);

  // Classes 1–5 are one batch for every board, so the board is fixed for them.
  const set = (k: keyof WorkForm, v: string) =>
    setForm(f => {
      if (k !== "classNumber") return { ...f, [k]: v };
      const board = isCommonBoardClass(v) ? ALL_BOARDS : f.board === ALL_BOARDS ? "" : f.board;
      return { ...f, classNumber: v, board, subject: "" };
    });

  // From Academics → Subjects (linked to this class/board); an edited entry keeps its saved subject.
  const { options: subjects } = useClassSubjects(form.classNumber, form.board, form.subject ? [form.subject] : []);
  const timeOk = !!form.startTime && !!form.endTime && form.endTime > form.startTime;
  const canSave = !!(form.date && form.classNumber && form.board && form.subject && form.description.trim()) && timeOk;

  const save = async () => {
    if (!me || !currentBranch || !canSave) return;
    setSaving(true);
    try {
      const data = {
        date: form.date,
        classNumber: form.classNumber,
        board: teachingBoard(form.classNumber, form.board),
        subject: form.subject,
        description: form.description.trim(),
        startTime: form.startTime,
        endTime: form.endTime,
      };
      if (editingId) {
        await updateDocument(WORK_LOGS, editingId, data);
        toast({ title: "Entry updated" });
      } else {
        await addDocument(WORK_LOGS, { ...data, staffId: me.id, staffName: me.name, branchId: currentBranch });
        toast({ title: "Work saved", description: `${classLabel(form.classNumber)} · ${teachingBoard(form.classNumber, form.board)} · ${form.subject}` });
      }
      setForm(emptyForm(form.date));
      setEditingId(null);
    } catch (err) {
      console.error(err);
      toast({ title: "Could not save", description: "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (l: WorkLogDoc) => {
    setEditingId(l.id);
    setForm({
      date: l.date, classNumber: l.classNumber, board: teachingBoard(l.classNumber, l.board), subject: l.subject, description: l.description,
      // Older entries have no time yet — start from the default.
      ...(l.startTime && l.endTime ? { startTime: l.startTime, endTime: l.endTime } : defaultTimes()),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDocument(WORK_LOGS, deleteTarget.id);
      toast({ title: "Entry deleted" });
    } catch {
      toast({ title: "Could not delete", variant: "destructive" });
    } finally {
      setDeleteTarget(null);
    }
  };

  const loading = staffLoading || logsLoading;
  const canModify = (l: WorkLogDoc) => (isTeacher ? l.staffId === me?.id : true);

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <div className="print-hide"><SharedHeader title="Daily Work Done" /></div>

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <div className="print-hide flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <span>Teaching Plans</span>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Daily Work Done</span>
        </div>

        <div className="print-hide flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-[#1E2A4A]">Staff Work Done Report</h2>
            <p className="text-sm text-muted-foreground">
              {isTeacher ? "Record what you covered in each class today." : "Monthly record of what each teacher covered, class by class."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {/* Teacher (admin) — each name with this month's entry count */}
            {!isTeacher && (
              <Select value={allTeachers ? ALL_TEACHERS : viewedStaffId ?? ""} onValueChange={setSelectedStaffId} disabled={loading || teacherRows.length === 0}>
                <SelectTrigger className="w-[220px] bg-white" aria-label="Teacher">
                  <SelectValue placeholder={loading ? "Loading teachers…" : "Select teacher"} />
                </SelectTrigger>
                <SelectContent>
                  {oneDay && (
                    <SelectItem value={ALL_TEACHERS}>
                      <span className="font-medium">All Teachers</span>
                      <span className="ml-2 text-xs text-muted-foreground">— {[...dayCounts.values()].reduce((a, b) => a + b, 0)} entries</span>
                    </SelectItem>
                  )}
                  {teacherRows.map(t => (
                    <SelectItem key={t.id} value={t.id}>
                      <span className="font-medium">{t.name}</span>
                      <span className="ml-2 text-xs text-muted-foreground">— {countFor(t)} {countFor(t) === 1 ? "entry" : "entries"}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {!isTeacher && (
              <div className="flex rounded-md border bg-white p-0.5">
                {(["log", "report"] as const).map(v => (
                  <button
                    key={v}
                    onClick={() => setView(v)}
                    className={`px-3 py-1.5 text-sm rounded ${view === v ? "bg-[#0D7C8F] text-white font-semibold" : "text-[#1E2A4A] hover:bg-slate-50"}`}
                  >
                    {v === "log" ? "Work Log" : "Report & Download"}
                  </button>
                ))}
              </div>
            )}
            {!showReport && (
              <Select value={logMode} onValueChange={v => {
                const m = v as "today" | "date" | "month";
                if (m === "today") setDay(localDateKey());
                setLogMode(m);
              }}>
                <SelectTrigger className="w-[130px] bg-white" aria-label="Show"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="today">Today</SelectItem>
                  <SelectItem value="date">Select Date</SelectItem>
                  <SelectItem value="month">Monthly</SelectItem>
                </SelectContent>
              </Select>
            )}
            {showReport && (
              <Select value={period} onValueChange={v => setPeriod(v as "daily" | "monthly" | "yearly")}>
                <SelectTrigger className="w-[120px] bg-white"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="yearly">Yearly</SelectItem>
                </SelectContent>
              </Select>
            )}
            {(showDaily || (!showReport && logMode === "date")) && (
              <Input type="date" aria-label="Day" className="w-[160px] bg-white" value={day} max={localDateKey()}
                onChange={e => e.target.value && setDay(e.target.value)} />
            )}
            {!(showReport && period !== "monthly") && !logDayMode && (
            <Select value={String(month)} onValueChange={v => setMonth(Number(v))}>
              <SelectTrigger className="w-[140px] bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                {MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
            )}
            {!showDaily && !logDayMode && (
            <Select value={String(year)} onValueChange={v => setYear(Number(v))}>
              <SelectTrigger className="w-[100px] bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[0, 1, 2].map(o => today.getFullYear() - o).map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
            )}
          </div>
        </div>

        {/* Teacher whose login isn't matched to a staff record */}
        {isTeacher && branchReady && !staffLoading && !me && (
          <Card className="border-amber-300 bg-amber-50">
            <CardContent className="p-4 flex gap-3 items-start">
              <AlertCircle className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
              <p className="text-sm text-amber-900">
                Your login email <span className="font-semibold">{user?.email}</span> doesn&apos;t match any staff record.
                Ask the admin to set this email on your profile in the Staff Directory, then reload this page.
              </p>
            </CardContent>
          </Card>
        )}

        {/* Entry form */}
        {isTeacher && me && (
          <Card className="border-none shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg font-bold text-[#1E2A4A] flex items-center gap-2">
                {editingId ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {editingId ? "Edit Entry" : "Add Today's Work"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>Date</Label>
                  <Input type="date" value={form.date} max={localDateKey()} onChange={e => set("date", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Class</Label>
                  <Select value={form.classNumber} onValueChange={v => set("classNumber", v)}>
                    <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                    <SelectContent>
                      {CLASSES.map(c => <SelectItem key={c} value={c}>{classLabel(c)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Board</Label>
                  {isCommonBoardClass(form.classNumber) ? (
                    <Input value="All Boards (Classes 1–5 are one batch)" disabled />
                  ) : (
                  <Select value={form.board} onValueChange={v => set("board", v)}>
                    <SelectTrigger><SelectValue placeholder="Select board" /></SelectTrigger>
                    <SelectContent>
                      {BOARDS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>Subject</Label>
                  <Select value={form.subject} onValueChange={v => set("subject", v)} disabled={!form.classNumber}>
                    <SelectTrigger><SelectValue placeholder={form.classNumber ? "Select subject" : "Pick class first"} /></SelectTrigger>
                    <SelectContent>
                      {subjects.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <TimeField id="work-from" label="From" value={form.startTime} onChange={v => set("startTime", v)} />
                <TimeField id="work-to" label="To" value={form.endTime} onChange={v => set("endTime", v)} />
                {!timeOk && <p className="text-xs text-red-500 pb-2">&quot;To&quot; must be later than &quot;From&quot;.</p>}
              </div>
              <div className="space-y-1.5">
                <Label>Work Done</Label>
                <Textarea
                  rows={3}
                  value={form.description}
                  onChange={e => set("description", e.target.value)}
                  placeholder="e.g. Completed Chapter 4 – Quadratic Equations, exercises 4.1 & 4.2. Gave homework Q1–10."
                />
              </div>
              <div className="flex gap-2 justify-end">
                {editingId && (
                  <Button variant="outline" onClick={() => { setEditingId(null); setForm(emptyForm()); }}>Cancel</Button>
                )}
                <Button onClick={save} disabled={!canSave || saving} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
                  {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  {editingId ? "Update" : "Save Work"}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6">
          {!isTeacher && !loading && teacherRows.length === 0 && (
            <Card className="print-hide border-none shadow-sm">
              <CardContent className="p-4 text-sm text-muted-foreground">No teachers found in the Staff Directory.</CardContent>
            </Card>
          )}

          {/* Selected teacher's month, grouped by class */}
          <div className="space-y-4">
            {showDaily ? (
              loading ? <Skeleton className="h-40 w-full" /> : (allTeachers || viewedStaff) ? (
                <DailyWorkReport
                  date={day}
                  teacher={allTeachers ? null : viewedStaff}
                  teachers={teacherRows.filter(t => t.role?.toLowerCase() === "teacher" && t.status !== "Inactive")}
                  logs={logs}
                />
              ) : null
            ) : showReport ? (
              loading ? <Skeleton className="h-40 w-full" /> : viewedStaff ? (
                <TeacherReport
                  teacher={viewedStaff}
                  period={period === "yearly" ? "yearly" : "monthly"}
                  month={month}
                  year={year}
                  logs={logs}
                  marks={marks}
                  students={students}
                  branchName={branches.length > 1 ? branches.find(b => b.id === currentBranch)?.name : undefined}
                />
              ) : null
            ) : (<>
            {(viewedStaff || allTeachers) && (
              <div className="flex items-center gap-2">
                <ClipboardList className="h-5 w-5 text-[#0D7C8F]" />
                <h3 className="text-lg font-bold text-[#1E2A4A]">
                  {isTeacher ? "My Work" : allTeachers ? "All Teachers" : viewedStaff?.name} — {logPeriodLabel}
                </h3>
                <span className="text-sm text-muted-foreground">({viewedLogs.length} entries)</span>
              </div>
            )}

            {loading ? (
              <Skeleton className="h-40 w-full" />
            ) : !(viewedStaff || allTeachers) ? null : groups.length === 0 ? (
              <Card className="border-none shadow-sm">
                <CardContent className="p-8 text-center text-sm text-muted-foreground">
                  No work recorded for {logPeriodLabel}.
                </CardContent>
              </Card>
            ) : (
              <Card className="border-none shadow-sm overflow-hidden">
                {/* Class chips — each class with its number of entries */}
                <CardHeader className="pb-3 border-b">
                  <div className="flex flex-wrap gap-2">
                    {[["all", "All Classes", viewedLogs.length] as const,
                      ...groups.map(([key, entries]) => {
                        const [c, bd] = key.split("|");
                        return [key, classText(c, bd), entries.length] as const;
                      })].map(([key, label, count]) => (
                      <button key={key} type="button" onClick={() => setClassKey(key)}
                        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                          classKey === key ? "border-[#0D7C8F] bg-[#0D7C8F] text-white" : "bg-white text-[#1E2A4A] hover:bg-[#0D7C8F]/10"}`}>
                        {label}
                        <span className={`rounded-full px-1.5 text-[10px] ${classKey === key ? "bg-white/20" : "bg-slate-100 text-muted-foreground"}`}>{count}</span>
                      </button>
                    ))}
                  </div>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        <TableHead className="w-10">#</TableHead>
                        <TableHead className="w-[110px]">Date</TableHead>
                        {allTeachers && <TableHead className="w-[150px]">Teacher</TableHead>}
                        <TableHead className="w-[150px]">Time</TableHead>
                        <TableHead className="w-[140px]">Class</TableHead>
                        <TableHead className="w-[120px]">Subject</TableHead>
                        <TableHead className="min-w-[220px]">Work Done</TableHead>
                        <TableHead className="w-[120px] text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {logPage.items.map((l, i) => (
                        <TableRow key={l.id} className="align-top hover:bg-slate-50/50">
                          <TableCell className="text-xs text-muted-foreground">{logPage.start + i + 1}</TableCell>
                          <TableCell className="text-xs font-medium whitespace-nowrap">{formatDate(l.date)}</TableCell>
                          {allTeachers && <TableCell className="text-xs font-medium whitespace-nowrap text-[#1E2A4A]">{staffNameOf(l)}</TableCell>}
                          <TableCell className="text-xs whitespace-nowrap">{workTimeLabel(l) || <span className="text-muted-foreground">—</span>}</TableCell>
                          <TableCell className="text-xs whitespace-nowrap font-medium text-[#1E2A4A]">{classText(l.classNumber, teachingBoard(l.classNumber, l.board))}</TableCell>
                          <TableCell><Badge variant="secondary" className="text-[10px]">{l.subject}</Badge></TableCell>
                          <TableCell className="text-sm">
                            <p className="line-clamp-2 break-words" title={l.description}>{l.description}</p>
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-[#0D7C8F]" title="View full details" onClick={() => setViewing(l)}>
                              <Eye className="h-4 w-4" />
                            </Button>
                            {isTeacher && canModify(l) && (
                              <Button variant="ghost" size="icon" className="h-8 w-8" title="Edit" onClick={() => startEdit(l)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                            )}
                            {canModify(l) && (
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:text-red-600" title="Delete" onClick={() => setDeleteTarget(l)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
                <TablePager pager={logPage} label="entries" />
              </Card>
            )}
            </>)}
          </div>
        </div>
      </main>

      {/* Full details of one entry */}
      <Dialog open={!!viewing} onOpenChange={o => !o && setViewing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Work Done — Details</DialogTitle>
            <DialogDescription>{viewing ? `${formatDate(viewing.date)} · ${viewing.subject}` : ""}</DialogDescription>
          </DialogHeader>
          {viewing && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                {[
                  { icon: User,          label: "Teacher", value: viewing.staffName || viewedStaff?.name || "—" },
                  { icon: CalendarDays,  label: "Date",    value: formatDate(viewing.date) },
                  { icon: Clock,         label: "Time",    value: workTimeLabel(viewing) || "—" },
                  { icon: GraduationCap, label: "Class",   value: classText(viewing.classNumber, teachingBoard(viewing.classNumber, viewing.board)) },
                  { icon: BookOpen,      label: "Subject", value: viewing.subject },
                ].map(d => (
                  <div key={d.label} className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
                    <d.icon className="h-4 w-4 mt-0.5 text-[#0D7C8F] flex-shrink-0" />
                    <div>
                      <p className="text-[10px] uppercase font-semibold text-muted-foreground">{d.label}</p>
                      <p className="font-medium text-[#1E2A4A]">{d.value}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div>
                <p className="text-[10px] uppercase font-semibold text-muted-foreground mb-1">Work Done</p>
                <div className="max-h-72 overflow-y-auto rounded-lg border bg-white p-3 text-sm whitespace-pre-wrap break-words">{viewing.description}</div>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            {viewing && isTeacher && canModify(viewing) && (
              <Button variant="outline" className="gap-1.5" onClick={() => { const l = viewing; setViewing(null); startEdit(l); }}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            )}
            {viewing && canModify(viewing) && (
              <Button variant="outline" className="gap-1.5 text-red-600 hover:text-red-700" onClick={() => { const l = viewing; setViewing(null); setDeleteTarget(l); }}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            )}
            <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={() => setViewing(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={o => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && `${formatDate(deleteTarget.date)} · ${classLabel(deleteTarget.classNumber)} · ${deleteTarget.subject}. This cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
