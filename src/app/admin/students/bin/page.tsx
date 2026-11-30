"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, RotateCcw, Search, Trash2 } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useBranch } from "@/context/BranchContext";
import { useAuth } from "@/lib/auth-context";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { BIN_COLLECTION, deleteStudentForever, restoreStudent } from "@/lib/studentBin";
import { logAuditAuto } from "@/lib/auditLogger";
import { toast } from "@/hooks/use-toast";

interface BinnedStudent {
  id: string;
  appNo?: string;
  name: string;
  class?: string;
  board?: string;
  status?: string;
  binnedAt?: { toDate?: () => Date } | null;
  binnedBy?: string;
  branchId: string;
}

const binnedDate = (s: BinnedStudent) => s.binnedAt?.toDate?.() ?? null;

export default function StudentBinPage() {
  const { currentBranch } = useBranch();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  const { data, loading, error } = useFirestoreCollection<BinnedStudent>(
    BIN_COLLECTION, currentBranch, { orderByField: "binnedAt" },
  );

  const [search, setSearch] = useState("");
  const [confirm, setConfirm] = useState<{ type: "restore" | "forever"; student: BinnedStudent } | null>(null);
  const [busy, setBusy] = useState(false);

  // Newest first. Sorted here too, as the ordered query falls back to
  // unordered when its Firestore index is missing.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data
      .filter(s => !q || s.name?.toLowerCase().includes(q) || (s.appNo ?? "").toLowerCase().includes(q))
      .sort((a, b) => (binnedDate(b)?.getTime() ?? Infinity) - (binnedDate(a)?.getTime() ?? Infinity));
  }, [data, search]);

  const run = async () => {
    if (!confirm) return;
    const { type, student } = confirm;
    setBusy(true);
    try {
      if (type === "restore") {
        await restoreStudent(student.id);
        toast({ title: "Student Restored", description: `${student.name} is back in All Students.` });
      } else {
        await deleteStudentForever(student.id);
        logAuditAuto("Delete", "students", `Permanently deleted student ${student.name} (${student.appNo ?? student.id}) from the Bin`, {
          severity: "Critical", branchId: currentBranch ?? "",
        });
        toast({ title: "Deleted Permanently", description: `${student.name} has been erased.` });
      }
      setConfirm(null);
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err?.message ?? "Something went wrong." });
    } finally {
      setBusy(false);
    }
  };

  if (user && !isAdmin) {
    return (
      <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
        <SharedHeader title="Bin" />
        <main className="p-8 text-center text-sm text-muted-foreground">Only admins can open the Bin.</main>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Bin" />
      <main className="p-4 md:p-6 space-y-6">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-[#1E2A4A]">Bin</h2>
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/admin/students" className="hover:text-[#0D7C8F]">Students</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">Bin</span>
          </div>
          <p className="text-sm text-muted-foreground pt-1">
            Deleted students stay here until you restore them or delete them permanently.
          </p>
        </div>

        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input autoCapitalize="off" className="pl-10 h-10" placeholder="Search name, app no..."
                value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              <span className="font-bold text-foreground">{rows.length}</span> student{rows.length === 1 ? "" : "s"} in the Bin
            </p>
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : error ? (
            <div className="p-6 text-center text-red-500 text-sm">{error}</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="w-[120px]">App No</TableHead>
                    <TableHead>Student Name</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Deleted On</TableHead>
                    <TableHead className="hidden md:table-cell">Deleted By</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length > 0 ? rows.map(s => {
                    const d = binnedDate(s);
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="font-medium text-xs text-[#1E2A4A]">{s.appNo ?? "—"}</TableCell>
                        <TableCell className="text-sm font-bold text-[#1E2A4A]">{s.name}</TableCell>
                        <TableCell className="text-sm">{s.class ? `Class ${s.class}` : "—"}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-bold">{s.status ?? "—"}</Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          {d ? d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—"}
                        </TableCell>
                        <TableCell className="hidden md:table-cell text-sm text-muted-foreground">{s.binnedBy || "—"}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-green-700 border-green-200 hover:bg-green-50 hover:text-green-800"
                              onClick={() => setConfirm({ type: "restore", student: s })}>
                              <RotateCcw className="h-3.5 w-3.5" /> Restore
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                              onClick={() => setConfirm({ type: "forever", student: s })}>
                              <Trash2 className="h-3.5 w-3.5" /> Delete Forever
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  }) : (
                    <TableRow>
                      <TableCell colSpan={7} className="h-48 text-center text-sm text-muted-foreground">
                        <Trash2 className="h-8 w-8 mx-auto mb-2 opacity-20" />
                        {data.length === 0 ? "The Bin is empty." : "No students match your search."}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>
      </main>

      <Dialog open={!!confirm} onOpenChange={v => { if (!v && !busy) setConfirm(null); }}>
        <DialogContent className="sm:max-w-sm">
          {confirm && (
            <>
              <DialogHeader>
                <DialogTitle className="text-[#1E2A4A]">
                  {confirm.type === "restore" ? "Restore Student" : "Delete Permanently"}
                </DialogTitle>
                <DialogDescription>
                  {confirm.type === "restore"
                    ? <>Restore <span className="font-semibold text-foreground">{confirm.student.name}</span> to All Students? Their fees, attendance and marks will show again.</>
                    : <>Permanently delete <span className="font-semibold text-foreground">{confirm.student.name}</span>? This <span className="font-semibold text-red-600">cannot be undone</span>.</>}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setConfirm(null)} disabled={busy}>Cancel</Button>
                <Button onClick={run} disabled={busy}
                  className={confirm.type === "restore" ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {confirm.type === "restore" ? "Restore" : "Delete Forever"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
