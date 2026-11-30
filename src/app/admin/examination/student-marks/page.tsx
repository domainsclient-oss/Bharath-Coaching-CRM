"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { doc, writeBatch } from "firebase/firestore";
import { ChevronRight, Eye, Loader2, Pencil, Printer, Search, Trash2, X } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { db } from "@/config/firebase";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { classNumberOf } from "@/config/academics";
import { MarkListRow, SubjectMark, summarise, toSubjectMark } from "./markList";
import MarkListDialog from "./MarkListDialog";
import EditMarksDialog from "./EditMarksDialog";
import { MARK_PRINT_CSS, MarkListBody, MarkListHeader, printElement } from "./MarkListSheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { logAuditAuto } from "@/lib/auditLogger";

export default function StudentMarkListPage() {
  const { currentBranch } = useBranch();
  const [search, setSearch] = useState("");
  // Rows are held by key and looked up in the live list, so an open dialog
  // follows edits made elsewhere and closes if its row disappears.
  const [viewKey, setViewKey] = useState<string | null>(null);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [deleteKey, setDeleteKey] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data: allMarks, loading: marksLoading } = useFirestoreCollection<any>("marks", currentBranch, { orderByField: "date" });
  const { data: allStudents } = useFirestoreCollection<any>("students", currentBranch);

  const rows = useMemo<MarkListRow[]>(() => {
    const studentById = new Map(allStudents.map((s: any) => [s.id, s]));
    // One row per student + exam. Marks saved without an exam are grouped
    // under their test name ("Manual Entry").
    const byRow = new Map<string, { studentId: string; examName: string; examKey: string; subjects: SubjectMark[]; sample: any }>();
    allMarks.forEach((m: any) => {
      if (!m.studentId) return;
      const examKey = m.examId ?? `test:${m.testName ?? "Manual Entry"}`;
      const key = `${m.studentId}|${examKey}`;
      let entry = byRow.get(key);
      if (!entry) {
        entry = { studentId: m.studentId, examName: m.testName ?? "Manual Entry", examKey, subjects: [], sample: m };
        byRow.set(key, entry);
      }
      entry.subjects.push(toSubjectMark(m));
    });

    return Array.from(byRow, ([key, r]) => {
      const student = studentById.get(r.studentId);
      const rawClass = student?.class ?? r.sample.class;
      return {
        key,
        studentId: r.studentId,
        name: student?.name ?? r.sample.studentName ?? "—",
        classNumber: classNumberOf(rawClass) || String(rawClass ?? ""),
        rollNo: student?.rollNo ? String(student.rollNo) : "",
        board: String(student?.board ?? r.sample.board ?? "").trim(),
        exam: summarise(r.examKey, r.examName, r.subjects),
      };
    })
      // Most recent exam first, then by student name.
      .sort((a, b) => b.exam.latestDate.localeCompare(a.exam.latestDate) || a.name.localeCompare(b.name));
  }, [allMarks, allStudents]);

  const rowByKey = useMemo(() => new Map(rows.map(r => [r.key, r])), [rows]);
  const viewRow = viewKey ? rowByKey.get(viewKey) ?? null : null;
  const editRow = editKey ? rowByKey.get(editKey) ?? null : null;
  const deleteRow = deleteKey ? rowByKey.get(deleteKey) ?? null : null;

  // ── Filters: search + exam + class + subject ───────────────────────────────
  const [examFilter, setExamFilter] = useState("All");
  const [classFilter, setClassFilter] = useState("All");
  const [boardFilter, setBoardFilter] = useState("All");
  const [subjectFilter, setSubjectFilter] = useState("All");
  // One student only — opened from a student profile's "View full marks" (?studentId=).
  const [onlyStudent, setOnlyStudent] = useState("");
  useEffect(() => { setOnlyStudent(new URLSearchParams(window.location.search).get("studentId") ?? ""); }, []);

  const examOptions = useMemo(() => {
    const m = new Map<string, string>();
    rows.forEach(r => m.set(r.exam.key, r.exam.name));
    return Array.from(m, ([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);
  const boardOptions = useMemo(
    () => Array.from(new Set(rows.map(r => r.board).filter(Boolean))).sort(),
    [rows],
  );
  const classOptions = useMemo(
    () => Array.from(new Set(rows.map(r => r.classNumber).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [rows],
  );
  // Subjects offered for the chosen exam / class, so every option has marks behind it.
  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    rows.forEach(r => {
      if (examFilter !== "All" && r.exam.key !== examFilter) return;
      if (classFilter !== "All" && r.classNumber !== classFilter) return;
      if (boardFilter !== "All" && r.board !== boardFilter) return;
      r.exam.subjects.forEach(s => s.subject && s.subject !== "—" && set.add(s.subject));
    });
    return Array.from(set).sort();
  }, [rows, examFilter, classFilter, boardFilter]);

  const query = search.trim().toLowerCase();
  // With a subject chosen, each row (and its printout) shows just that subject.
  const visible = useMemo(() => rows
    .filter(r =>
      (!onlyStudent || r.studentId === onlyStudent) &&
      (!query || r.name.toLowerCase().includes(query) || r.exam.name.toLowerCase().includes(query)) &&
      (examFilter === "All" || r.exam.key === examFilter) &&
      (classFilter === "All" || r.classNumber === classFilter) &&
      (boardFilter === "All" || r.board === boardFilter) &&
      (subjectFilter === "All" || r.exam.subjects.some(s => s.subject === subjectFilter)))
    .map(r => subjectFilter === "All" ? r : {
      ...r,
      exam: summarise(r.exam.key, r.exam.name, r.exam.subjects.filter(s => s.subject === subjectFilter)),
    }),
  [rows, query, examFilter, classFilter, boardFilter, subjectFilter, onlyStudent]);

  const filtersActive = !!query || examFilter !== "All" || classFilter !== "All" || boardFilter !== "All" || subjectFilter !== "All";
  const clearFilters = () => { setSearch(""); setExamFilter("All"); setClassFilter("All"); setBoardFilter("All"); setSubjectFilter("All"); setOnlyStudent(""); };

  // ── Bulk print: one mark list per student, each on its own sheet ───────────
  // The sheets are only rendered while printing, then removed again.
  const [bulkPrinting, setBulkPrinting] = useState(false);
  useEffect(() => {
    if (!bulkPrinting) return;
    const done = () => setBulkPrinting(false);
    window.addEventListener("afterprint", done);
    const el = document.getElementById("bulk-mark-lists");
    if (el) printElement(el); else done();
    return () => window.removeEventListener("afterprint", done);
  }, [bulkPrinting]);

  const confirmDelete = async () => {
    if (!deleteRow) return;
    setDeleting(true);
    try {
      const batch = writeBatch(db);
      deleteRow.exam.subjects.forEach(s => batch.delete(doc(db, "marks", s.id)));
      await batch.commit();
      logAuditAuto("Delete", "marks",
        `Deleted marks: "${deleteRow.name}" — ${deleteRow.exam.name} (${deleteRow.exam.subjects.length} subject${deleteRow.exam.subjects.length !== 1 ? "s" : ""})`,
        { severity: "Warning" });
      toast({
        title: "Marks Deleted",
        description: `${deleteRow.name}'s marks for ${deleteRow.exam.name} were deleted.`,
      });
      setDeleteKey(null);
    } catch (err) {
      console.error("Failed to delete marks:", err);
      toast({ title: "Error", description: "Could not delete marks.", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Student Mark List" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/examination" className="hover:text-[#0D7C8F]">Examination</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Student Mark List</span>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2 className="text-2xl font-bold text-[#1E2A4A]">Student Mark List</h2>
          <div className="flex items-center gap-3">
            {!marksLoading && (
              <span className="text-sm text-muted-foreground">
                {visible.length} {visible.length === 1 ? "record" : "records"}
              </span>
            )}
            <Button
              className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2"
              onClick={() => setBulkPrinting(true)}
              disabled={marksLoading || visible.length === 0 || bulkPrinting}
              title="Print a mark list for every record shown, one per sheet"
            >
              {bulkPrinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
              Print All ({visible.length})
            </Button>
          </div>
        </div>

        {/* Opened for one student: say so, with a way back to everyone */}
        {onlyStudent && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#0D7C8F]/30 bg-[#0D7C8F]/5 px-4 py-2 text-sm text-[#1E2A4A]">
            <span className="font-medium">Showing:</span>
            <span>{rows.find(r => r.studentId === onlyStudent)?.name ?? "one student"} only</span>
            <Button variant="ghost" size="sm" className="ml-auto h-7" onClick={() => setOnlyStudent("")}>Show all students</Button>
          </div>
        )}

        {/* Search + filters */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[220px] max-w-md">
            <p className="text-xs font-bold uppercase text-muted-foreground mb-1.5">Search</p>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                autoCapitalize="off"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Type a student or exam name..."
                className="pl-9 pr-9"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            </div>

            <div>
              <p className="text-xs font-bold uppercase text-muted-foreground mb-1.5">Exam</p>
              <Select value={examFilter} onValueChange={v => { setExamFilter(v); setSubjectFilter("All"); }}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Exams</SelectItem>
                  {examOptions.map(e => <SelectItem key={e.key} value={e.key}>{e.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <p className="text-xs font-bold uppercase text-muted-foreground mb-1.5">Class</p>
              <Select value={classFilter} onValueChange={v => { setClassFilter(v); setSubjectFilter("All"); }}>
                <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Classes</SelectItem>
                  {classOptions.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <p className="text-xs font-bold uppercase text-muted-foreground mb-1.5">Board</p>
              <Select value={boardFilter} onValueChange={v => { setBoardFilter(v); setSubjectFilter("All"); }}>
                <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Boards</SelectItem>
                  {boardOptions.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <p className="text-xs font-bold uppercase text-muted-foreground mb-1.5">Subject</p>
              <Select value={subjectFilter} onValueChange={setSubjectFilter}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Subjects</SelectItem>
                  {subjectOptions.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {filtersActive && (
              <Button variant="outline" onClick={clearFilters}>Clear</Button>
            )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm overflow-hidden">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Exam Name</TableHead>
                  <TableHead>Student Name</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Roll No</TableHead>
                  <TableHead className="text-right">Total Marks</TableHead>
                  <TableHead className="text-center">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {marksLoading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-muted-foreground text-sm">
                      Loading marks...
                    </TableCell>
                  </TableRow>
                ) : visible.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-muted-foreground text-sm">
                      {filtersActive
                        ? "No marks found for these filters."
                        : "No marks have been saved yet. Enter marks in Mark Entry to see them here."}
                    </TableCell>
                  </TableRow>
                ) : visible.map(row => (
                  <TableRow key={row.key} className="hover:bg-slate-50/50">
                    <TableCell className="font-medium text-[#1E2A4A]">{row.exam.name}</TableCell>
                    <TableCell className="font-medium">{row.name}</TableCell>
                    <TableCell>{row.classNumber ? `Class ${row.classNumber}` : "—"}</TableCell>
                    <TableCell>{row.rollNo || "—"}</TableCell>
                    <TableCell className="text-right font-bold text-[#1E2A4A] whitespace-nowrap">
                      {row.exam.totalObtained} / {row.exam.totalMax}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost" size="icon"
                          className="h-8 w-8 text-[#0D7C8F] hover:text-[#0D7C8F] hover:bg-teal-50"
                          onClick={() => setViewKey(row.key)}
                          title="View mark list"
                          aria-label={`View mark list for ${row.name}, ${row.exam.name}`}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost" size="icon"
                          className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                          onClick={() => setEditKey(row.key)}
                          title="Edit marks"
                          aria-label={`Edit marks for ${row.name}, ${row.exam.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost" size="icon"
                          className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50"
                          onClick={() => setDeleteKey(row.key)}
                          title="Delete marks"
                          aria-label={`Delete marks for ${row.name}, ${row.exam.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

      </main>

      <style>{MARK_PRINT_CSS}</style>
      {/* Bulk print sheets — rendered only while printing, never shown on screen */}
      {bulkPrinting && (
        <div id="bulk-mark-lists" className="hidden print:block">
          {visible.map(row => (
            <div key={row.key} className="mark-sheet-page bg-white">
              <MarkListHeader title={<p className="text-sm font-semibold tracking-wide text-blue-100">STUDENT MARK LIST</p>} />
              <MarkListBody row={row} />
            </div>
          ))}
        </div>
      )}

      <MarkListDialog row={viewRow} onClose={() => setViewKey(null)} />

      {editRow && <EditMarksDialog key={editRow.key} row={editRow} onClose={() => setEditKey(null)} />}

      <AlertDialog open={!!deleteRow} onOpenChange={open => { if (!open && !deleting) setDeleteKey(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete these marks?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteRow && (
                <>
                  This permanently deletes {deleteRow.exam.subjects.length}{" "}
                  {deleteRow.exam.subjects.length === 1 ? "subject mark" : "subject marks"} for{" "}
                  <span className="font-semibold text-foreground">{deleteRow.name}</span> in{" "}
                  <span className="font-semibold text-foreground">{deleteRow.exam.name}</span>.
                  This cannot be undone.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700 gap-2"
              disabled={deleting}
              onClick={e => { e.preventDefault(); confirmDelete(); }}
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
