
"use client";

import { CLASSES, MODES } from "@/config/academics";
import { batchNumbersFor, classBatchLabel, cleanClassBatch } from "@/lib/classBatches";
import { STUDENT_DELETE_ENABLED } from "@/config/studentBin";
import { normalizeRollNo } from "@/lib/studentAuth";
import { studentStatus } from "@/lib/studentStatus";
import { BOARD_FILTER_OPTIONS } from "@/config/boards";
import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { 
  UserPlus, 
  Download, 
  Upload,
  Search, 
  Filter, 
  Eye, 
  Pencil, 
  XCircle,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Phone
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BulkActionsBar } from "@/components/students/bulk-actions-bar";
import { academicYearOfStudent, type LifecycleStudent } from "@/lib/studentLifecycle";
import { callAndLog } from "@/lib/callLogs";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { moveStudentToBin } from "@/lib/studentBin";
import { compareAppNo } from "@/lib/appNumber";
import { toast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { exportToCSV } from "@/lib/exportToCSV";
import { ImportStudentsDialog } from "@/components/students/import-students-dialog";

interface Student {
  id: string;
  appNo?: string;
  rollNo?: string;
  /** Class 10: "1" | "2" | "3" (Science & Maths batch) */
  classBatch?: string;
  name: string;
  class: string;
  board: string;
  subjects?: string[];
  mode: string;
  status: string;
  parentName?: string;
  phone?: string;
  photo?: string;
  academicYear?: string;
  branchId: string;
}

export default function StudentListPage() {
  const { user } = useAuth();
  const { currentBranch } = useBranch();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  // ── Real-time Firestore subscription ─────────────────────────────────────
  const { data: students, loading, error } = useFirestoreCollection<Student>(
    "students",
    currentBranch
  );

  // ── Filters ───────────────────────────────────────────────────────────────
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedClass, setSelectedClass] = useState("all");
  const [selectedBoard, setSelectedBoard] = useState("all");
  const [selectedMode, setSelectedMode] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [selectedSubject, setSelectedSubject] = useState("all");
  // Batch filter: "all", a batch number, or "none" (not assigned yet). Shown once a class
  // that is split into batches is picked (Classes & Subjects; Class 10 always).
  const [selectedBatch, setSelectedBatch] = useState("all");
  const { data: classRecords } = useFirestoreCollection<{ id: string; name?: string; classNumber?: string; board?: string; mode?: string; batchNo?: string }>("classes", currentBranch);
  const batchChoices = useMemo(() => selectedClass === "all" ? [] : batchNumbersFor(classRecords, selectedClass), [classRecords, selectedClass]);
  const showBatchFilter = batchChoices.length > 0;
  const [currentPage, setCurrentPage] = useState(1);

  // A link can open the list already filtered, e.g. ?class=12&status=Active
  // from the dashboard's "Class 12 → Alumni" reminder.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cls = params.get("class");
    const status = params.get("status");
    if (cls) setSelectedClass(cls);
    if (status && ["Active", "Discontinued", "Alumni"].includes(status)) setSelectedStatus(status);
  }, []);

  // Subject options come from the student records themselves, so every
  // subject offered has at least one student behind it.
  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    students.forEach(s => (s.subjects ?? []).forEach(sub => {
      const name = sub?.trim();
      if (name) set.add(name);
    }));
    return Array.from(set).sort();
  }, [students]);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const itemsPerPage = 10;

  const filteredStudents = useMemo(() => {
    return students.filter(student => {
      const q = searchTerm.trim().toLowerCase();
      // Roll numbers match ignoring spaces, dashes and case ("roll-001" finds "ROLL001").
      const qRoll = normalizeRollNo(q);
      const searchMatch = !q ||
        student.name.toLowerCase().includes(q) ||
        (student.appNo ?? "").toLowerCase().includes(q) ||
        (!!qRoll && normalizeRollNo(student.rollNo ?? "").includes(qRoll));
      if (!searchMatch) return false;
      if (selectedClass  !== "all" && student.class  !== selectedClass)  return false;
      if (selectedBoard  !== "all" && student.board  !== selectedBoard)  return false;
      if (selectedMode   !== "all" && student.mode   !== selectedMode)   return false;
      if (selectedStatus !== "all" && studentStatus(student.status) !== selectedStatus) return false;
      if (selectedSubject !== "all" && !(student.subjects ?? []).some(sub => sub?.trim() === selectedSubject)) return false;
      if (showBatchFilter && selectedBatch !== "all") {
        const b = cleanClassBatch(student.classBatch);
        if (selectedBatch === "none" ? b !== "" : b !== selectedBatch) return false;
      }
      return true;
    }).sort((a, b) => compareAppNo(a.appNo, b.appNo));
  }, [students, searchTerm, selectedClass, selectedBoard, selectedMode, selectedStatus, selectedSubject, selectedBatch, showBatchFilter]);

  // Back to page 1 whenever a filter changes, so a narrower result never
  // leaves you on an empty page beyond the last one. The selection is cleared
  // too, so a bulk action never touches students the filters now hide.
  useEffect(() => {
    setCurrentPage(1);
    setSelectedIds(new Set());
  }, [searchTerm, selectedClass, selectedBoard, selectedMode, selectedStatus, selectedSubject, selectedBatch]);

  // ── Selection (for bulk actions) ──────────────────────────────────────────
  // Selected students, read from the live list so a deleted one drops out.
  const selectedStudents = useMemo(
    () => filteredStudents.filter(s => selectedIds.has(s.id)),
    [filteredStudents, selectedIds],
  );
  const allSelected  = filteredStudents.length > 0 && selectedStudents.length === filteredStudents.length;
  const someSelected = selectedStudents.length > 0 && !allSelected;

  // The header box selects every student matching the filters, on all pages.
  const toggleAll = () =>
    setSelectedIds(allSelected ? new Set() : new Set(filteredStudents.map(s => s.id)));
  const toggleOne = (id: string) =>
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const paginatedStudents = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredStudents.slice(start, start + itemsPerPage);
  }, [filteredStudents, currentPage]);

  const totalPages = Math.ceil(filteredStudents.length / itemsPerPage);

  const getInitials = (name: string) =>
    name.split(" ").map(n => n[0]).join("").toUpperCase();

  const handleReset = () => {
    setSearchTerm("");
    setSelectedClass("all");
    setSelectedBoard("all");
    setSelectedMode("all");
    setSelectedStatus("all");
    setSelectedSubject("all");
    setCurrentPage(1);
    toast({
      title: "Filters Reset",
      description: "Showing all students for the current branch.",
    });
  };

  const handleExportCSV = () => {
    const headers = ["App No", "Name", "Parent Name", "Class", "Board", "Subjects", "Mode", "Status", "Phone"];
    const rows = filteredStudents.map(s => [
      s.appNo ?? "",
      s.name,
      s.parentName ?? "",
      `Class ${s.class}`,
      s.board,
      (s.subjects ?? []).join("; "),
      s.mode,
      s.status,
      (s as any).phone ?? "",
    ]);
    const date = new Date().toISOString().split("T")[0];
    exportToCSV(headers, rows, `students-${date}`);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await moveStudentToBin(deleteTarget.id, user?.name ?? user?.email ?? "");
      toast({ title: "Moved to Bin", description: `${deleteTarget.name} can be restored from Students → Bin.` });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err?.message ?? "Could not delete student." });
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Students" />
      
      <main className="p-4 md:p-6 space-y-6">
        {/* Header Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-[#1E2A4A]">Student Directory</h2>
            <div className="flex items-center text-xs text-muted-foreground gap-2">
              <Link href="/admin" className="hover:text-primary">Dashboard</Link>
              <span>/</span>
              <span className="font-medium text-foreground">Students</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" asChild>
              <Link href="/admin/students/add">
                <UserPlus className="h-4 w-4" /> Add Student
              </Link>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9" title="Import / Export">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem className="cursor-pointer" onSelect={() => setImportOpen(true)}>
                  <Upload className="mr-2 h-4 w-4" /> Import CSV
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onSelect={handleExportCSV}>
                  <Download className="mr-2 h-4 w-4" /> Export CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Filter Bar */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
              <div className="relative lg:col-span-1">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input autoCapitalize="off" 
                  placeholder="Search name, app no, roll no..." 
                  className="pl-10 h-10" 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>

              <Select value={selectedClass} onValueChange={setSelectedClass}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Class" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Classes</SelectItem>
                  {CLASSES.map(cls => (
                    <SelectItem key={cls} value={cls}>Class {cls}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={selectedBoard} onValueChange={setSelectedBoard}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Board" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Boards</SelectItem>
                  {BOARD_FILTER_OPTIONS.filter(b => b !== 'All').map(b => (
                    <SelectItem key={b} value={b}>{b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={selectedMode} onValueChange={setSelectedMode}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Mode" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Modes</SelectItem>
                  {MODES.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>

              <Select value={selectedSubject} onValueChange={setSelectedSubject}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Subject" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Subjects</SelectItem>
                  {subjectOptions.map(sub => <SelectItem key={sub} value={sub}>{sub}</SelectItem>)}
                </SelectContent>
              </Select>

              {showBatchFilter && (
                <Select value={selectedBatch} onValueChange={setSelectedBatch}>
                  <SelectTrigger className="h-10" aria-label="Batch">
                    <SelectValue placeholder="Batch" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Batches</SelectItem>
                    {batchChoices.map(b => <SelectItem key={b} value={b}>{classBatchLabel(b)}</SelectItem>)}
                    <SelectItem value="none">No batch yet</SelectItem>
                  </SelectContent>
                </Select>
              )}

              <div className="flex items-center gap-2">
                <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                  <SelectTrigger className="h-10 flex-1">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Discontinued">Discontinued</SelectItem>
                    <SelectItem value="Alumni">Alumni</SelectItem>
                  </SelectContent>
                </Select>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  className="text-xs text-[#0D7C8F] hover:text-white h-10"
                  onClick={handleReset}
                >
                  Reset
                </Button>
              </div>
            </div>
            <div className="mt-3 text-xs text-muted-foreground">
              Showing <span className="font-bold text-foreground">{filteredStudents.length}</span> of {students.length} students
            </div>
          </CardContent>
        </Card>

        {/* Loading / Error states */}
        {loading && (
          <Card className="border-none shadow-sm">
            <div className="p-6 space-y-3">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          </Card>
        )}
        {error && (
          <Card className="border-none shadow-sm">
            <div className="p-6 text-center text-red-500 text-sm">{error}</div>
          </Card>
        )}

        {/* Bulk actions — shown while students are ticked */}
        <BulkActionsBar
          selected={selectedStudents as unknown as LifecycleStudent[]}
          onClear={() => setSelectedIds(new Set())}
          isAdmin={isAdmin}
          branchId={currentBranch}
        />

        {/* Results Table */}
        {!loading && !error && (
        <Card className="border-none shadow-sm overflow-hidden">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allSelected ? true : someSelected ? "indeterminate" : false}
                    onCheckedChange={toggleAll}
                    disabled={filteredStudents.length === 0}
                    aria-label={`Select all ${filteredStudents.length} students`}
                    title={`Select all ${filteredStudents.length} matching students`}
                  />
                </TableHead>
                <TableHead className="w-[120px]">App No</TableHead>
                <TableHead>Student Name</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Board</TableHead>
                <TableHead className="hidden lg:table-cell">Subjects</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedStudents.length > 0 ? (
                paginatedStudents.map((student) => (
                  <TableRow
                    key={student.id}
                    data-state={selectedIds.has(student.id) ? "selected" : undefined}
                    className="hover:bg-slate-50/50 transition-colors data-[state=selected]:bg-[#0D7C8F]/5"
                  >
                    <TableCell className="w-10">
                      <Checkbox
                        checked={selectedIds.has(student.id)}
                        onCheckedChange={() => toggleOne(student.id)}
                        aria-label={`Select ${student.name}`}
                      />
                    </TableCell>
                    <TableCell className="font-medium text-xs text-[#1E2A4A]">
                      <Link href={`/admin/students/${student.id}`} className="hover:text-[#0D7C8F] hover:underline">
                        {student.appNo}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-8 w-8 border">
                          <AvatarImage src={student.photo} />
                          <AvatarFallback className="bg-[#0D7C8F]/10 text-[#0D7C8F] text-[10px] font-bold">
                            {getInitials(student.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col">
                          <Link href={`/admin/students/${student.id}`} className="text-sm font-bold text-[#1E2A4A] hover:text-[#0D7C8F] hover:underline">
                            {student.name}
                          </Link>
                          {student.status === "Active" && (student as { alumniHold?: boolean }).alumniHold && (
                            <span className="mt-0.5 w-fit rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800"
                              title={(student as { alumniHoldReason?: string }).alumniHoldReason || undefined}>
                              Hold from auto Alumni
                            </span>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      Class {student.class}
                      {cleanClassBatch(student.classBatch) && batchNumbersFor(classRecords, student.class, student.board).includes(cleanClassBatch(student.classBatch)) && (
                        <Badge variant="outline" className="ml-1.5 text-[10px] border-[#0D7C8F]/30 text-[#0D7C8F]">{classBatchLabel(student.classBatch)}</Badge>
                      )}
                      <span className="block text-[10px] text-muted-foreground">{academicYearOfStudent(student)}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] font-medium border-slate-200">
                        {student.board}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {(student.subjects ?? []).slice(0, 2).map((sub, i) => (
                          <Badge key={i} variant="secondary" className="text-[10px] py-0 px-1.5 font-bold">
                            {sub}
                          </Badge>
                        ))}
                        {(student.subjects ?? []).length > 2 && (
                          <span className="text-[9px] text-muted-foreground ml-1">+{(student.subjects ?? []).length - 2} more</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge className={`text-[10px] font-bold ${student.mode === 'Online' ? 'bg-[#0D7C8F]' : student.mode === 'One to One' ? 'bg-rose-600' : 'bg-[#1E2A4A]'}`}>
                        {student.mode}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge 
                        variant="outline" 
                        className={`text-[10px] font-bold ${
                          studentStatus(student.status) === 'Active' ? 'text-green-600 border-green-200 bg-green-50' : 
                          studentStatus(student.status) === 'Discontinued' ? 'text-red-600 border-red-200 bg-red-50' : 
                          'text-gray-500 border-gray-200 bg-gray-50'
                        }`}
                      >
                        {studentStatus(student.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {student.phone && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title={`Call ${student.phone}`}
                            className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-50"
                            onClick={() => callAndLog({
                              target: { studentId: student.id, name: student.name },
                              number: student.phone!,
                              staffName: user?.name ?? user?.email ?? "",
                              branchId: currentBranch,
                            })}
                          >
                            <Phone className="h-4 w-4" />
                          </Button>
                        )}
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50 hover:text-blue-700" asChild>
                          <Link href={`/admin/students/${student.id}`}><Eye className="h-4 w-4" /></Link>
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-600 hover:text-amber-700 hover:bg-amber-50 hover:text-amber-700" asChild>
                          <Link href={`/admin/students/${student.id}/edit`}><Pencil className="h-4 w-4" /></Link>
                        </Button>
                        {STUDENT_DELETE_ENABLED && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50 hover:text-red-600"
                            onClick={() => setDeleteTarget({ id: student.id, name: student.name })}
                          >
                            <XCircle className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={9} className="h-64 text-center">
                    <div className="flex flex-col items-center justify-center space-y-3">
                      <div className="rounded-full bg-slate-100 p-4">
                        <GraduationCap className="h-8 w-8 text-slate-400" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-bold text-slate-600">No students found</p>
                        <p className="text-xs text-slate-400">Try adjusting your filters or search criteria.</p>
                      </div>
                      <Button variant="outline" size="sm" onClick={handleReset}>Clear All Filters</Button>
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          {/* Pagination */}
          {filteredStudents.length > itemsPerPage && (
            <div className="flex items-center justify-between p-4 bg-white border-t">
              <div className="text-xs text-muted-foreground">
                Page <span className="font-bold text-foreground">{currentPage}</span> of {totalPages}
              </div>
              <div className="flex items-center gap-2">
                <Button 
                  variant="outline" 
                  size="icon" 
                  className="h-8 w-8"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(p => p - 1)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button 
                  variant="outline" 
                  size="icon" 
                  className="h-8 w-8"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(p => p + 1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </Card>
        )}
      </main>

      <ImportStudentsDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        branchId={currentBranch}
        existing={students}
      />

      <Dialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Remove Student</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Move <span className="font-semibold text-foreground">"{deleteTarget?.name}"</span> to the Bin? You can restore them from Students → Bin.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Move to Bin</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
