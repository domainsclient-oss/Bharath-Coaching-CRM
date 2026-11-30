"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronRight, Save, AlertCircle, Users, Search,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Exam } from "@/data/examinationData";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { db } from "@/config/firebase";
import { collection, doc, getDoc, getDocs, query, where, writeBatch } from "firebase/firestore";
import { classNumberOf, teachingBoard } from "@/config/academics";
import { studentStatus } from "@/lib/studentStatus";
import { toast } from "@/hooks/use-toast";
import { logAuditAuto } from "@/lib/auditLogger";

interface MarkRow {
  studentId: string;
  studentName: string;
  rollNo: string;
  /** Application number, for search */
  appNo: string;
  markId: string | null;
  status: "Present" | "Absent";
  marksObtained: number | null;
  grade: string | null;
}

function calcGrade(marks: number, passMarks: number, maxMarks: number): string {
  if (marks < passMarks) return "F";
  const pct = (marks / maxMarks) * 100;
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C+";
  if (pct >= 40) return "C";
  return "D";
}

export default function MarkEntryContent({ examId }: { examId: string | null }) {
  const { currentBranch } = useBranch();

  const [exam, setExam] = useState<Exam | null>(null);
  const [examsLoading, setExamsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [rows, setRows] = useState<MarkRow[]>([]);

  const { data: allStudents, loading: studentsLoading } = useFirestoreCollection<any>("students", currentBranch);
  const { data: branchExams, loading: examListLoading } = useFirestoreCollection<Exam>(
    "exams", currentBranch, { orderByField: "date", orderByDir: "desc" },
  );
  const router = useRouter();

  // Narrow the exam list by Class, Board and Subject.
  const [fClass, setFClass] = useState("all");
  const [fBoard, setFBoard] = useState("all");
  const [fSubject, setFSubject] = useState("all");
  const examClasses = useMemo(() => [...new Set(branchExams.map(e => classNumberOf(e.class)).filter(Boolean))]
    .sort((a, b) => Number(a) - Number(b)), [branchExams]);
  const examBoards = useMemo(() => [...new Set(branchExams.map(e => (e.board ?? "").trim()).filter(Boolean))].sort(), [branchExams]);
  const examSubjects = useMemo(() => [...new Set(branchExams
    .filter(e => fClass === "all" || classNumberOf(e.class) === fClass)
    .map(e => (e.subject ?? "").trim()).filter(Boolean))].sort(), [branchExams, fClass]);
  const shownExams = useMemo(() => branchExams.filter(e =>
    (fClass === "all" || classNumberOf(e.class) === fClass)
    && (fBoard === "all" || (e.board ?? "").trim().toLowerCase() === fBoard.toLowerCase())
    && (fSubject === "all" || (e.subject ?? "").trim().toLowerCase() === fSubject.toLowerCase())),
  [branchExams, fClass, fBoard, fSubject]);

  // The student list belongs to the selected exam, so it must follow the filters:
  // an exam the filters now leave out is cleared; when they leave exactly one exam, it opens.
  const filtersSet = fClass !== "all" || fBoard !== "all" || fSubject !== "all";
  useEffect(() => {
    if (examListLoading || !filtersSet) return;
    const base = "/admin/examination/marks";
    if (examId && !shownExams.some(e => e.id === examId)) {
      router.replace(shownExams.length === 1 ? `${base}?examId=${encodeURIComponent(shownExams[0].id)}` : base);
    } else if (!examId && shownExams.length === 1) {
      router.replace(`${base}?examId=${encodeURIComponent(shownExams[0].id)}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fClass, fBoard, fSubject, examListLoading]);

  const examPicker = (
    <Card className="border-none shadow-sm">
      <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center gap-3">
        <p className="text-sm font-medium text-[#1E2A4A] whitespace-nowrap">Select Exam</p>
        <div className="flex flex-wrap gap-2">
          <Select value={fClass} onValueChange={v => { setFClass(v); setFSubject("all"); }}>
            <SelectTrigger className="h-9 w-[120px] text-sm" aria-label="Class"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {examClasses.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={fBoard} onValueChange={setFBoard}>
            <SelectTrigger className="h-9 w-[130px] text-sm" aria-label="Board"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Boards</SelectItem>
              {examBoards.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={fSubject} onValueChange={setFSubject}>
            <SelectTrigger className="h-9 w-[140px] text-sm" aria-label="Subject"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Subjects</SelectItem>
              {examSubjects.map(sub => <SelectItem key={sub} value={sub}>{sub}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Select
          value={examId ?? ""}
          onValueChange={id => router.replace(`/admin/examination/marks?examId=${encodeURIComponent(id)}`)}
          disabled={examListLoading}
        >
          <SelectTrigger className="h-9 text-sm lg:max-w-md">
            <SelectValue placeholder={examListLoading ? "Loading exams..." : `Choose the exam (${shownExams.length})`} />
          </SelectTrigger>
          <SelectContent>
            {shownExams.length === 0 ? (
              <div className="px-2 py-1.5 text-sm text-muted-foreground">{branchExams.length ? "No exams match these filters" : "No exams scheduled"}</div>
            ) : shownExams.map(e => (
              <SelectItem key={e.id} value={e.id}>
                {e.name} — Class {classNumberOf(e.class) || e.class}{e.board ? ` · ${e.board}` : ""} · {e.subject} ({e.date})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );

  // Direct document fetch by ID — no query, no index needed
  useEffect(() => {
    if (!examId) {
      // No exam selected (e.g. the filters cleared it): forget the one shown before,
      // so its students don't stay on screen.
      setExam(null);
      setRows([]);
      setExamsLoading(false);
      return;
    }
    let cancelled = false;
    setExamsLoading(true);
    setFetchError(null);
    getDoc(doc(db, "exams", examId))
      .then((snap) => {
        if (cancelled) return;
        setExam(snap.exists() ? ({ id: snap.id, ...snap.data() } as Exam) : null);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error("[MarkEntry] getDoc failed:", err);
          setFetchError(err?.message ?? "Unknown error");
          setExam(null);
        }
      })
      .finally(() => { if (!cancelled) setExamsLoading(false); });
    return () => { cancelled = true; };
  }, [examId]);

  // Every active student of the exam's class + board, listed automatically, with
  // the marks already saved for this exam filled in (so re-opening an exam shows them).
  //   class: "10" / "Class 10" / "10th" are the same class
  //   board: must match the exam's (Classes 1–5 are one batch for every board)
  const [rowsLoading, setRowsLoading] = useState(false);
  const eligible = useMemo(() => {
    if (!exam) return [];
    const cn = classNumberOf(exam.class);
    const boardOf = (b?: string) => teachingBoard(cn, (b ?? "").trim()).toLowerCase();
    return allStudents
      .filter((s: any) =>
        classNumberOf(s.class) === cn
        && (!exam.board || boardOf(s.board) === boardOf(exam.board))
        && studentStatus(s.status) === "Active")
      .sort((a: any, b: any) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
  }, [exam, allStudents]);
  // Rebuild only when the exam or the set of students changes — never because some
  // other field of a student record changed while marks are being typed.
  const eligibleKey = eligible.map((s: any) => `${s.id}:${s.name}`).join("|");
  useEffect(() => {
    if (!exam || studentsLoading) return;
    let cancelled = false;
    setRowsLoading(true);
    getDocs(query(collection(db, "marks"), where("examId", "==", exam.id)))
      .then(snap => {
        if (cancelled) return;
        const saved = new Map(snap.docs.map(d => [String(d.data().studentId), { id: d.id, ...d.data() } as any]));
        setRows(eligible.map((s: any) => {
          const m = saved.get(s.id);
          return {
            studentId: s.id,
            studentName: s.name,
            rollNo: s.rollNo ?? "",
            appNo: s.appNo ?? s.applicationNo ?? "",
            markId: m?.id ?? null,
            status: m?.status === "Absent" ? "Absent" as const : "Present" as const,
            marksObtained: m && m.status !== "Absent" && m.marksObtained != null ? Number(m.marksObtained) : null,
            grade: m && m.status !== "Absent" && m.marksObtained != null
              ? calcGrade(Number(m.marksObtained), exam.passMarks, exam.maxMarks) : null,
          };
        }));
      })
      .catch(err => {
        console.error("[MarkEntry] could not load saved marks:", err);
        if (!cancelled) toast({ title: "Could not load saved marks", description: "Showing the class list without them — please reload before saving.", variant: "destructive" });
      })
      .finally(() => { if (!cancelled) setRowsLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam?.id, eligibleKey, studentsLoading]);

  const updateStatus = (studentId: string, present: boolean) => {
    setRows(prev => prev.map(r =>
      r.studentId !== studentId ? r : {
        ...r,
        status: present ? "Present" : "Absent",
        marksObtained: present ? r.marksObtained : null,
        grade: present ? r.grade : null,
      }
    ));
  };

  const updateMarks = (studentId: string, val: string) => {
    if (!exam) return;
    setRows(prev => prev.map(r => {
      if (r.studentId !== studentId) return r;
      if (val === "") return { ...r, marksObtained: null, grade: null };
      const n = Number(val);
      if (n < 0 || n > exam.maxMarks) return r;
      return { ...r, marksObtained: n, grade: calcGrade(n, exam.passMarks, exam.maxMarks) };
    }));
  };

  const [saving, setSaving] = useState(false);

  // Find a student in the list by name, roll number or application number.
  const [studentSearch, setStudentSearch] = useState("");
  const visibleRows = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return rows;
    const qn = q.replace(/[^a-z0-9]/g, "");
    return rows.filter(r => r.studentName.toLowerCase().includes(q)
      || (!!qn && r.rollNo.toLowerCase().replace(/[^a-z0-9]/g, "").includes(qn))
      || (!!qn && r.appNo.toLowerCase().replace(/[^a-z0-9]/g, "").includes(qn)));
  }, [rows, studentSearch]);

  const handleSave = async () => {
    if (!exam || !currentBranch) return;
    setSaving(true);
    try {
      // Only students with a mark or marked Absent are saved — an empty box is
      // left as it is (never saved as 0 over a mark entered earlier).
      const toSave = rows.filter(r => r.status === "Absent" || r.marksObtained !== null);
      if (toSave.length === 0) {
        toast({ title: "Nothing to save", description: "Enter marks (or mark Absent) for at least one student." });
        return;
      }
      const batch = writeBatch(db);
      toSave.forEach(r => {
        const docRef = doc(db, "marks", `${exam.id}_${r.studentId}`);
        batch.set(docRef, {
          examId:        exam.id,
          studentId:     r.studentId,
          studentName:   r.studentName,
          subject:       exam.subject,
          testName:      exam.name,
          date:          exam.date,
          maxMarks:      exam.maxMarks,
          passMarks:     exam.passMarks,
          status:        r.status,
          marksObtained: r.status === "Present" ? (r.marksObtained ?? 0) : 0,
          grade:         r.status === "Present" ? (r.grade ?? null) : null,
          branchId:      currentBranch,
          class:         exam.class,
        });
      });
      await batch.commit();
      logAuditAuto("Update", "marks",
        `Saved marks: "${exam.name}" — ${exam.subject}${exam.class ? `, Class ${String(exam.class).replace(/^class\s*/i, "")}` : ""} — ${toSave.length} student${toSave.length !== 1 ? "s" : ""} (exam id: ${exam.id})`);
      const blank = rows.length - toSave.length;
      toast({ title: "Marks Saved", description: `${exam.name} — ${toSave.length} student${toSave.length !== 1 ? "s" : ""} saved${blank ? ` · ${blank} left empty` : ""}.` });
    } catch (err) {
      console.error("Failed to save marks:", err);
      toast({ title: "Error", description: "Could not save marks.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const presentCount = rows.filter(r => r.status === "Present").length;
  const absentCount  = rows.filter(r => r.status === "Absent").length;
  const enteredCount = rows.filter(r => r.status === "Present" && r.marksObtained !== null).length;
  const passCount    = rows.filter(r => r.grade && r.grade !== "F").length;

  if (examsLoading) {
    return (
      <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
        <SharedHeader title="Mark Entry" />
        <main className="p-8 space-y-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-48 w-full" />
        </main>
      </div>
    );
  }

  if (!exam) {
    return (
      <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
        <SharedHeader title="Mark Entry" />
        <div className="px-4 pt-4 md:px-6 md:pt-6 lg:px-8 lg:pt-8 space-y-6">
          {examPicker}
        </div>
        <main className="p-8 text-center space-y-4">
          <AlertCircle className="h-12 w-12 mx-auto text-amber-400 opacity-60" />
          <p className="text-muted-foreground">
            {examId ? "Exam not found. It may have been deleted." : "Choose an exam above to enter its marks. No exam yet? Schedule one first — even a small class test."}
          </p>
          {examId && (
            <p className="text-xs text-muted-foreground font-mono">ID: {examId}</p>
          )}
          {fetchError && (
            <p className="text-xs text-red-500">Error: {fetchError}</p>
          )}
          <Link href="/admin/examination">
            <Button variant="outline">{examId ? "Back to Exam Schedule" : "Schedule an Exam"}</Button>
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Mark Entry" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/examination" className="hover:text-[#0D7C8F]">Examination</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Mark Entry</span>
        </div>

        {examPicker}

        {/* Exam info banner */}
        <Card className="border-none shadow-sm bg-[#1E2A4A] text-white">
          <CardContent className="p-5 flex flex-wrap gap-6 items-start">
            <div>
              <p className="text-xs text-blue-200 mb-1">Exam</p>
              <p className="text-lg font-bold">{exam.name}</p>
            </div>
            <div>
              <p className="text-xs text-blue-200 mb-1">Class / Subject</p>
              <p className="font-semibold">Class {exam.class} — {exam.subject}</p>
            </div>
            <div>
              <p className="text-xs text-blue-200 mb-1">Date</p>
              <p className="font-semibold">{exam.date}</p>
            </div>
            <div>
              <p className="text-xs text-blue-200 mb-1">Max / Pass</p>
              <p className="font-semibold">{exam.maxMarks} / {exam.passMarks}</p>
            </div>
            <div>
              <p className="text-xs text-blue-200 mb-1">Board</p>
              <p className="font-semibold">{exam.board}</p>
            </div>
          </CardContent>
        </Card>

        {/* Summary cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total Students", value: rows.length,                        color: "text-[#1E2A4A]" },
            { label: "Present",        value: presentCount,                       color: "text-green-600" },
            { label: "Absent",         value: absentCount,                        color: "text-red-500"   },
            { label: "Marks Entered",  value: `${enteredCount}/${presentCount}`,  color: "text-[#0D7C8F]" },
          ].map(card => (
            <Card key={card.label} className="border-none shadow-sm">
              <CardContent className="p-4 flex items-center gap-3">
                <Users className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">{card.label}</p>
                  <p className={`text-xl font-bold ${card.color}`}>{card.value}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Marks table */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b py-3 px-6 flex flex-row items-center justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <CardTitle className="text-base">
                {studentSearch.trim() ? `${visibleRows.length} of ${rows.length} Students` : `${rows.length} Students`}
              </CardTitle>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input autoCapitalize="off" className="h-8 w-60 pl-8 text-sm bg-white" placeholder="Search name, roll no, app no..."
                  value={studentSearch} onChange={e => setStudentSearch(e.target.value)} />
              </div>
            </div>
            {enteredCount > 0 && (
              <span className="text-xs text-muted-foreground">
                Pass: <span className="text-green-600 font-semibold">{passCount}</span> /
                Fail: <span className="text-red-500 font-semibold">{enteredCount - passCount}</span>
              </span>
            )}
          </CardHeader>
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className="w-16">Roll No</TableHead>
                <TableHead>Student Name</TableHead>
                <TableHead className="w-32">Attendance</TableHead>
                <TableHead className="w-36">Marks Obtained</TableHead>
                <TableHead className="w-20">Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {studentsLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">Loading students...</TableCell>
                </TableRow>
              ) : rowsLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">Loading saved marks...</TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                    No active students in Class {classNumberOf(exam.class) || exam.class}{exam.board ? ` · ${exam.board}` : ""}. Check the students&apos; class and board in All Students.
                  </TableCell>
                </TableRow>
              ) : visibleRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">No student matches &ldquo;{studentSearch}&rdquo;.</TableCell>
                </TableRow>
              ) : visibleRows.map(row => (
                <TableRow key={row.studentId} className={row.status === "Absent" ? "bg-slate-50/50 opacity-60" : "hover:bg-slate-50/50"}>
                  <TableCell className="text-xs text-muted-foreground font-mono">
                    {row.rollNo || "—"}
                    {row.appNo && <span className="block text-[10px]">{row.appNo}</span>}
                  </TableCell>
                  <TableCell className="font-medium text-sm text-[#1E2A4A]">{row.studentName}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-semibold ${row.status === "Absent" ? "text-red-500" : "text-muted-foreground"}`}>A</span>
                      <Switch
                        checked={row.status === "Present"}
                        onCheckedChange={checked => updateStatus(row.studentId, checked)}
                      />
                      <span className={`text-xs font-semibold ${row.status === "Present" ? "text-green-600" : "text-muted-foreground"}`}>P</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      className="w-24 h-8 text-sm"
                      min={0}
                      max={exam.maxMarks}
                      value={row.marksObtained ?? ""}
                      onChange={e => updateMarks(row.studentId, e.target.value)}
                      disabled={row.status === "Absent"}
                      placeholder="—"
                    />
                  </TableCell>
                  <TableCell>
                    {row.status === "Absent" ? (
                      <Badge variant="outline" className="text-xs text-red-500 border-red-200 bg-red-50">Absent</Badge>
                    ) : row.grade === null ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : row.grade === "F" ? (
                      <Badge variant="outline" className="text-xs text-red-600 border-red-200 bg-red-50">Fail</Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs text-green-600 border-green-200 bg-green-50">Pass</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="bg-slate-50 border-t px-6 py-3 flex justify-end">
            <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" onClick={handleSave} disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save Marks"}
            </Button>
          </div>
        </Card>


      </main>
    </div>
  );
}
