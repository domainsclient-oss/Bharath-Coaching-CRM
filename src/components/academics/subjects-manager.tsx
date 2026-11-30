"use client";

/**
 * The subjects master list: add / edit / delete subjects. Shown as the
 * "Subjects" tab on Academics → Classes & Subjects. Staff, timetable, online
 * classes and exams pick their subjects from here.
 */

import { useMemo, useState } from "react";
import { Plus, Search, Pencil, Trash2, BookOpen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useBranch } from "@/context/BranchContext";
import { toast } from "@/hooks/use-toast";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { deleteDocument } from "@/services/firestoreService";
import { teaches, type SubjectDoc } from "@/lib/subjects";
import { batchClassNumber, batchLabel } from "@/config/academics";
import { SubjectDialog } from "./subject-dialog";

interface ClassDoc { id: string; name: string; board: string; mode?: string; classNumber?: string; branchId: string; }
interface StaffDoc { id: string; name: string; role?: string; status?: string; subjects?: string[]; }

export function SubjectsManager() {
  const { currentBranch } = useBranch();
  const { data: subjects, loading } = useFirestoreCollection<SubjectDoc>("subjects", currentBranch);
  const { data: classes }           = useFirestoreCollection<ClassDoc>("classes", currentBranch);
  const { data: staff }             = useFirestoreCollection<StaffDoc>("staff", currentBranch);

  const [search,     setSearch]     = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing,    setEditing]    = useState<SubjectDoc | null>(null);
  const [deleting,   setDeleting]   = useState<SubjectDoc | null>(null);
  const [removing,   setRemoving]   = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return subjects
      .filter(s => (s.name ?? "").toLowerCase().includes(q) || (s.board ?? "").toLowerCase().includes(q))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  }, [subjects, search]);

  const classById = (id: string) => classes.find(c => c.id === id);
  const className = (id: string) => { const c = classById(id); return c ? batchLabel(c) : id; };
  // Linked classes in class order (1 → 12), so the badges read in sequence.
  const sortedClassIds = (ids: string[]) => [...ids].sort((x, y) =>
    (Number(batchClassNumber(classById(x) ?? { name: "" })) || 99) - (Number(batchClassNumber(classById(y) ?? { name: "" })) || 99));
  const teachersOf = (s: SubjectDoc) => staff.filter(t => t.status !== "Inactive" && teaches(t, s.name));

  // Only runs from the confirmation box's Delete button.
  const doDelete = async () => {
    if (!deleting) return;
    setRemoving(true);
    try {
      await deleteDocument("subjects", deleting.id);
      toast({ title: "Subject Deleted", description: `${deleting.name} was removed.` });
      setDeleting(null);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not delete subject." });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter + Add */}
      <Card className="border-none shadow-sm">
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-48">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input autoCapitalize="off" placeholder="Search subjects..." className="pl-10" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" onClick={() => { setEditing(null); setDialogOpen(true); }}>
              <Plus className="h-4 w-4" /> Add Subject
            </Button>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <Card className="border-none shadow-sm">
          <div className="p-6 space-y-3">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        </Card>
      ) : (
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-white border-b py-3 px-6">
            <CardTitle className="text-base font-bold text-[#1E2A4A]">Subjects — {filtered.length}</CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="w-8 text-center">#</TableHead>
                  <TableHead>Subject Name</TableHead>
                  <TableHead>Linked Classes</TableHead>
                  <TableHead>Board</TableHead>
                  <TableHead>Teachers</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length > 0 ? filtered.map((sub, idx) => {
                  const teachers = teachersOf(sub);
                  return (
                    <TableRow key={sub.id} className="hover:bg-slate-50/50">
                      <TableCell className="text-center text-xs text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell className="font-bold text-[#1E2A4A]">{sub.name}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {sortedClassIds(sub.classIds ?? []).slice(0, 4).map(cid => (
                            <Badge key={cid} variant="secondary" className="text-[10px] py-0 px-1.5">{className(cid)}</Badge>
                          ))}
                          {(sub.classIds ?? []).length > 4 && (
                            <Badge variant="outline" className="text-[10px] py-0 px-1.5">+{(sub.classIds ?? []).length - 4}</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell><Badge variant="outline" className="font-medium">{sub.board}</Badge></TableCell>
                      <TableCell className="text-xs text-slate-600 max-w-[220px]">
                        {teachers.length ? teachers.map(t => t.name).join(", ") : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-600 hover:bg-amber-50 hover:text-amber-700"
                            onClick={() => { setEditing(sub); setDialogOpen(true); }}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600" type="button" title="Delete subject" aria-label={`Delete ${sub.name}`} onClick={() => setDeleting(sub)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                }) : (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                      <BookOpen className="h-8 w-8 mx-auto mb-2 opacity-20" />
                      No subjects found. Click &quot;Add Subject&quot; to get started.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      <SubjectDialog open={dialogOpen} onOpenChange={setDialogOpen} editing={editing} existing={subjects} hideType />

      {/* Confirm before deleting — closes only via Cancel / Delete / Esc, not a stray click outside. */}
      <AlertDialog open={!!deleting} onOpenChange={v => { if (!v && !removing) setDeleting(null); }}>
        <AlertDialogContent className="sm:max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#1E2A4A]">Delete this subject?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong className="text-[#1E2A4A]">{deleting?.name}</strong>{deleting?.board ? ` (${deleting.board})` : ""} will no longer be offered in
              the staff form, timetable, attendance or exams. Timetable entries and records that already use it keep their text.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" disabled={removing}
              onClick={e => { e.preventDefault(); doDelete(); }}>
              {removing ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
