"use client";

/**
 * Study materials for the signed-in student: the hook that loads the ones for
 * their class, and the table both Resources and Question Papers show them in.
 */

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BookOpen, ExternalLink, FileQuestion, FileText, Link2, Video } from "lucide-react";
import { queryDocuments } from "@/services/firestoreService";
import { useStudentRecord } from "@/hooks/useStudentRecord";
import { STUDY_MATERIALS, forClass, isOpenable, openMaterial, type MaterialType, type StudyMaterial } from "@/lib/studyMaterials";
import { toast } from "@/hooks/use-toast";

const ICONS: Record<MaterialType, React.ReactNode> = {
  PDF: <FileText className="h-5 w-5 text-red-500" />,
  Video: <Video className="h-5 w-5 text-blue-500" />,
  Document: <BookOpen className="h-5 w-5 text-yellow-600" />,
  "Question Paper": <FileQuestion className="h-5 w-5 text-purple-500" />,
  Link: <Link2 className="h-5 w-5 text-green-600" />,
};

/** Materials for the signed-in student's class, newest first. Used by Resources and Question Papers. */
export function useMyStudyMaterials() {
  const { className, branchId, loading: recordLoading, unlinked } = useStudentRecord();
  const [items, setItems] = useState<StudyMaterial[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (recordLoading) return;
    if (unlinked || !branchId) { setLoading(false); return; }
    queryDocuments<StudyMaterial>(STUDY_MATERIALS, [{ field: "branchId", operator: "==", value: branchId }])
      .then(rows => setItems((rows as StudyMaterial[])
        .filter(m => isOpenable(m) && forClass(m, className))
        .sort((a, b) => (b.uploadedDate ?? "").localeCompare(a.uploadedDate ?? ""))))
      .catch(err => { console.error("Failed to load study materials:", err); setItems([]); })
      .finally(() => setLoading(false));
  }, [recordLoading, unlinked, branchId, className]);

  return { items, loading: loading || recordLoading };
}

export function MaterialsTable({ items, loading, empty }: { items: StudyMaterial[]; loading: boolean; empty: string }) {
  // Links open directly; uploaded PDFs are rebuilt from the database first.
  const [opening, setOpening] = useState<string | null>(null);
  const open = async (m: StudyMaterial) => {
    setOpening(m.id);
    try { await openMaterial(m); }
    catch (err: any) { toast({ title: "Could not open", description: err?.message ?? "Please try again.", variant: "destructive" }); }
    finally { setOpening(null); }
  };
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[50px]"></TableHead>
          <TableHead>Title</TableHead>
          <TableHead>Subject</TableHead>
          <TableHead>Type</TableHead>
          <TableHead className="hidden md:table-cell">Shared</TableHead>
          <TableHead className="text-right">Action</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading ? (
          [...Array(3)].map((_, i) => (
            <TableRow key={i}><TableCell colSpan={6}><Skeleton className="h-8 w-full" /></TableCell></TableRow>
          ))
        ) : items.length > 0 ? items.map(m => (
          <TableRow key={m.id}>
            <TableCell>{ICONS[m.type] ?? ICONS.Link}</TableCell>
            <TableCell className="font-medium">{m.title}</TableCell>
            <TableCell>{m.subject || "—"}</TableCell>
            <TableCell>{m.type}</TableCell>
            <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
              {m.uploadedDate ? new Date(`${m.uploadedDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}
              {m.uploadedBy ? ` · ${m.uploadedBy}` : ""}
            </TableCell>
            <TableCell className="text-right">
              <Button variant="outline" size="sm" onClick={() => open(m)} disabled={opening === m.id}>
                {opening === m.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ExternalLink className="mr-2 h-4 w-4" />} Open
              </Button>
            </TableCell>
          </TableRow>
        )) : (
          <TableRow>
            <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">{empty}</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
