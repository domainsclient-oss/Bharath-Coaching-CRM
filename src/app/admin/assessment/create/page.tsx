"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import {
  ChevronRight, Plus, BookOpen, Clock, CheckCircle2,
  Trash2, Edit2, Eye, Save, ListChecks, ChevronLeft, BarChart3, FileUp, FileText, X, Loader2, Search,
} from "lucide-react";
import { deleteStoredFile, MAX_UPLOAD_MB, saveStoredFile, uploadProblem } from "@/lib/studyMaterials";
import { hasQuestionPaper, openQuestionPaper, ONLINE_EXAMS } from "@/lib/onlineExam";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose,
} from "@/components/ui/dialog";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument, deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { Question, OnlineExam } from "@/data/assessmentData";
import { examStatus } from "@/lib/onlineExam";
import type { QuestionType, DifficultyLevel } from "@/data/assessmentData";
import { CLASSES as ALL_CLASSES } from "@/config/academics";
import { useClassSubjects } from "@/hooks/use-class-subjects";

// ── constants ──────────────────────────────────────────────────────────────────
// Class 1–12, the one class list used across the CRM.
const CLASSES  = ALL_CLASSES;

const STATUS_STYLE: Record<string, string> = {
  Draft:     "bg-slate-100 text-slate-600 border-slate-200",
  Published: "bg-green-100 text-green-700 border-green-200",
  Live:      "bg-red-100 text-red-700 border-red-200",
  Completed: "bg-blue-100 text-blue-700 border-blue-200",
};

const DIFF_STYLE: Record<string, string> = {
  Easy:   "bg-green-100 text-green-700",
  Medium: "bg-amber-100 text-amber-700",
  Hard:   "bg-red-100 text-red-600",
};

const BLANK_FORM = {
  title: "", class: "", subject: "", dateTime: "",
  durationMins: 30, instructions: "",
  status: "Draft" as "Draft" | "Published",
};

