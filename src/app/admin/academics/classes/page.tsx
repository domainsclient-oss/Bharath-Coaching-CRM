"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { useBatchSubjects } from "@/hooks/useBatchSubjects";
import { classSubjectOptions } from "@/hooks/use-class-subjects";
import { hasClassBatches } from "@/lib/classBatches";
import type { SubjectDoc } from "@/lib/subjects";
import { Checkbox } from "@/components/ui/checkbox";
import { cleanClassBatch } from "@/lib/classBatches";
import Link from "next/link";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Plus, Search, ChevronRight, Pencil, Trash2, Users, LayoutGrid,
  GraduationCap, AlertTriangle, Wifi, WifiOff, User,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { SubjectsManager } from "@/components/academics/subjects-manager";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useBranch } from "@/context/BranchContext";
import { toast } from "@/hooks/use-toast";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument, deleteDocument } from "@/services/firestoreService";
import { BOARDS, BOARD_FILTER_OPTIONS } from "@/config/boards";
import {
  CLASSES, CLASS_FILTER_OPTIONS, MODES, MODE_FILTER_OPTIONS,
  classLabel, batchClassNumber, batchLabel, batchKey, BATCH_NUMBERS,
  ALL_BOARDS, isCommonBoardClass, teachingBoard, classNumberOf,
} from "@/config/academics";

const MODE_COLORS: Record<string, string> = {
  "Offline":    "bg-[#1E2A4A] text-white",
  "Online":     "bg-[#0D7C8F] text-white",
  "One to One": "bg-rose-600 text-white",
};

const MODE_ICONS: Record<string, typeof Wifi> = {
  "Offline":    WifiOff,
  "Online":     Wifi,
  "One to One": User,
};

/** A batch. Stored in the `classes` collection, which other pages also read. */
interface BatchDoc {
  id: string;
  name: string;          // always "Class N" — attendance and leads read the grade from it
  classNumber?: string;  // absent on records made before batches
  board: string;
  mode: string;
  /** Optional batch of the class ("1" | "2" | "3"); "" / absent = not split. */
  batchNo?: string;
  branchId: string;
}

interface StudentDoc {
  id: string;
  name?: string;
  /** Batch the student is in ("1" | "2" | "3"), for a class split into batches */
  classBatch?: string;
  class?: string;
  board?: string;
  mode?: string;
  status?: string;
}

const EMPTY_FORM = { classNumber: "", board: BOARDS[0], mode: MODES[0], batchNo: "" };
const NO_BATCH = "__none__";

/** A record made before batches that no longer fits Class 1–12 × board × mode. */
function needsUpdate(b: BatchDoc): boolean {
  const n = batchClassNumber(b);
  return (
    !CLASSES.includes(n) ||
    // Classes 1–5 are one batch for every board; above that the board must be a listed one.
    (isCommonBoardClass(n) ? b.board !== ALL_BOARDS : !BOARDS.includes(b.board)) ||
    !MODES.includes(b.mode) ||
    b.name !== classLabel(n)
  );
}

