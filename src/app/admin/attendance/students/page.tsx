"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { batchLabel, classNumberOf, teachingBoard } from "@/config/academics";
import { studentStatus } from "@/lib/studentStatus";
import Link from "next/link";
import {
  ChevronRight, Calendar as CalendarIcon, CheckCircle2, XCircle,
  Clock, Filter, Save, Edit2, Check, X, MessageSquare, Users,
  AlertCircle,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { MonthlyAttendanceReportButton } from "@/components/attendance/monthly-attendance-report";
import { TeacherSetupNotice } from "@/components/staff/teacher-setup-notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { db } from "@/config/firebase";
import { collection, query, where, getDocs, writeBatch, doc } from "firebase/firestore";
import { SelectGroup, SelectLabel, SelectSeparator } from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { subjectKey, subjectNames, type SubjectDoc } from "@/lib/subjects";
import {
  dayStatusFrom, timetableSubjects, weekdayOf, type AttendanceStatus, type SubjectMarks, type TimetableSlot,
} from "@/lib/subjectAttendance";
import { dayKey, DAY_LABELS } from "@/lib/timetableDay";
import { logAuditAuto } from "@/lib/auditLogger";

/** Subject picker value for marking the whole day (the original way). */
const WHOLE_DAY = "__whole_day__";

interface StaffDoc { id: string; name: string; email?: string; subjects?: string[] }
interface AttDoc { studentId: string; status: AttendanceStatus; notes?: string; subjects?: SubjectMarks }

interface Student {
  id: string;
  name: string;
  class: string;
  board: string;
  mode: string;
  rollNo?: string;
  photo?: string;
  status: string;
  branchId: string;
}

interface ClassDoc {
  id: string;
  name: string;
  board: string;
  branchId: string;
}

const STATUS_OPTIONS: { label: string; value: AttendanceStatus; active: string; border: string }[] = [
  { label: "Present",  value: "Present",  active: "bg-green-600 text-white border-green-600",  border: "hover:border-green-300" },
  { label: "Absent",   value: "Absent",   active: "bg-red-600 text-white border-red-600",       border: "hover:border-red-300" },
  { label: "Half-Day", value: "Half-Day", active: "bg-blue-500 text-white border-blue-500",     border: "hover:border-blue-300" },
  { label: "Leave",    value: "Leave",    active: "bg-amber-500 text-white border-amber-500",   border: "hover:border-amber-300" },
];

const today = new Date().toISOString().split("T")[0];

function getInitials(name: string) {
  return name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
}

export default function StudentAttendancePage() {
  const { currentBranch } = useBranch();

  const { data: allStudents, loading: studentsLoading } = useFirestoreCollection<Student>("students", currentBranch);
  const { data: classes,     loading: classesLoading  } = useFirestoreCollection<ClassDoc>("classes", currentBranch);
  const { data: timetable }    = useFirestoreCollection<TimetableSlot & { id: string }>("timetable", currentBranch);
  const { data: staff }        = useFirestoreCollection<StaffDoc>("staff", currentBranch);
  const { data: subjectList }  = useFirestoreCollection<SubjectDoc>("subjects", currentBranch);
  const { user } = useAuth();
  const isTeacher = user?.role === "teacher";
  // A teacher's login is linked to their staff record by email (as in Daily Work Done).
  const me = useMemo(() => {
    const email = user?.email?.trim().toLowerCase();
    return email ? staff.find(st => st.email?.trim().toLowerCase() === email) ?? null : null;
  }, [staff, user?.email]);

  const [selectedDate,    setSelectedDate]    = useState(today);
  const [selectedClass,   setSelectedClass]   = useState("");
  const [selectedMode,    setSelectedMode]    = useState("All");
  const [loaded,          setLoaded]          = useState(false);
  const [isMarking,       setIsMarking]       = useState(false);
  const [isAlreadyMarked, setIsAlreadyMarked] = useState(false);
  const [attendanceMap,   setAttendanceMap]   = useState<Record<string, { status: AttendanceStatus; notes: string }>>({});
  const [saving,          setSaving]          = useState(false);
  const [selectedSubject, setSelectedSubject] = useState("");          // subject key, or WHOLE_DAY
  const [dayDocs,         setDayDocs]         = useState<Record<string, AttDoc>>({}); // this date + class, by student

  const selectedClassDoc = useMemo(() => classes.find(c => c.id === selectedClass) ?? null, [classes, selectedClass]);

  // ── Subjects for the chosen date ─────────────────────────────────────────
  // From the Class Timetable (this batch, this weekday). A teacher sees only
  // the subjects they teach there; if they have none that day they can pick
  // from their own subjects (e.g. an extra or substitute class). Admins see
  // every subject and can also mark the whole day.
  const daySubjects = useMemo(() => timetableSubjects(timetable, selectedClass, selectedDate), [timetable, selectedClass, selectedDate]);
  const subjectOptions = useMemo(() => {
    const onTimetable = isTeacher
      ? daySubjects.filter(d => d.teachers.some(t => t.id && t.id === me?.id))
      : daySubjects;
    const taken = new Set(onTimetable.map(d => d.key));
    const others = (isTeacher ? (me?.subjects ?? []) : subjectNames(subjectList))
      .filter(n => !taken.has(subjectKey(n)))
      .map(n => ({ key: subjectKey(n), name: n.trim() }));
    return { onTimetable, others };
  }, [daySubjects, isTeacher, me, subjectList]);
  const canMarkWholeDay = !isTeacher || (subjectOptions.onTimetable.length === 0 && subjectOptions.others.length === 0);
  const subjectName = (key: string) =>
    [...subjectOptions.onTimetable, ...subjectOptions.others].find(o => o.key === key)?.name
    ?? Object.values(dayDocs).map(d => d.subjects?.[key]?.subject).find(Boolean) ?? key;
  const isSubjectMode = !!selectedSubject && selectedSubject !== WHOLE_DAY;
  // Half-Day is a day status (worked out from the subject marks), not a mark for one class.
  const statusOptions = isSubjectMode ? STATUS_OPTIONS.filter(o => o.value !== "Half-Day") : STATUS_OPTIONS;

  // A teacher's own periods on the chosen date, across all classes — one tap
  // picks the class and subject.
  const myPeriods = useMemo(() => {
    const day = weekdayOf(selectedDate);
    if (!isTeacher || !me || !day) return [];
    return timetable
      .filter(t => t.teacherId === me.id && dayKey(t.day) === day && classes.some(c => c.id === t.classId))
      .sort((a, b) => (a.timeSlot ?? "").localeCompare(b.timeSlot ?? ""))
      .map(t => ({ ...t, cls: classes.find(c => c.id === t.classId)! }));
  }, [isTeacher, me, timetable, selectedDate, classes]);
  const pickPeriod = (classId: string, subjectName: string) => {
    setSelectedClass(classId);
    setSelectedSubject(subjectKey(subjectName));
    setLoaded(false);
  };

  // Pick a sensible subject: the first on today's timetable, else whole day / first allowed.
  useEffect(() => {
    const all = [...subjectOptions.onTimetable.map(o => o.key), ...subjectOptions.others.map(o => o.key)];
    if (selectedSubject === WHOLE_DAY ? canMarkWholeDay : all.includes(selectedSubject)) return;
    setSelectedSubject(subjectOptions.onTimetable[0]?.key ?? (canMarkWholeDay ? WHOLE_DAY : all[0] ?? ""));
    setLoaded(false);
  }, [subjectOptions, canMarkWholeDay, selectedSubject]);

  // Subjects already marked for this date (from the loaded records).
  const markedSubjects = useMemo(() => {
    const keys = new Set<string>();
    Object.values(dayDocs).forEach(d => Object.keys(d.subjects ?? {}).forEach(k => keys.add(k)));
    return keys;
  }, [dayDocs]);

  // Extract class number from class doc name e.g. "Class 10" → "10"
  const classNumber = useMemo(() => {
    if (!selectedClassDoc) return "";
    return selectedClassDoc.name.replace(/class\s*/i, "").trim();
  }, [selectedClassDoc]);

  // Active students of the chosen class record: same class ("10" = "Class 10"), same
  // board, and — for a class split into batches — the same batch.
  const studentsInClass = useMemo(() => {
    if (!classNumber || !selectedClassDoc) return [];
    const cn = classNumberOf(classNumber);
    const boardOf = (b?: string) => teachingBoard(cn, (b ?? "").trim()).toLowerCase();
    const batchNo = String((selectedClassDoc as { batchNo?: string }).batchNo ?? "");
    return allStudents.filter(s =>
      studentStatus(s.status) === "Active" &&
      classNumberOf(s.class) === cn &&
      (!selectedClassDoc.board || boardOf(s.board) === boardOf(selectedClassDoc.board)) &&
      (!batchNo || String((s as { classBatch?: string }).classBatch ?? "") === batchNo) &&
      (selectedMode === "All" || s.mode === selectedMode)
    );
  }, [allStudents, classNumber, selectedClassDoc, selectedMode]);

  // Auto-select first class
  useEffect(() => {
    if (!selectedClass && classes.length > 0) setSelectedClass(classes[0].id);
  }, [classes, selectedClass]);

  const loadAttendance = useCallback(async () => {
    if (!selectedClass || !currentBranch || studentsInClass.length === 0) {
      const map: Record<string, { status: AttendanceStatus; notes: string }> = {};
      studentsInClass.forEach(s => { map[s.id] = { status: "Present", notes: "" }; });
      setAttendanceMap(map);
      setIsAlreadyMarked(false);
      setIsMarking(true);
      setLoaded(true);
      return;
    }

    try {
      const q = query(
        collection(db, "studentAttendance"),
        where("branchId", "==", currentBranch),
        where("date", "==", selectedDate),
        where("classId", "==", selectedClass),
      );
      const snap = await getDocs(q);

      const map: Record<string, { status: AttendanceStatus; notes: string }> = {};
      studentsInClass.forEach(s => { map[s.id] = { status: "Present", notes: "" }; });

      const docs: Record<string, AttDoc> = {};
      snap.docs.forEach(d => { const data = d.data() as AttDoc; docs[data.studentId] = data; });
      setDayDocs(docs);

      // Subject: that subject's marks. Whole day: the day status (as before).
      let marked = false;
      Object.values(docs).forEach(data => {
        if (isSubjectMode) {
          const m = data.subjects?.[selectedSubject];
          if (m) { map[data.studentId] = { status: m.status, notes: m.notes ?? "" }; marked = true; }
        } else {
          map[data.studentId] = { status: data.status as AttendanceStatus, notes: data.notes ?? "" };
          marked = true;
        }
      });
      setIsAlreadyMarked(marked);
      setIsMarking(!marked);
      setAttendanceMap(map);
    } catch (err) {
      console.error("Failed to load attendance:", err);
      toast({ title: "Error", description: "Could not load attendance.", variant: "destructive" });
    }
    setLoaded(true);
  }, [selectedClass, selectedDate, currentBranch, studentsInClass, isSubjectMode, selectedSubject]);

  // Switching subject on a loaded sheet reloads it for that subject.
  useEffect(() => { if (loaded) loadAttendance(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [selectedSubject]);

  const updateStatus = (id: string, status: AttendanceStatus) => {
    if (!isMarking) return;
    setAttendanceMap(prev => ({ ...prev, [id]: { ...prev[id], status } }));
  };

  const updateNotes = (id: string, notes: string) => {
    setAttendanceMap(prev => ({ ...prev, [id]: { ...prev[id], notes } }));
  };

  const handleBulkMark = (status: AttendanceStatus) => {
    const map = { ...attendanceMap };
    studentsInClass.forEach(s => { map[s.id] = { ...map[s.id], status }; });
    setAttendanceMap(map);
  };

  const handleSubmit = async () => {
    if (!currentBranch || studentsInClass.length === 0) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      studentsInClass.forEach(student => {
        const entry = attendanceMap[student.id] ?? { status: "Present" as AttendanceStatus, notes: "" };
        const docId = `${currentBranch}_${selectedDate}_${student.id}`;
        const docRef = doc(db, "studentAttendance", docId);
        const base = {
          branchId:    currentBranch,
          date:        selectedDate,
          studentId:   student.id,
          studentName: student.name,
          classId:     selectedClass,
          className:   selectedClassDoc?.name ?? "",
        };
        if (isSubjectMode) {
          // Add/replace this subject's mark; the day status follows all subject marks.
          const mark = {
            subject: subjectName(selectedSubject), status: entry.status, notes: entry.notes,
            markedBy: user?.name ?? user?.email ?? "", markedAt: new Date().toISOString(),
          };
          const marks: SubjectMarks = { ...(dayDocs[student.id]?.subjects ?? {}), [selectedSubject]: mark };
          batch.set(docRef, { ...base, status: dayStatusFrom(marks), subjects: { [selectedSubject]: mark } }, { merge: true });
        } else {
          // Whole day, as before (subject marks already on the record are kept).
          batch.set(docRef, { ...base, status: entry.status, notes: entry.notes }, { merge: true });
        }
      });
      await batch.commit();
      {
        const tally: Record<string, number> = {};
        studentsInClass.forEach(s => { const st = attendanceMap[s.id]?.status ?? "Present"; tally[st] = (tally[st] ?? 0) + 1; });
        logAuditAuto(isAlreadyMarked ? "Update" : "Create", "studentAttendance",
          `${isAlreadyMarked ? "Updated" : "Marked"} student attendance: ${selectedClassDoc?.name ?? "class"}${isSubjectMode ? ` — ${subjectName(selectedSubject)}` : ""} — ${selectedDate} (${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(", ")})`);
      }
      toast({
        title: "Attendance Saved",
        description: `${selectedClassDoc?.name}${isSubjectMode ? ` — ${subjectName(selectedSubject)}` : ""} — ${selectedDate} — ${studentsInClass.length} students.`,
      });
      await loadAttendance();
      setIsAlreadyMarked(true);
      setIsMarking(false);
    } catch (err) {
      console.error("Failed to save attendance:", err);
      toast({ title: "Error", description: "Could not save attendance.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const counts = useMemo(() => {
    const vals = studentsInClass.map(s => attendanceMap[s.id]?.status ?? "Present");
    return {
      total:   studentsInClass.length,
      present: vals.filter(v => v === "Present").length,
      absent:  vals.filter(v => v === "Absent").length,
      halfDay: vals.filter(v => v === "Half-Day").length,
      leave:   vals.filter(v => v === "Leave").length,
    };
  }, [studentsInClass, attendanceMap]);

  const attendancePct = counts.total > 0
    ? Math.round(((counts.present + counts.halfDay * 0.5) / counts.total) * 100)
    : 0;

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Student Attendance" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/admin/attendance" className="hover:text-[#0D7C8F]">Attendance</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">Students</span>
          </div>
          <MonthlyAttendanceReportButton />
        </div>

        <TeacherSetupNotice context="attendance" />

        {isTeacher && me && (
          <Card className="border-none shadow-sm">
            <CardContent className="p-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#1E2A4A] mr-1">
                Your classes on {(() => { const d = weekdayOf(selectedDate); return d ? DAY_LABELS[d] : "this day"; })()}:
              </span>
              {myPeriods.length === 0 ? (
                <span className="text-xs text-muted-foreground">None on the timetable. You can still pick a class and one of your subjects below.</span>
              ) : myPeriods.map(t => {
                const active = selectedClass === t.classId && selectedSubject === subjectKey(t.subjectName);
                return (
                  <Button key={t.id} size="sm" variant={active ? "default" : "outline"}
                    className={cn("h-7 text-xs", active ? "bg-[#0D7C8F] hover:bg-[#0D7C8F]" : "border-[#0D7C8F]/40 text-[#0D7C8F]")}
                    onClick={() => pickPeriod(t.classId, t.subjectName)}>
                    {t.cls.name} ({t.cls.board}) · {t.subjectName}{t.timeSlot ? ` · ${t.timeSlot}` : ""}
                  </Button>
                );
              })}
            </CardContent>
          </Card>
        )}

        {/* Filter Bar */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4 items-end">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Date</Label>
                <div className="relative">
                  <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input type="date" className="pl-10" value={selectedDate} max={today}
                    onChange={e => { setSelectedDate(e.target.value); setLoaded(false); }} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Class</Label>
                <Select value={selectedClass} onValueChange={v => { setSelectedClass(v); setLoaded(false); }}
                  disabled={classesLoading}>
                  <SelectTrigger><SelectValue placeholder="Select Class" /></SelectTrigger>
                  <SelectContent>
                    {classes.map(c => <SelectItem key={c.id} value={c.id}>{batchLabel(c)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Mode</Label>
                <Select value={selectedMode} onValueChange={v => { setSelectedMode(v); setLoaded(false); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Modes</SelectItem>
                    <SelectItem value="Online">Online</SelectItem>
                    <SelectItem value="Offline">Offline</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Subject</Label>
                <Select value={selectedSubject} onValueChange={setSelectedSubject}>
                  <SelectTrigger><SelectValue placeholder={subjectOptions.onTimetable.length || subjectOptions.others.length || canMarkWholeDay ? "Select Subject" : "No subjects for you"} /></SelectTrigger>
                  <SelectContent>
                    {subjectOptions.onTimetable.length > 0 && (
                      <SelectGroup>
                        <SelectLabel className="text-xs">Today&apos;s timetable</SelectLabel>
                        {subjectOptions.onTimetable.map(o => (
                          <SelectItem key={o.key} value={o.key}>
                            {o.name}{o.times[0] ? ` · ${o.times[0]}` : ""}{markedSubjects.has(o.key) ? " ✓" : ""}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}
                    {subjectOptions.others.length > 0 && (
                      <>
                        {subjectOptions.onTimetable.length > 0 && <SelectSeparator />}
                        <SelectGroup>
                          <SelectLabel className="text-xs text-muted-foreground">
                            {isTeacher ? "My other subjects" : "Other subjects"}
                          </SelectLabel>
                          {subjectOptions.others.map(o => (
                            <SelectItem key={o.key} value={o.key}>{o.name}{markedSubjects.has(o.key) ? " ✓" : ""}</SelectItem>
                          ))}
                        </SelectGroup>
                      </>
                    )}
                    {canMarkWholeDay && (
                      <>
                        <SelectSeparator />
                        <SelectItem value={WHOLE_DAY}>Whole Day (all subjects)</SelectItem>
                      </>
                    )}
                  </SelectContent>
                </Select>
              </div>
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" onClick={loadAttendance}
                disabled={!selectedClass || studentsLoading || !selectedSubject}>
                <Filter className="h-4 w-4" /> Load Students
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Summary Cards */}
        {loaded && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              { label: "Total",    value: counts.total,   color: "text-[#1E2A4A]", bg: "bg-blue-100",  icon: Users        },
              { label: "Present",  value: counts.present, color: "text-green-600", bg: "bg-green-100", icon: CheckCircle2 },
              { label: "Absent",   value: counts.absent,  color: "text-red-500",   bg: "bg-red-100",   icon: XCircle      },
              { label: "Half-Day", value: counts.halfDay, color: "text-blue-600",  bg: "bg-blue-100",  icon: Clock        },
              { label: "Leave",    value: counts.leave,   color: "text-amber-600", bg: "bg-amber-100", icon: AlertCircle  },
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
                      <p className={`text-xl font-bold ${c.color}`}>{c.value}</p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Attendance Sheet */}
        {!loaded ? (
          <Card className="border-none shadow-sm">
            <CardContent className="h-40 flex items-center justify-center text-muted-foreground gap-2">
              <Filter className="h-5 w-5 opacity-40" />
              Select a date, class and click &quot;Load Students&quot; to begin.
            </CardContent>
          </Card>
        ) : (
          <Card className="border-none shadow-sm overflow-hidden">
            <CardHeader className="bg-white border-b flex flex-row items-center justify-between py-3 px-6 flex-wrap gap-3">
              <div className="space-y-0.5">
                <CardTitle className="text-base font-bold text-[#1E2A4A]">
                  {selectedClassDoc?.name}{isSubjectMode ? ` — ${subjectName(selectedSubject)}` : ""} — {new Date(selectedDate + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
                </CardTitle>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="text-[10px]">{selectedClassDoc?.board}</Badge>
                  <Badge variant="outline" className="text-[10px]">{selectedMode === "All" ? "All Modes" : selectedMode}</Badge>
                  {daySubjects.length > 0 && (
                    <span className="text-[10px] text-muted-foreground">
                      Today: {daySubjects.map(d => `${d.name}${markedSubjects.has(d.key) ? " ✓" : ""}`).join(" · ")}
                    </span>
                  )}
                  {isAlreadyMarked ? (
                    <Badge className="bg-green-100 text-green-700 border-green-200 text-xs gap-1">
                      <CheckCircle2 className="h-3 w-3" /> Already Marked
                    </Badge>
                  ) : (
                    <Badge className="bg-amber-100 text-amber-700 border-amber-200 text-xs gap-1">
                      <Clock className="h-3 w-3" /> Not Marked Yet
                    </Badge>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {isMarking && (
                  <>
                    <Button variant="outline" size="sm" className="text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700 gap-1" onClick={() => handleBulkMark("Present")}>
                      <Check className="h-3.5 w-3.5" /> All Present
                    </Button>
                    <Button variant="outline" size="sm" className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-600 gap-1" onClick={() => handleBulkMark("Absent")}>
                      <X className="h-3.5 w-3.5" /> All Absent
                    </Button>
                  </>
                )}
                {!isMarking && isAlreadyMarked && (
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => setIsMarking(true)}>
                    <Edit2 className="h-3.5 w-3.5" /> Edit
                  </Button>
                )}
              </div>
            </CardHeader>

            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="w-10 text-center">#</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead className="w-24">Roll No</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="w-12 text-right">Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {studentsInClass.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                      No active students found for {selectedClassDoc?.name}.
                    </TableCell>
                  </TableRow>
                ) : studentsInClass.map((student, idx) => {
                  const entry = attendanceMap[student.id] ?? { status: "Present" as AttendanceStatus, notes: "" };
                  return (
                    <TableRow key={student.id} className={cn("hover:bg-slate-50/50", entry.status === "Absent" && "bg-red-50/30")}>
                      <TableCell className="text-center text-xs text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <Avatar className="h-8 w-8 border flex-shrink-0">
                            <AvatarImage src={student.photo} />
                            <AvatarFallback className="bg-[#0D7C8F]/10 text-[#0D7C8F] text-[10px] font-bold">
                              {getInitials(student.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="text-sm font-bold text-[#1E2A4A] leading-tight">{student.name}</p>
                            <p className="text-[10px] text-muted-foreground">{student.mode} · {student.board}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{student.rollNo ?? "—"}</TableCell>
                      <TableCell>
                        <div className="flex items-center justify-center gap-1.5">
                          {statusOptions.map(opt => (
                            <button
                              key={opt.value}
                              disabled={!isMarking}
                              onClick={() => updateStatus(student.id, opt.value)}
                              className={cn(
                                "flex-1 py-1.5 rounded-md text-[11px] font-bold transition-all border whitespace-nowrap",
                                entry.status === opt.value ? opt.active : `bg-white text-slate-400 border-slate-200 ${opt.border}`,
                                !isMarking && "cursor-default opacity-75",
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon"
                              className={cn("h-8 w-8", entry.notes ? "text-[#0D7C8F]" : "text-slate-300")}>
                              <MessageSquare className="h-4 w-4" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-72 p-3">
                            <p className="text-xs font-bold mb-2">Note for {student.name}</p>
                            <Textarea rows={3} placeholder="Enter reason or note..." className="text-xs resize-none"
                              value={entry.notes} onChange={e => updateNotes(student.id, e.target.value)}
                              disabled={!isMarking} />
                          </PopoverContent>
                        </Popover>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="bg-slate-50 border-t px-6 py-3 flex items-center justify-between flex-wrap gap-3">
              <div className="flex gap-5 text-xs">
                <span>Present: <strong className="text-green-600">{counts.present}</strong></span>
                <span>Absent: <strong className="text-red-500">{counts.absent}</strong></span>
                <span>Half-Day: <strong className="text-blue-600">{counts.halfDay}</strong></span>
                <span>Leave: <strong className="text-amber-600">{counts.leave}</strong></span>
                <span className="font-semibold text-[#0D7C8F]">Attendance: {attendancePct}%</span>
              </div>
              {isMarking && (
                <Button className="bg-[#0D7C8F] hover:bg-[#1E2A4A] gap-2" onClick={handleSubmit} disabled={saving}>
                  <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save Attendance"}
                </Button>
              )}
            </div>
          </Card>
        )}
      </main>
    </div>
  );
}
