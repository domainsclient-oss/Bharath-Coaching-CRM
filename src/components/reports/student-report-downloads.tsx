"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Download, Eye, FileArchive, FileImage, FileText, Loader2, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { classNumberOf } from "@/config/academics";
import {
  buildStudentReport, drawStudentReport, prepareReportFonts, REPORT_H, REPORT_W,
  type ReportAttendance, type ReportMark, type ReportStudent, type StudentReport,
} from "@/lib/studentReport";
import { canvasToJpeg, downloadBlob, fileSafe, jpegToPdf, makeZip, type ReportFormat } from "@/lib/reportFiles";
import { useSettings } from "@/context/SettingsContext";

interface Props {
  /** Students matching the page filters. */
  students: ReportStudent[];
  /** The month's marks, already narrowed to the chosen exam. */
  marks: ReportMark[];
  /** The month's attendance. */
  attendance: ReportAttendance[];
  workingDays: number;
  month: string;
  year: string;
  /** "All Exams" or the chosen exam name. */
  exam: string;
  /** e.g. "Class 10" — used in the ZIP name. */
  scopeLabel: string;
  /** Report heading — "MONTHLY ACADEMIC REPORT" (default) or "QUARTERLY PROGRESS REPORT". */
  title?: string;
  /** Marks from the equal-length period before, to show each subject's trend. */
  previousMarks?: ReportMark[];
  loading?: boolean;
  /** Extra buttons for the header (e.g. Excel / Print of the class list). */
  actions?: ReactNode;
}

/** Centre details printed on the card, from Settings. */
const centre = (st: { address?: string; appName?: string; contactPhone?: string; contactEmail?: string }) =>
  ({ address: st.address, name: st.appName, phone: st.contactPhone, email: st.contactEmail });

async function reportFile(report: StudentReport, format: ReportFormat, info?: ReturnType<typeof centre>): Promise<Blob> {
  await prepareReportFonts();
  const jpeg = await canvasToJpeg(drawStudentReport(report, info));
  return format === "jpeg" ? jpeg : jpegToPdf(jpeg, REPORT_W, REPORT_H);
}

const ext = (f: ReportFormat) => (f === "pdf" ? "pdf" : "jpg");