// ── component ──────────────────────────────────────────────────────────────────
export default function OnlineExamPage() {
  const { currentBranch } = useBranch();

  const { data: rawExams, loading: examsLoading } = useFirestoreCollection<OnlineExam>(
    "onlineExams", currentBranch, { orderByField: "dateTime", orderByDir: "desc" },
  );
  // Status from the clock: published exams become Live during their time
  // window and Completed after it. Re-checked every 30 seconds.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const exams = useMemo(
    () => rawExams.map(e => ({ ...e, status: examStatus(e, now) })),
    [rawExams, now],
  );
  const { data: allQuestions, loading: questionsLoading } = useFirestoreCollection<Question>(
    "questions", currentBranch,
  );

  const [showCreate, setShowCreate]     = useState(false);
  const [step, setStep]                 = useState<1 | 2>(1);
  const [form, setForm]                 = useState({ ...BLANK_FORM });
  // Subjects from Academics → Subjects for the chosen class (every subject until a class is picked).
  const { options: classSubjects, all: allSubjects } = useClassSubjects(form.class, undefined, form.subject ? [form.subject] : []);
  const examSubjects = form.class ? classSubjects : allSubjects;
  const [selectedQIds, setSelectedQIds] = useState<string[]>([]);
  const [editingId, setEditingId]       = useState<string | null>(null);
  const [viewExam, setViewExam]         = useState<OnlineExam | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OnlineExam | null>(null);
  const [saving, setSaving]             = useState(false);
  const [deleting, setDeleting]         = useState(false);

  // Question paper (PDF / photo) students can open during the test.
  const [paperFile, setPaperFile]       = useState<File | null>(null);
  const [removePaper, setRemovePaper]   = useState(false);
  const editingExam = editingId ? rawExams.find(e => e.id === editingId) : undefined;
  const keptPaper = !paperFile && !removePaper && editingExam && hasQuestionPaper(editingExam) ? editingExam : undefined;
  const pickPaper = (file?: File) => {
    if (!file) return;
    const problem = uploadProblem(file, true);
    if (problem) { toast({ title: "Can't use this file", description: problem, variant: "destructive" }); return; }
    setPaperFile(file); setRemovePaper(false);
  };

  // Add a question right here (saved to the Question Bank for this class and subject, and ticked).
  const BLANK_Q = { type: "MCQ" as QuestionType, question: "", options: ["", "", "", ""], correctAnswer: "", marks: 1, difficulty: "Medium" as DifficultyLevel };
  const [newQ, setNewQ]       = useState<typeof BLANK_Q | null>(null);
  const [savingQ, setSavingQ] = useState(false);
  const saveNewQuestion = async () => {
    if (!newQ) return;
    const q = newQ.question.trim();
    const opts = newQ.options.map(o => o.trim());
    if (!q) { toast({ title: "Type the question", variant: "destructive" }); return; }
    if (newQ.type === "MCQ" && opts.some(o => !o)) { toast({ title: "Fill all 4 options", variant: "destructive" }); return; }
    if (!newQ.correctAnswer.trim()) { toast({ title: "Choose / type the correct answer", variant: "destructive" }); return; }
    if (!(newQ.marks > 0)) { toast({ title: "Marks must be above 0", variant: "destructive" }); return; }
    setSavingQ(true);
    try {
      const created = await addDocument("questions", {
        type: newQ.type, question: q,
        ...(newQ.type === "MCQ" ? { options: opts } : {}),
        correctAnswer: newQ.correctAnswer.trim(), marks: newQ.marks, difficulty: newQ.difficulty,
        class: form.class, subject: form.subject, branchId: currentBranch,
      });
      setSelectedQIds(prev => [...prev, created.id]);
      toast({ title: "Question added", description: "Saved to the Question Bank and added to this exam." });
      setNewQ(null);
    } catch {
      toast({ title: "Error", description: "Could not save the question.", variant: "destructive" });
    } finally {
      setSavingQ(false);
    }
  };

  // Questions matching selected class
  const availableQs = useMemo(
    () => allQuestions.filter(q => q.class === form.class),
    [allQuestions, form.class],
  );

  const selectedQs   = useMemo(() => availableQs.filter(q => selectedQIds.includes(q.id)), [availableQs, selectedQIds]);
  const questionMarks = selectedQs.reduce((s, q) => s + q.marks, 0);
  // Question paper attached → on-screen questions are optional: with none, students upload
  // an answer sheet and the teacher enters marks out of "Total Marks" (typed here).
  const hasPaper = !!(paperFile || keptPaper);
  const [paperTotal, setPaperTotal] = useState(0);
  const sheetOnly = hasPaper && selectedQIds.length === 0;
  const totalMarks = sheetOnly ? paperTotal : questionMarks;
  const canSave = selectedQIds.length > 0 || (hasPaper && paperTotal > 0);

  const toggleQ = (id: string) =>
    setSelectedQIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const openCreate = () => {
    setForm({ ...BLANK_FORM });
    setSelectedQIds([]);
    setEditingId(null);
    setPaperFile(null); setRemovePaper(false); setNewQ(null); setPaperTotal(0);
    setStep(1);
    setShowCreate(true);
  };

  const openEdit = (exam: OnlineExam) => {
    setForm({
      title: exam.title, class: exam.class, subject: exam.subject,
      dateTime: exam.dateTime, durationMins: exam.durationMins,
      instructions: exam.instructions ?? "",
      // Live / Completed are shown from the clock; the saved status is Published.
      status: exam.status === "Draft" ? "Draft" : "Published",
    });
    setSelectedQIds(exam.questionIds);
    setEditingId(exam.id);
    setPaperFile(null); setRemovePaper(false); setNewQ(null);
    setPaperTotal(exam.questionIds.length ? 0 : Number(exam.totalMarks) || 0);
    setStep(1);
    setShowCreate(true);
  };

  const handleSave = async (status: "Draft" | "Published") => {
    if (!form.title || !form.class || !form.subject || !form.dateTime) {
      toast({ title: "Fill all required fields", variant: "destructive" });
      return;
    }
    if (!canSave) {
      toast(hasPaper
        ? { title: "Enter the Total Marks", description: "With only a question paper, students upload their answer sheet and you mark it out of this.", variant: "destructive" }
        : { title: "Select at least one question", description: "Or attach a question paper in Step 1.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title, class: form.class, subject: form.subject,
        dateTime: form.dateTime, durationMins: form.durationMins,
        instructions: form.instructions || "",
        questionIds: selectedQIds, totalMarks, status,
        branchId: currentBranch,
      };
      let examId = editingId;
      if (editingId) {
        await updateDocument("onlineExams", editingId, payload);
      } else {
        examId = (await addDocument("onlineExams", payload)).id;
      }
      // Question paper: upload the new file (replacing any old one), or remove it.
      let paperFailed = false;
      if (examId && paperFile) {
        try {
          const stored = await saveStoredFile(examId, paperFile, editingExam?.paperChunkCount ?? 0, ONLINE_EXAMS);
          await updateDocument("onlineExams", examId, {
            paperFileName: stored.fileName, paperMime: stored.mimeType, paperSize: stored.size, paperChunkCount: stored.chunkCount,
          });
        } catch (err) { console.error("[question paper]", err); paperFailed = true; }
      } else if (examId && removePaper && editingExam && hasQuestionPaper(editingExam)) {
        await deleteStoredFile(examId, ONLINE_EXAMS).catch(() => {});
        await updateDocument("onlineExams", examId, { paperFileName: "", paperMime: "", paperSize: "", paperChunkCount: 0 });
      }
      toast(paperFailed
        ? { title: "Exam saved, question paper not uploaded", description: "Open the exam's Edit and attach the file again.", variant: "destructive" }
        : editingId
          ? { title: "Exam Updated", description: `${form.title} saved as ${status}.` }
          : { title: status === "Published" ? "Exam Published!" : "Exam Saved as Draft", description: form.title });
      setShowCreate(false);
    } catch {
      toast({ title: "Error", description: "Could not save exam.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDocument("onlineExams", deleteTarget.id);
      if (hasQuestionPaper(deleteTarget)) await deleteStoredFile(deleteTarget.id, ONLINE_EXAMS).catch(() => {});
      toast({ title: "Exam Deleted", description: `"${deleteTarget.title}" removed.` });
    } catch {
      toast({ title: "Error", description: "Could not delete exam.", variant: "destructive" });
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  // KPI — counted from the live status (Draft / Upcoming / Live / Completed).
  const upcoming  = exams.filter(e => e.status === "Published").length;
  const live      = exams.filter(e => e.status === "Live").length;
  const draft     = exams.filter(e => e.status === "Draft").length;
  const completed = exams.filter(e => e.status === "Completed").length;
  // Click a card to show only those exams.
  const [statusView, setStatusView] = useState<"All" | "Published" | "Live" | "Draft" | "Completed">("All");
  // Search + class / subject filters on the exam list (combined with the status card).
  const [search, setSearch]               = useState("");
  const [classFilter, setClassFilter]     = useState("All");
  const [subjectFilter, setSubjectFilter] = useState("All");
  // Subjects that have exams (for the chosen class, if any).
  const subjectOptions = useMemo(
    () => Array.from(new Set(
      exams.filter(e => classFilter === "All" || e.class === classFilter).map(e => e.subject).filter(Boolean),
    )).sort(),
    [exams, classFilter],
  );
  const filtersOn = !!search.trim() || classFilter !== "All" || subjectFilter !== "All";
  const clearFilters = () => { setSearch(""); setClassFilter("All"); setSubjectFilter("All"); };
  const shownExams = useMemo(() => {
    const q = search.trim().toLowerCase();
    return exams.filter(e =>
      (statusView === "All" || e.status === statusView) &&
      (classFilter === "All" || e.class === classFilter) &&
      (subjectFilter === "All" || e.subject === subjectFilter) &&
      (!q || e.title.toLowerCase().includes(q) || (e.subject ?? "").toLowerCase().includes(q)),
    );
  }, [exams, statusView, classFilter, subjectFilter, search]);

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Online Exam" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/assessment" className="hover:text-[#0D7C8F]">Assessment</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Online Exam</span>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2 className="text-2xl font-bold text-[#1E2A4A]">Online Exams</h2>
          <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Create Exam
          </Button>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {([
            { label: "Total Exams", sub: "all exams",               value: exams.length, view: "All",       color: "text-[#1E2A4A]", bg: "bg-blue-100",  icon: BookOpen     },
            { label: "Upcoming",    sub: "published, not started", value: upcoming,     view: "Published", color: "text-green-600", bg: "bg-green-100", icon: CheckCircle2 },
            { label: "Live Now",    sub: "students taking it",     value: live,         view: "Live",      color: "text-red-600",   bg: "bg-red-100",   icon: Eye          },
            { label: "Completed",   sub: "exam time is over",      value: completed,    view: "Completed", color: "text-[#0D7C8F]", bg: "bg-teal-100",  icon: CheckCircle2 },
            { label: "Draft",       sub: "not published yet",      value: draft,        view: "Draft",     color: "text-slate-600", bg: "bg-slate-100", icon: Edit2        },
          ] as const).map(c => {
            const Icon = c.icon;
            const active = statusView === c.view && c.view !== "All";
            return (
              <Card key={c.label} role="button" tabIndex={0}
                title={c.view === "All" ? "Show all exams" : `Show ${c.label.toLowerCase()} exams`}
                onClick={() => setStatusView(c.view === statusView ? "All" : c.view)}
                onKeyDown={e => { if (e.key === "Enter") setStatusView(c.view === statusView ? "All" : c.view); }}
                className={`border-none shadow-sm cursor-pointer transition-shadow hover:shadow-md ${active ? "ring-2 ring-[#0D7C8F]/40" : ""}`}>
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`h-9 w-9 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-4 w-4 ${c.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    <p className={`text-2xl font-bold ${c.color}`}>{examsLoading ? "—" : c.value}</p>
                    <p className="text-[10px] text-muted-foreground">{c.sub}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Exam List */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b py-3 px-6 space-y-0 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <CardTitle className="text-base">
              {examsLoading ? "Loading..." : `${shownExams.length} Exam${shownExams.length !== 1 ? "s" : ""}${statusView !== "All" ? ` · ${statusView === "Published" ? "Upcoming" : statusView}` : ""}`}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search exam title or subject…" className="h-9 w-56 pl-8 bg-white"
                  value={search} onChange={e => setSearch(e.target.value)} />
              </div>
              <Select value={classFilter} onValueChange={v => {
                setClassFilter(v);
                // Drop the subject filter if that class has no exams in it.
                if (subjectFilter !== "All" && v !== "All" && !exams.some(e => e.class === v && e.subject === subjectFilter)) setSubjectFilter("All");
              }}>
                <SelectTrigger className="h-9 w-36 bg-white"><SelectValue placeholder="Class" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Classes</SelectItem>
                  {CLASSES.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={subjectFilter} onValueChange={setSubjectFilter}>
                <SelectTrigger className="h-9 w-40 bg-white"><SelectValue placeholder="Subject" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Subjects</SelectItem>
                  {subjectOptions.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
              {filtersOn && (
                <Button variant="ghost" size="sm" className="h-9 gap-1 text-muted-foreground" onClick={clearFilters}>
                  <X className="h-4 w-4" /> Clear
                </Button>
              )}
            </div>
          </CardHeader>

          {examsLoading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Exam Title</TableHead>
                  <TableHead>Class / Subject</TableHead>
                  <TableHead className="text-center">Questions</TableHead>
                  <TableHead className="text-center">Marks</TableHead>
                  <TableHead className="text-center">Duration</TableHead>
                  <TableHead>Scheduled</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownExams.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                      {filtersOn
                        ? <>No exams match your search / filters. <button className="text-[#0D7C8F] underline" onClick={clearFilters}>Clear filters</button></>
                        : statusView === "All" ? "No exams yet. Click \"Create Exam\" to get started." : "No exams in this group. Click the card again to show all exams."}
                    </TableCell>
                  </TableRow>
                ) : shownExams.map(exam => (
                  <TableRow key={exam.id} className="hover:bg-slate-50/50">
                    <TableCell className="font-medium text-sm text-[#1E2A4A]">{exam.title}</TableCell>
                    <TableCell className="text-sm">Class {exam.class} • {exam.subject}</TableCell>
                    <TableCell className="text-center font-semibold">{exam.questionIds.length}</TableCell>
                    <TableCell className="text-center font-semibold text-[#0D7C8F]">{exam.totalMarks}</TableCell>
                    <TableCell className="text-center text-sm">
                      <div className="flex items-center justify-center gap-1 text-muted-foreground">
                        <Clock className="h-3 w-3" /> {exam.durationMins} min
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(exam.dateTime).toLocaleString("en-IN", {
                        day: "numeric", month: "short", year: "numeric",
                        hour: "2-digit", minute: "2-digit",
                      })}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant="outline" className={`text-xs ${STATUS_STYLE[exam.status]}`}>{exam.status === "Published" ? "Upcoming" : exam.status}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-600 hover:bg-slate-100 hover:text-[#1E2A4A]" title="View" onClick={() => setViewExam(exam)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                        {exam.status !== "Draft" && (
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-[#0D7C8F] hover:bg-teal-50 hover:text-[#0A6474]" asChild title="Results">
                            <Link href={`/admin/assessment/results/${exam.id}`}><BarChart3 className="h-4 w-4" /></Link>
                          </Button>
                        )}
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-600 hover:bg-amber-50 hover:text-amber-700" title="Edit"
                          onClick={() => openEdit(exam)} disabled={exam.status === "Completed" || exam.status === "Live"}>
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-red-400 hover:bg-red-50 hover:text-red-600" title="Delete"
                          onClick={() => setDeleteTarget(exam)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        {/* ── Create / Edit Dialog ── */}
        <Dialog open={showCreate} onOpenChange={v => { if (!v) setShowCreate(false); }}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {editingId ? "Edit Exam" : "Create New Exam"}
                <Badge variant="outline" className="text-xs">Step {step} of 2</Badge>
              </DialogTitle>
            </DialogHeader>

            {/* Step indicator */}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className={cn("flex items-center gap-1.5 font-medium", step === 1 ? "text-[#1E2A4A]" : "text-muted-foreground")}>
                <span className={cn("h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold", step === 1 ? "bg-[#1E2A4A] text-white" : "bg-green-100 text-green-600")}>
                  {step > 1 ? "✓" : "1"}
                </span>
                Exam Details
              </span>
              <div className="flex-1 h-px bg-slate-200" />
              <span className={cn("flex items-center gap-1.5 font-medium", step === 2 ? "text-[#1E2A4A]" : "text-muted-foreground")}>
                <span className={cn("h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold", step === 2 ? "bg-[#1E2A4A] text-white" : "bg-slate-100 text-slate-400")}>2</span>
                Select Questions
              </span>
            </div>

            {/* Step 1 */}
            {step === 1 && (
              <div className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <Label>Exam Title *</Label>
                  <Input placeholder="e.g. Physics Unit Test — Chapter 1"
                    value={form.title} onChange={e => setForm(p => ({ ...p, title: e.target.value }))} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label>Class *</Label>
                    <Select value={form.class} onValueChange={v => { setForm(p => ({ ...p, class: v })); setSelectedQIds([]); }}>
                      <SelectTrigger><SelectValue placeholder="Select class..." /></SelectTrigger>
                      <SelectContent>{CLASSES.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Subject *</Label>
                    <Select value={form.subject} onValueChange={v => setForm(p => ({ ...p, subject: v }))}>
                      <SelectTrigger><SelectValue placeholder="Select subject..." /></SelectTrigger>
                      <SelectContent>{examSubjects.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label>Date & Time *</Label>
                    <Input type="datetime-local" value={form.dateTime}
                      onChange={e => setForm(p => ({ ...p, dateTime: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Duration (minutes) *</Label>
                    <Input type="number" min={5} value={form.durationMins}
                      onChange={e => setForm(p => ({ ...p, durationMins: Number(e.target.value) }))} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Instructions for Students</Label>
                  <Textarea rows={3} placeholder="e.g. Read all questions carefully. No negative marking."
                    value={form.instructions} onChange={e => setForm(p => ({ ...p, instructions: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Question Paper <span className="font-normal text-muted-foreground">(optional — PDF or photo, up to {MAX_UPLOAD_MB} MB)</span></Label>
                  {paperFile || keptPaper ? (
                    <div className="flex items-center gap-2 rounded-md border bg-slate-50 px-3 py-2 text-sm">
                      <FileText className="h-4 w-4 text-[#0D7C8F] flex-shrink-0" />
                      <span className="truncate flex-1">{paperFile ? paperFile.name : keptPaper?.paperFileName}</span>
                      <span className="text-xs text-muted-foreground">{paperFile ? `${(paperFile.size / 1024 / 1024).toFixed(1)} MB` : keptPaper?.paperSize}</span>
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7" title="Remove"
                        onClick={() => { setPaperFile(null); if (keptPaper) setRemovePaper(true); }}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed px-3 py-4 text-sm text-muted-foreground hover:border-[#0D7C8F] hover:text-[#0D7C8F]">
                      <FileUp className="h-4 w-4" /> Upload question paper
                      <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden"
                        onChange={e => { pickPaper(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                  )}
                  <p className="text-[11px] text-muted-foreground">Students can open it during the test. Answers are still given on screen (Step 2 questions).</p>
                </div>
              </div>
            )}

            {/* Step 2 */}
            {step === 2 && (
              <div className="space-y-3 py-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">
                    {questionsLoading
                      ? "Loading questions..."
                      : `Questions for Class ${form.class} — ${availableQs.length} available`}
                  </p>
                  <div className="flex items-center gap-3 text-sm">
                    <span>Selected: <strong className="text-[#1E2A4A]">{selectedQIds.length}</strong></span>
                    <span>Total Marks: <strong className="text-[#0D7C8F]">{totalMarks}</strong></span>
                  </div>
                </div>

                {/* Question paper attached: questions are optional */}
                {hasPaper && (
                  <div className="rounded-lg border border-[#0D7C8F]/30 bg-teal-50/40 p-3 text-sm space-y-2">
                    <p className="font-semibold text-[#1E2A4A]">Question paper attached — on-screen questions are optional.</p>
                    {sheetOnly ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <Label className="text-xs">Total Marks *</Label>
                        <Input type="number" min={1} className="h-8 w-28" value={paperTotal || ""} placeholder="e.g. 50"
                          onChange={e => setPaperTotal(Number(e.target.value))} />
                        <span className="text-[11px] text-muted-foreground">
                          Students open the paper, write the answers and upload a photo / PDF of the answer sheet. You enter the marks on the Results page.
                        </span>
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">With questions selected, students answer on screen and it is marked automatically; the paper is for reference.</p>
                    )}
                  </div>
                )}

                {/* Add a new question for this class and subject without leaving the exam */}
                {newQ ? (
                  <div className="rounded-lg border border-[#0D7C8F]/30 bg-teal-50/30 p-3 space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Type</Label>
                        <Select value={newQ.type} onValueChange={v => setNewQ(q => q && { ...q, type: v as QuestionType, correctAnswer: "" })}>
                          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                          <SelectContent>{(["MCQ", "True/False", "Short Answer"] as QuestionType[]).map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Marks</Label>
                        <Input type="number" min={1} className="h-9" value={newQ.marks} onChange={e => setNewQ(q => q && { ...q, marks: Number(e.target.value) })} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Difficulty</Label>
                        <Select value={newQ.difficulty} onValueChange={v => setNewQ(q => q && { ...q, difficulty: v as DifficultyLevel })}>
                          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                          <SelectContent>{(["Easy", "Medium", "Hard"] as DifficultyLevel[]).map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Question</Label>
                      <Textarea rows={2} value={newQ.question} onChange={e => setNewQ(q => q && { ...q, question: e.target.value })} placeholder="Type the question…" />
                    </div>
                    {newQ.type === "MCQ" && (
                      <div className="grid grid-cols-2 gap-2">
                        {newQ.options.map((o, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <input type="radio" name="newq-correct" className="accent-[#0D7C8F]" title="Correct answer"
                              checked={newQ.correctAnswer === String(i)} onChange={() => setNewQ(q => q && { ...q, correctAnswer: String(i) })} />
                            <Input className="h-8" placeholder={`Option ${String.fromCharCode(65 + i)}`} value={o}
                              onChange={e => setNewQ(q => q && { ...q, options: q.options.map((x, j) => (j === i ? e.target.value : x)) })} />
                          </div>
                        ))}
                        <p className="col-span-2 text-[11px] text-muted-foreground">Tick the circle next to the correct option.</p>
                      </div>
                    )}
                    {newQ.type === "True/False" && (
                      <div className="flex gap-4 text-sm">
                        {["True", "False"].map(v => (
                          <label key={v} className="flex items-center gap-1.5">
                            <input type="radio" name="newq-tf" className="accent-[#0D7C8F]" checked={newQ.correctAnswer === v}
                              onChange={() => setNewQ(q => q && { ...q, correctAnswer: v })} /> {v} is correct
                          </label>
                        ))}
                      </div>
                    )}
                    {newQ.type === "Short Answer" && (
                      <div className="space-y-1">
                        <Label className="text-xs">Correct answer</Label>
                        <Input value={newQ.correctAnswer} onChange={e => setNewQ(q => q && { ...q, correctAnswer: e.target.value })} placeholder="Model answer (matched when marking)" />
                      </div>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setNewQ(null)} disabled={savingQ}>Cancel</Button>
                      <Button size="sm" className="bg-[#0D7C8F] hover:bg-[#1E2A4A] gap-1.5" onClick={saveNewQuestion} disabled={savingQ}>
                        {savingQ ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add to exam
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="outline" size="sm" className="gap-1.5 border-dashed border-[#0D7C8F] text-[#0D7C8F]" onClick={() => setNewQ({ ...BLANK_Q, options: ["", "", "", ""] })}>
                    <Plus className="h-4 w-4" /> Add Question
                  </Button>
                )}

                {questionsLoading ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}
                  </div>
                ) : availableQs.length === 0 ? (
                  <div className="h-32 flex items-center justify-center text-muted-foreground text-sm border rounded-lg bg-slate-50">
                    No questions for Class {form.class} yet — use &ldquo;Add Question&rdquo; above.
                  </div>
                ) : (
                  <div className="border rounded-lg overflow-hidden">
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead className="w-10"></TableHead>
                          <TableHead>Question</TableHead>
                          <TableHead className="w-24">Type</TableHead>
                          <TableHead className="w-16 text-center">Marks</TableHead>
                          <TableHead className="w-20 text-center">Difficulty</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {availableQs.map(q => (
                          <TableRow
                            key={q.id}
                            className={cn("cursor-pointer hover:bg-slate-50/50", selectedQIds.includes(q.id) && "bg-blue-50/40")}
                            onClick={() => toggleQ(q.id)}
                          >
                            <TableCell>
                              <Checkbox
                                checked={selectedQIds.includes(q.id)}
                                onCheckedChange={() => toggleQ(q.id)}
                                onClick={e => e.stopPropagation()}
                              />
                            </TableCell>
                            <TableCell className="text-sm font-medium text-[#1E2A4A] max-w-xs">
                              <p className="line-clamp-2">{q.question}</p>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-xs">{q.type}</Badge>
                            </TableCell>
                            <TableCell className="text-center font-semibold text-[#0D7C8F]">{q.marks}</TableCell>
                            <TableCell className="text-center">
                              <Badge className={`text-xs ${DIFF_STYLE[q.difficulty]}`}>{q.difficulty}</Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            )}

            <DialogFooter className="flex items-center justify-between flex-row w-full pt-2 gap-3">
              {step === 1 ? (
                <>
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <Button
                    className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2"
                    onClick={() => setStep(2)}
                    disabled={!form.title || !form.class || !form.subject || !form.dateTime}
                  >
                    <ListChecks className="h-4 w-4" /> Select Questions
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" className="gap-2" onClick={() => setStep(1)}>
                    <ChevronLeft className="h-4 w-4" /> Back
                  </Button>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => handleSave("Draft")}
                      disabled={!canSave || saving}>
                      Save as Draft
                    </Button>
                    <Button className="bg-[#0D7C8F] hover:bg-[#1E2A4A] gap-2"
                      onClick={() => handleSave("Published")}
                      disabled={!canSave || saving}>
                      <Save className="h-4 w-4" />
                      {saving ? "Saving..." : "Publish Exam"}
                    </Button>
                  </div>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* View Dialog */}
        <Dialog open={!!viewExam} onOpenChange={v => { if (!v) setViewExam(null); }}>
          {viewExam && (
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>{viewExam.title}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 py-2 text-sm">
                <div className="grid grid-cols-2 gap-3 bg-slate-50 rounded-lg p-4">
                  {([
                    ["Class",         `Class ${viewExam.class}`],
                    ["Subject",       viewExam.subject],
                    ["Duration",      `${viewExam.durationMins} minutes`],
                    ["Total Marks",   viewExam.totalMarks],
                    ["Questions",     viewExam.questionIds.length],
                    ["Status",        viewExam.status],
                  ] as [string, string | number][]).map(([k, v]) => (
                    <div key={k}>
                      <p className="text-xs text-muted-foreground">{k}</p>
                      <p className="font-semibold text-[#1E2A4A]">{v}</p>
                    </div>
                  ))}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Scheduled</p>
                  <p className="font-medium">
                    {new Date(viewExam.dateTime).toLocaleString("en-IN", { dateStyle: "full", timeStyle: "short" })}
                  </p>
                </div>
                {hasQuestionPaper(viewExam) && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">Question Paper</p>
                    <Button variant="outline" size="sm" className="gap-1.5"
                      onClick={() => openQuestionPaper(viewExam).catch(err => toast({ title: "Could not open", description: err?.message, variant: "destructive" }))}>
                      <FileText className="h-4 w-4" /> {viewExam.paperFileName || "Open"} {viewExam.paperSize ? `(${viewExam.paperSize})` : ""}
                    </Button>
                  </div>
                )}
                {viewExam.instructions && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">Instructions</p>
                    <p className="text-muted-foreground">{viewExam.instructions}</p>
                  </div>
                )}
              </div>
              <DialogFooter>
                <DialogClose asChild><Button variant="outline">Close</Button></DialogClose>
                {viewExam.status !== "Completed" && viewExam.status !== "Live" && (
                  <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F]"
                    onClick={() => { openEdit(viewExam); setViewExam(null); }}>
                    <Edit2 className="h-4 w-4 mr-2" /> Edit
                  </Button>
                )}
              </DialogFooter>
            </DialogContent>
          )}
        </Dialog>

        {/* Confirm Delete Dialog */}
        <Dialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Delete Exam</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete <span className="font-semibold text-foreground">"{deleteTarget?.title}"</span>? This cannot be undone.
            </p>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
                {deleting ? "Deleting..." : "Delete"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </main>
    </div>
  );
}