export default function BatchManagementPage() {
  const { currentBranch } = useBranch();

  const { data: batches, loading } = useFirestoreCollection<BatchDoc>("classes", currentBranch);
  const { data: students, loading: studentsLoading } = useFirestoreCollection<StudentDoc>("students", currentBranch);
  // Warnings wait for both lists: before batches arrive, every student would look "not in any batch".
  const ready = !loading && !studentsLoading;

  const [search,      setSearch]      = useState("");
  const [classFilter, setClassFilter] = useState("All");
  const [boardFilter, setBoardFilter] = useState("All");
  const [modeFilter,  setModeFilter]  = useState("All");

  const [isOpen,     setIsOpen]     = useState(false);
  const [editing,    setEditing]    = useState<BatchDoc | null>(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [deleting,   setDeleting]   = useState<BatchDoc | null>(null);
  const [saving,     setSaving]     = useState(false);

  // Active students (same rule as the Students page; "active" in any case counts).
  const activeStudents = useMemo(() =>
    students.filter(s => (s.status ?? "Active").trim().toLowerCase() === "active"), [students]);

  // Active students per Class + Board + Mode — counted, never typed in.
  // "Class 10" / "10th" / "10" all mean grade 10; a student with no mode saved is Offline (the form's default).
  // A class split into batches (records with a Batch) counts its students per batch.
  const splitKeys = useMemo(() => new Set(batches.filter(b => b.batchNo)
    .map(b => batchKey(batchClassNumber(b), teachingBoard(batchClassNumber(b), b.board), b.mode))), [batches]);
  const recordKey = (b: BatchDoc) => batchKey(batchClassNumber(b), teachingBoard(batchClassNumber(b), b.board), b.mode, b.batchNo ?? "");
  const studentKey = (s: StudentDoc) => {
    const n = classNumberOf(s.class);
    if (!n) return "";
    const board = teachingBoard(n, (s.board ?? "").trim()), mode = (s.mode ?? "").trim() || "Offline";
    const split = splitKeys.has(batchKey(n, board, mode));
    return batchKey(n, board, mode, split ? cleanClassBatch(s.classBatch) : "");
  };
  const studentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    activeStudents.forEach(s => {
      const key = studentKey(s);
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStudents, splitKeys]);

  const countFor = (b: BatchDoc) => studentCounts.get(recordKey(b)) ?? 0;

  // Class 1 → 12, then the order boards and modes are listed in config.
  const sorted = useMemo(() => {
    const rank = (list: readonly string[], v: string) => {
      const i = list.indexOf(v);
      return i < 0 ? list.length : i;
    };
    return [...batches].sort((a, b) =>
      (Number(batchClassNumber(a)) || 99) - (Number(batchClassNumber(b)) || 99) ||
      rank(BOARDS, a.board) - rank(BOARDS, b.board) ||
      rank(MODES, a.mode) - rank(MODES, b.mode) ||
      Number(a.batchNo || 0) - Number(b.batchNo || 0)
    );
  }, [batches]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sorted.filter(b =>
      (!q || batchLabel(b).toLowerCase().includes(q)) &&
      (classFilter === "All" || batchClassNumber(b) === classFilter) &&
      // A Class 1–5 batch serves every board, so it shows under each board filter.
      (boardFilter === "All" || b.board === boardFilter || b.board === ALL_BOARDS) &&
      (modeFilter  === "All" || b.mode  === modeFilter)
    );
  }, [sorted, search, classFilter, boardFilter, modeFilter]);

  const kpi = useMemo(() => ({
    batches:       batches.length,
    classesCovered: new Set(batches.map(batchClassNumber).filter(n => CLASSES.includes(n))).size,
    students:      activeStudents.length,
    needsUpdate:   batches.filter(needsUpdate).length,
  }), [batches, activeStudents]);

  // Active students whose Class + Board + Mode has no batch on this page.
  const withoutBatch = useMemo(() => {
    const keys = new Set(batches.map(recordKey));
    return activeStudents.filter(s => !keys.has(studentKey(s)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batches, activeStudents]);

  // Duplicate check for the dialog. The batch being edited doesn't clash with itself.
  // Not checked while saving or closing: the list already holds the batch just
  // saved, which would otherwise "clash" with itself for a moment.
  const findClash = (f: typeof form, list: BatchDoc[], editingId?: string) => {
    if (!f.classNumber) return null;
    const key = batchKey(f.classNumber, teachingBoard(f.classNumber, f.board), f.mode, f.batchNo);
    return list.find(b => b.id !== editingId && recordKey(b) === key) ?? null;
  };
  const clashesWith = useMemo(() =>
    !isOpen || saving ? null : findClash(form, batches, editing?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batches, form, editing, isOpen, saving]);
  // Blocks a second click before React has re-rendered the disabled button.
  const savingRef = useRef(false);

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setIsOpen(true);
  };

  const openEdit = (b: BatchDoc) => {
    const n = batchClassNumber(b);
    setEditing(b);
    // Legacy values that aren't in the lists are left blank / defaulted so the
    // admin has to pick a valid one — that's what fixes a "Needs update" row.
    setForm({
      classNumber: CLASSES.includes(n) ? n : "",
      board:       isCommonBoardClass(n) ? ALL_BOARDS : BOARDS.includes(b.board) ? b.board : BOARDS[0],
      mode:        MODES.includes(b.mode) ? b.mode : MODES[0],
      batchNo:     cleanClassBatch(b.batchNo),
    });
    setIsOpen(true);
  };

  // ── Batch Subjects: which subjects each split class's batches are for ──────
  const { data: subjectDocs } = useFirestoreCollection<SubjectDoc>("subjects", currentBranch);
  const { subjectsFor, save: saveBatchSubjects } = useBatchSubjects(currentBranch);
  /** Every class + board that is split into batches (records with a Batch; Class 10 always). */
  const splitClasses = useMemo(() => {
    const m = new Map<string, { cn: string; board: string }>();
    batches.forEach(b => {
      const cn = batchClassNumber(b);
      if (!cn || !(b.batchNo || hasClassBatches(cn))) return;
      const board = teachingBoard(cn, b.board);
      m.set(`${cn}|${board}`, { cn, board });
    });
    return [...m.values()].sort((a, b) => Number(a.cn) - Number(b.cn) || a.board.localeCompare(b.board));
  }, [batches]);
  const [subjEdit, setSubjEdit] = useState<{ cn: string; board: string; picked: string[] } | null>(null);
  const [subjSaving, setSubjSaving] = useState(false);
  const subjOptions = subjEdit ? classSubjectOptions(subjectDocs, batches, subjEdit.cn, subjEdit.board).options : [];
  const openSubjEdit = (cn: string, board: string) =>
    setSubjEdit({ cn, board, picked: subjectsFor(cn, board).subjects ?? [] });
  const saveSubjEdit = async () => {
    if (!subjEdit) return;
    setSubjSaving(true);
    try {
      // Every subject ticked = "all subjects" (saved as an empty list).
      const all = subjOptions.length > 0 && subjOptions.every(o => subjEdit.picked.includes(o));
      await saveBatchSubjects(subjEdit.cn, subjEdit.board, all ? [] : subjEdit.picked);
      toast({ title: "Batch subjects saved", description: `${classLabel(subjEdit.cn)} · ${subjEdit.board}` });
      setSubjEdit(null);
    } catch (err: any) {
      toast({ title: "Could not save", description: err?.message, variant: "destructive" });
    } finally {
      setSubjSaving(false);
    }
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    if (loading) {
      toast({ title: "Please wait", description: "Batches are still loading." });
      return;
    }
    if (!form.classNumber) {
      toast({ title: "Select a class", variant: "destructive" });
      return;
    }
    // Checked again here, against the latest list, so a duplicate can never be saved.
    const clash = findClash(form, batches, editing?.id);
    if (clash) {
      toast({
        title: "Batch already exists",
        description: `${batchLabel(clash)} is already set up.`,
        variant: "destructive",
      });
      return;
    }

    const payload = {
      name:        classLabel(form.classNumber),
      classNumber: form.classNumber,
      board:       teachingBoard(form.classNumber, form.board),
      mode:        form.mode,
      batchNo:     form.batchNo,   // "" = not split into batches
    };
    const label = batchLabel(payload);

    savingRef.current = true;
    setSaving(true);
    try {
      if (editing) {
        await updateDocument("classes", editing.id, payload);
        toast({ title: "Batch Updated", description: label });
      } else {
        await addDocument("classes", { ...payload, branchId: currentBranch });
        toast({ title: "Batch Added", description: label });
      }
      setIsOpen(false);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not save batch." });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (!deleting) return;
    try {
      await deleteDocument("classes", deleting.id);
      toast({ title: "Batch Deleted", description: batchLabel(deleting), variant: "destructive" });
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not delete batch." });
    }
    setDeleting(null);
  };

  // Classes and Subjects share this page (Subjects was its own menu before).
  // ?tab=subjects opens the Subjects tab directly.
  const [tab, setTab] = useState<"classes" | "subjects">("classes");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "subjects") setTab("subjects");
  }, []);
  const switchTab = (t: "classes" | "subjects") => {
    setTab(t);
    window.history.replaceState(null, "", t === "subjects" ? "?tab=subjects" : window.location.pathname);
  };

  const hasFilters = !!search || classFilter !== "All" || boardFilter !== "All" || modeFilter !== "All";

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Classes & Subjects" />

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/academics" className="hover:text-[#0D7C8F]">Academics</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">{tab === "subjects" ? "Subjects" : "Classes"}</span>
        </div>

        <div className="inline-flex rounded-lg border bg-white p-1 shadow-sm">
          {([["classes", "Classes"], ["subjects", "Subjects"]] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => switchTab(key)}
              className={cn("px-4 py-1.5 text-sm font-medium rounded-md transition-colors",
                tab === key ? "bg-[#1E2A4A] text-white" : "text-slate-600 hover:bg-slate-100")}>
              {label}
            </button>
          ))}
        </div>

        {tab === "subjects" ? <SubjectsManager /> : (<>

        <div>
          <h2 className="text-2xl font-bold text-[#1E2A4A]">Batches</h2>
          <p className="text-xs text-muted-foreground">
            A batch is one Class + Board + Mode, e.g. Class 10 - CBSE - Offline.
          </p>
        </div>

        {/* KPI — a wrong batch can't be saved any more, so there is no "Needs Update" card;
            an old wrong record still shows the warning below and a badge on its row. */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {[
            { label: "Total Batches",   value: String(kpi.batches),              icon: LayoutGrid,     color: "text-[#1E2A4A]", bg: "bg-blue-100" },
            { label: "Classes Covered", value: `${kpi.classesCovered} / ${CLASSES.length}`, icon: GraduationCap, color: "text-blue-600", bg: "bg-blue-100" },
            { label: "Active Students", value: String(kpi.students),             icon: Users,          color: "text-teal-600",  bg: "bg-teal-100",
              note: ready && withoutBatch.length > 0 ? `${withoutBatch.length} not in any batch` : undefined },
          ].map((c) => {
            const Icon = c.icon;
            return (
              <Card key={c.label} className="border-none shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`h-10 w-10 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-5 w-5 ${c.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    <p className={`text-2xl font-bold ${c.color}`}>{c.value}</p>
                    {"note" in c && c.note && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <button type="button" className="text-[10px] text-amber-600 underline underline-offset-2 hover:text-amber-700">{c.note}</button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-80 p-0">
                          <div className="border-b px-3 py-2">
                            <p className="text-xs font-semibold text-[#1E2A4A]">Active students not in any batch</p>
                            <p className="text-[10px] text-muted-foreground">No batch here has the same Class + Board + Mode. Add that batch, or correct the student&apos;s details.</p>
                          </div>
                          <ul className="max-h-64 overflow-y-auto divide-y">
                            {withoutBatch.map(s => {
                              const n = classNumberOf(s.class);
                              return (
                                <li key={s.id}>
                                  <Link href={`/admin/students/${s.id}`} className="block px-3 py-2 hover:bg-[#0D7C8F]/10">
                                    <p className="text-xs font-semibold text-[#1E2A4A]">{s.name || "Unnamed student"}</p>
                                    <p className="text-[11px] text-muted-foreground">
                                      {n ? classLabel(n) : <span className="text-red-600">No class</span>}
                                      {" · "}{s.board?.trim() || <span className="text-red-600">No board</span>}
                                      {" · "}{s.mode?.trim() || "Offline"}
                                    </p>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {ready && kpi.needsUpdate > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
            <p>
              {kpi.needsUpdate} older record{kpi.needsUpdate !== 1 ? "s don't" : " doesn't"} fit
              Class 1–12 with a listed board and mode. Click the pencil on each row marked
              <span className="font-semibold"> Needs update</span> and pick valid values.
            </p>
          </div>
        )}

        {/* Filters + Add */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input autoCapitalize="off" placeholder="Search batches..." className="pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" onClick={openAdd}>
                <Plus className="h-4 w-4" /> Add Batch
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select value={classFilter} onValueChange={setClassFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CLASS_FILTER_OPTIONS.map(c => (
                    <SelectItem key={c} value={c}>{c === "All" ? "All Classes" : classLabel(c)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={boardFilter} onValueChange={setBoardFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BOARD_FILTER_OPTIONS.map(b => (
                    <SelectItem key={b} value={b}>{b === "All" ? "All Boards" : b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={modeFilter} onValueChange={setModeFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MODE_FILTER_OPTIONS.map(m => (
                    <SelectItem key={m} value={m}>{m === "All" ? "All Modes" : m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Loading */}
        {loading && (
          <Card className="border-none shadow-sm">
            <div className="p-6 space-y-3">
              {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          </Card>
        )}

        {/* Table */}
        {!loading && (
          <Card className="border-none shadow-sm overflow-hidden">
            <CardHeader className="bg-white border-b py-3 px-6">
              <CardTitle className="text-base font-bold text-[#1E2A4A]">Batches — {filtered.length}</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="w-8 text-center">#</TableHead>
                    <TableHead>Batch</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Board</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead>Students</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length > 0 ? filtered.map((b, idx) => {
                    const ModeIcon = MODE_ICONS[b.mode];
                    const stale = needsUpdate(b);
                    return (
                      <TableRow key={b.id} className={stale ? "bg-amber-50/50 hover:bg-amber-50" : "hover:bg-slate-50/50"}>
                        <TableCell className="text-center text-xs text-muted-foreground">{idx + 1}</TableCell>
                        <TableCell>
                          <p className="font-bold text-[#1E2A4A]">{batchLabel(b)}</p>
                          {stale && (
                            <Badge className="mt-1 bg-amber-100 text-amber-800 hover:bg-amber-100 text-[10px]">
                              Needs update · saved as “{b.name}”
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{batchClassNumber(b) ? classLabel(batchClassNumber(b)) : "—"}</TableCell>
                        <TableCell><Badge variant="outline" className="font-medium">{b.board || "—"}</Badge></TableCell>
                        <TableCell>
                          <Badge className={`${MODE_COLORS[b.mode] ?? "bg-slate-200 text-slate-700"} text-xs`}>
                            {ModeIcon && <ModeIcon className="h-3 w-3 mr-1 inline" />}
                            {b.mode || "—"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Users className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="font-semibold">{countFor(b)}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-600 hover:bg-amber-50 hover:text-amber-700" onClick={() => openEdit(b)} title="Edit batch">
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600" onClick={() => setDeleting(b)} title="Delete batch">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  }) : (
                    <TableRow>
                      <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                        <LayoutGrid className="h-8 w-8 mx-auto mb-2 opacity-20" />
                        {hasFilters
                          ? "No batches match these filters."
                          : "No batches yet. Click \"Add Batch\" to get started."}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}

        {/* Batch Subjects — what each split class's batches are for */}
        {ready && splitClasses.length > 0 && (
          <Card className="border-none shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base text-[#1E2A4A]">Batch Subjects</CardTitle>
              <p className="text-xs text-muted-foreground">
                Which subjects each class&apos;s batches are for. Their batch timetables offer only these subjects;
                the rest stay on the class&apos;s Common timetable. &ldquo;All subjects&rdquo; = each batch has its own full timetable.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              <div className="divide-y">
                {splitClasses.map(({ cn, board }) => {
                  const { subjects, isDefault } = subjectsFor(cn, board);
                  return (
                    <div key={`${cn}|${board}`} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1E2A4A]">{classLabel(cn)} · {board}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {subjects
                            ? subjects.map(sub => <Badge key={sub} variant="secondary" className="text-[10px]">{sub}</Badge>)
                            : <Badge variant="secondary" className="text-[10px]">All subjects</Badge>}
                          {isDefault && <span className="text-[10px] text-muted-foreground self-center">(default)</span>}
                        </div>
                      </div>
                      <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => openSubjEdit(cn, board)}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}
        </>)}
      </main>

      {/* Batch Subjects dialog */}
      <Dialog open={!!subjEdit} onOpenChange={(v) => { if (!v && !subjSaving) setSubjEdit(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Batch Subjects — {subjEdit ? `${classLabel(subjEdit.cn)} · ${subjEdit.board}` : ""}</DialogTitle>
          </DialogHeader>
          {subjEdit && (
            <div className="space-y-3 py-1">
              <label className="flex items-center gap-2 rounded-md border bg-slate-50 px-3 py-2 text-sm font-semibold cursor-pointer">
                <Checkbox checked={subjEdit.picked.length === 0 || subjOptions.every(o => subjEdit.picked.includes(o))}
                  onCheckedChange={(v) => setSubjEdit(e => e && { ...e, picked: v ? [...subjOptions] : [] })} />
                All subjects (each batch has its own full timetable)
              </label>
              {subjOptions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No subjects for this class yet — add them in the Subjects tab.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {subjOptions.map(o => (
                    <label key={o} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm cursor-pointer hover:bg-slate-50">
                      <Checkbox checked={subjEdit.picked.includes(o)}
                        onCheckedChange={(v) => setSubjEdit(e => e && { ...e, picked: v ? [...e.picked, o] : e.picked.filter(p => p !== o) })} />
                      {o}
                    </label>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                Tick the subjects taught or tested in batches. Untick everything (or tick all) for &ldquo;All subjects&rdquo;.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubjEdit(null)} disabled={subjSaving}>Cancel</Button>
            <Button className="bg-[#0D7C8F] hover:bg-[#1E2A4A]" onClick={saveSubjEdit} disabled={subjSaving}>{subjSaving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Dialog */}
      <Dialog open={isOpen} onOpenChange={(v) => { if (!v) setIsOpen(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">{editing ? "Edit Batch" : "Add New Batch"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Class *</Label>
              <Select value={form.classNumber} onValueChange={(v) => setForm((f) => ({
                ...f,
                classNumber: v,
                // Classes 1–5: one batch for all boards. Leaving that range needs a real board again.
                board: isCommonBoardClass(v) ? ALL_BOARDS : f.board === ALL_BOARDS ? BOARDS[0] : f.board,
              }))}>
                <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                <SelectContent>
                  {CLASSES.map((c) => <SelectItem key={c} value={c}>{classLabel(c)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Board *</Label>
              {isCommonBoardClass(form.classNumber) ? (
                <>
                  <div className="flex h-10 items-center rounded-md border bg-slate-50 px-3 text-sm font-medium text-[#1E2A4A]">{ALL_BOARDS}</div>
                  <p className="text-[11px] text-muted-foreground">Classes 1–5 are one batch for CBSE, Samacheer and every other board.</p>
                </>
              ) : (
                <Select value={form.board} onValueChange={(v) => setForm((f) => ({ ...f, board: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BOARDS.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Mode *</Label>
              <Select value={form.mode} onValueChange={(v) => setForm((f) => ({ ...f, mode: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MODES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Batch</Label>
              <Select value={form.batchNo || NO_BATCH} onValueChange={(v) => setForm((f) => ({ ...f, batchNo: v === NO_BATCH ? "" : v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_BATCH}>No batch (whole class)</SelectItem>
                  {BATCH_NUMBERS.map((b) => <SelectItem key={b} value={b}>Batch {b}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">Split a class into groups with their own timetable — add Batch 1, 2 and 3 as separate records.</p>
            </div>

            {form.classNumber && (
              clashesWith ? (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span><span className="font-semibold">{batchLabel(clashesWith)}</span> already exists.</span>
                </div>
              ) : (
                <div className="rounded-lg border border-[#0D7C8F]/20 bg-[#0D7C8F]/5 px-3 py-2 text-sm">
                  <span className="text-muted-foreground">Batch: </span>
                  <span className="font-semibold text-[#1E2A4A]">
                    {batchLabel({ classNumber: form.classNumber, board: form.board, mode: form.mode, batchNo: form.batchNo })}
                  </span>
                </div>
              )
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsOpen(false)} disabled={saving}>Cancel</Button>
            <Button className="bg-[#0D7C8F] hover:bg-[#1E2A4A]" onClick={handleSave} disabled={saving || loading || !form.classNumber || !!clashesWith}>
              {saving ? "Saving..." : (editing ? "Save Changes" : "Create Batch")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={!!deleting} onOpenChange={(v) => { if (!v) setDeleting(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Delete Batch</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Delete <span className="font-semibold text-foreground">{deleting ? batchLabel(deleting) : ""}</span>?
            Students are not deleted — they keep their class, board and mode. This cannot be undone.
          </p>
          <DialogFooter className="gap-2 mt-2">
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={doDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