/** Individual and bulk (ZIP) download of per-student monthly reports, as PDF or JPEG. */
export function StudentReportDownloads({ students, marks, attendance, workingDays, month, year, exam, scopeLabel, title, previousMarks = [], loading, actions }: Props) {
  const [format, setFormat] = useState<ReportFormat>("pdf");
  // Centre address from Settings (falls back to the built-in one).
  const { settings } = useSettings();
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [preview, setPreview] = useState<{ report: StudentReport; url: string } | null>(null);

  const reports = useMemo(
    () => students
      .map(s => buildStudentReport(s, marks, attendance, workingDays, { month, year, exam, title }, previousMarks))
      .sort((a, b) => a.student.name.localeCompare(b.student.name)),
    [students, marks, attendance, workingDays, month, year, exam, title, previousMarks],
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? reports.filter(r => [r.student.name, r.student.rollNo, r.student.appNo, r.student.applicationNo].some(v => v?.toLowerCase().includes(q)))
      : reports;
  }, [reports, search]);

  const nameFor = (r: StudentReport) =>
    `${fileSafe(r.student.name)}${r.student.rollNo || r.student.appNo ? `-${fileSafe(r.student.rollNo || r.student.appNo || "")}` : ""}-${fileSafe(month)}-${year}`;

  const downloadOne = async (r: StudentReport) => {
    setBusyId(r.student.id);
    try {
      downloadBlob(await reportFile(r, format, centre(settings)), `${nameFor(r)}.${ext(format)}`);
    } catch (err: any) {
      toast({ title: "Could not create report", description: err?.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const openPreview = async (r: StudentReport) => {
    await prepareReportFonts();
    setPreview({ report: r, url: drawStudentReport(r, centre(settings)).toDataURL("image/jpeg", 0.9) });
  };

  const downloadAll = async () => {
    const list = shown;
    if (!list.length) return;
    setBulk({ done: 0, total: list.length });
    try {
      const used = new Set<string>();
      const files: { name: string; blob: Blob }[] = [];
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        let name = nameFor(r);
        if (used.has(name)) name = `${name}-${r.student.id.slice(0, 5)}`;
        used.add(name);
        files.push({ name: `${name}.${ext(format)}`, blob: await reportFile(r, format, centre(settings)) });
        setBulk({ done: i + 1, total: list.length });
        // Let the progress bar paint between reports.
        await new Promise(res => setTimeout(res, 0));
      }
      const zip = await makeZip(files);
      const examPart = exam === "All Exams" ? "" : `-${fileSafe(exam)}`;
      downloadBlob(zip, `${title?.startsWith("QUARTERLY") ? "Quarterly" : "Monthly"}-Reports-${fileSafe(month)}-${year}-${fileSafe(scopeLabel)}${examPart}-${format.toUpperCase()}.zip`);
      toast({ title: `${files.length} reports downloaded`, description: `One ${format.toUpperCase()} per student, in a ZIP file.` });
    } catch (err: any) {
      toast({ title: "Bulk download failed", description: err?.message, variant: "destructive" });
    } finally {
      setBulk(null);
    }
  };

  const pctTone = (p: number | null) =>
    p === null ? "text-muted-foreground" : p >= 75 ? "text-emerald-600" : p >= 50 ? "text-[#0D7C8F]" : p >= 40 ? "text-amber-600" : "text-red-600";

  return (
    <Card className="print-hide border-none shadow-sm overflow-hidden">
      <CardHeader className="bg-slate-50 border-b py-3 px-6 flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base">Parent Report Cards (PDF / JPEG)</CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            {month} {year} · {scopeLabel} · {exam} — {loading ? "…" : `${reports.length} student${reports.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <div className="flex rounded-md border bg-white p-0.5">
            {(["pdf", "jpeg"] as const).map(f => (
              <button key={f} onClick={() => setFormat(f)}
                className={cn("flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold",
                  format === f ? "bg-[#0D7C8F] text-white" : "text-[#1E2A4A] hover:bg-slate-50")}>
                {f === "pdf" ? <FileText className="h-3.5 w-3.5" /> : <FileImage className="h-3.5 w-3.5" />}
                {f.toUpperCase()}
              </button>
            ))}
          </div>
          <Button onClick={downloadAll} disabled={!!bulk || loading || !shown.length} className="gap-2 bg-[#1E2A4A] hover:bg-[#0D7C8F]">
            {bulk ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileArchive className="h-4 w-4" />}
            Download All ({shown.length})
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {bulk && (
          <div className="px-6 py-3 border-b bg-[#0D7C8F]/5 space-y-1.5">
            <div className="flex justify-between text-xs font-medium text-[#1E2A4A]">
              <span>Generating reports…</span>
              <span>{bulk.done} / {bulk.total}</span>
            </div>
            <Progress value={(bulk.done / bulk.total) * 100} className="h-2" />
          </div>
        )}

        <div className="px-6 py-3 border-b">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a student by name or roll no…" className="pl-9" />
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto">
          <Table>
            <TableHeader className="bg-white sticky top-0 z-10">
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Subjects &amp; Marks</TableHead>
                <TableHead className="text-center">Overall</TableHead>
                <TableHead className="text-center">Attendance</TableHead>
                <TableHead className="text-center">Result</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead className="text-right">Report</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={8} className="h-24 text-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
              ) : shown.length === 0 ? (
                <TableRow><TableCell colSpan={8} className="h-24 text-center text-muted-foreground">No students match the filters.</TableCell></TableRow>
              ) : shown.map(r => (
                <TableRow key={r.student.id}>
                  <TableCell>
                    <p className="text-sm font-semibold text-[#1E2A4A]">{r.student.name}</p>
                    <p className="text-[10px] text-muted-foreground">{r.student.rollNo || r.student.appNo || r.student.applicationNo || "—"}</p>
                  </TableCell>
                  <TableCell className="text-xs">Class {classNumberOf(r.student.class) || r.student.class} · {r.student.board ?? "—"}</TableCell>
                  <TableCell className="min-w-[180px]">
                    {r.subjects.length ? (
                      <div className="flex flex-wrap gap-1">
                        {r.subjects.map(sub => (
                          <span key={sub.name} className="text-[11px] bg-slate-100 rounded px-1.5 py-0.5">
                            {sub.name}: <span className="font-semibold">{sub.max === 0 ? "AB" : `${sub.obtained}/${sub.max}`}</span>
                          </span>
                        ))}
                      </div>
                    ) : <span className="text-xs text-muted-foreground">No marks recorded</span>}
                  </TableCell>
                  <TableCell className={cn("text-center text-sm font-bold", pctTone(r.overallPct))}>{r.overallPct === null ? "—" : `${r.overallPct}%`}</TableCell>
                  <TableCell className={cn("text-center text-sm font-semibold", pctTone(r.attendance.pct))}>{r.attendance.pct === null ? "—" : `${r.attendance.pct}%`}</TableCell>
                  <TableCell className="text-center">
                    <Badge variant="outline" className={cn("text-[10px]",
                      r.result === "Pass" ? "border-green-200 text-green-700" : r.result === "Fail" ? "border-red-200 text-red-700" : "text-muted-foreground")}>
                      {r.result}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs min-w-[110px]">
                    {r.improved.length > 0 && <p className="text-green-700">▲ {r.improved.join(", ")}</p>}
                    {r.declined.length > 0 && <p className="text-red-600">▼ {r.declined.join(", ")}</p>}
                    {!r.improved.length && !r.declined.length && <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={() => openPreview(r)}>
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </Button>
                    <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" disabled={busyId === r.student.id || !!bulk} onClick={() => downloadOne(r)}>
                      {busyId === r.student.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      {format.toUpperCase()}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <Dialog open={!!preview} onOpenChange={o => !o && setPreview(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">{preview?.report.student.name} — {month} {year}</DialogTitle>
          </DialogHeader>
          {preview && (
            <div className="max-h-[70vh] overflow-y-auto rounded-lg border bg-slate-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview.url} alt={`Report for ${preview.report.student.name}`} className="w-full" />
            </div>
          )}
          <DialogFooter>
            {(["pdf", "jpeg"] as const).map(f => (
              <Button key={f} variant={f === "pdf" ? "default" : "outline"}
                className={cn("gap-2", f === "pdf" && "bg-[#0D7C8F] hover:bg-[#0D7C8F]/90")}
                onClick={async () => { if (preview) downloadBlob(await reportFile(preview.report, f, centre(settings)), `${nameFor(preview.report)}.${ext(f)}`); }}>
                <Download className="h-4 w-4" /> Download {f.toUpperCase()}
              </Button>
            ))}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
