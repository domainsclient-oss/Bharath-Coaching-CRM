"use client";

/**
 * Monthly Attendance Report (PDF) — pick Academic Year, Month, Class,
 * Student and Subject (All Subjects, or one of the student's subjects), then
 * download. "All students" downloads one PDF per student in a
 * ZIP. Reads the existing `studentAttendance` and `workLogs` records only.
 *
 * Used on Attendance → Students (any student) and on a student's profile
 * (that student only, via `student`).
 */

import { useEffect, useMemo, useState } from "react";
import { Download, FileDown, Loader2 } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { db } from "@/config/firebase";
import { CLASSES, classNumberOf } from "@/config/academics";
import { academicYearOf, ACADEMIC_YEAR_START_MONTH } from "@/config/academicYear";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { WORK_LOGS } from "@/lib/workLogs";
import { downloadBlob, makeZip } from "@/lib/reportFiles";
import {
  academicYearMonths, attendanceFileName, buildMonthlyAttendance, monthRange, MONTH_NAMES,
  subjectsForStudent, takesSubject,
  type AttRecord, type AttStudent, type AttWorkLog,
} from "@/lib/attendanceReport";
import { attendanceReportPdf } from "@/lib/attendanceReportPdf";
import { subjectKey } from "@/lib/subjects";

interface StudentDoc extends AttStudent { status?: string; branchId?: string }
type Rec = AttRecord & { branchId?: string };
type Log = AttWorkLog & { branchId?: string };

const ALL = "__all__";

/** Academic years offered: this one and the four before it. */
function yearOptions() {
  const start = Number(academicYearOf().slice(0, 4));
  return Array.from({ length: 5 }, (_, i) => `${start - i}-${start - i + 1}`);
}

/** Month value "2026-10" for the given month. */
const mKey = (m: { month: number; year: number }) => `${m.year}-${String(m.month).padStart(2, "0")}`;

export function MonthlyAttendanceReportDialog({ open, onOpenChange, student }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fixed student (profile page). Without it, class + student are chosen here. */
  student?: StudentDoc;
}) {
  const { currentBranch } = useBranch();
  const { data: students } = useFirestoreCollection<StudentDoc>("students", student ? null : currentBranch);

  const now = new Date();
  const [academicYear, setAcademicYear] = useState(academicYearOf());
  const [month, setMonth] = useState(mKey({ month: now.getMonth() + 1, year: now.getFullYear() }));
  const [cls, setCls] = useState("");
  const [studentId, setStudentId] = useState("");
  const [subject, setSubject] = useState(ALL);   // ALL = All Subjects
  const [busy, setBusy] = useState<string | null>(null);

  const months = useMemo(() => academicYearMonths(academicYear, ACADEMIC_YEAR_START_MONTH), [academicYear]);
  // Keep the month inside the chosen academic year.
  useEffect(() => {
    if (!months.some(m => mKey(m) === month)) {
      const cur = months.find(m => mKey(m) === mKey({ month: now.getMonth() + 1, year: now.getFullYear() }));
      setMonth(mKey(cur ?? months[0]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [months]);

  const inClass = useMemo(() => students
    .filter(s => !cls || cls === ALL || classNumberOf(s.class) === cls)
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "")), [students, cls]);
  useEffect(() => { setStudentId(""); }, [cls]);

  const [y, m] = month.split("-").map(Number);
  const monthLabel = `${MONTH_NAMES[m - 1]} ${y}`;

  // The month's Daily Work Done — gives the subject choices when a profile lists none.
  const [monthLogs, setMonthLogs] = useState<Log[]>([]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const { start, end } = monthRange(m, y);
    getDocs(query(collection(db, WORK_LOGS), where("date", ">=", start), where("date", "<=", end)))
      .then(snap => { if (alive) setMonthLogs(snap.docs.map(d => d.data() as Log)); })
      .catch(() => { if (alive) setMonthLogs([]); });
    return () => { alive = false; };
  }, [open, m, y]);

  /** Attendance + work logs for the month (for one student, or everyone). */
  const fetchMonth = async (onlyStudentId?: string) => {
    const { start, end } = monthRange(m, y);
    const mine = <T extends { branchId?: string }>(d: T) => !d.branchId || !currentBranch || d.branchId === currentBranch;
    const attQ = onlyStudentId
      ? query(collection(db, "studentAttendance"), where("studentId", "==", onlyStudentId))
      : query(collection(db, "studentAttendance"), where("date", ">=", start), where("date", "<=", end));
    const [att, logs] = await Promise.all([
      getDocs(attQ),
      getDocs(query(collection(db, WORK_LOGS), where("date", ">=", start), where("date", "<=", end))),
    ]);
    const records = att.docs.map(d => d.data() as Rec).filter(r => mine(r) && r.date >= start && r.date <= end);
    const workLogs = logs.docs.map(d => d.data() as Log).filter(mine);
    return { records, workLogs };
  };

  const downloadOne = async (s: StudentDoc) => {
    setBusy("one");
    try {
      const { records, workLogs } = await fetchMonth(s.id);
      const subj = subject === ALL ? undefined : subject;
      const report = buildMonthlyAttendance(s, records, workLogs, m, y, { subject: subj });
      downloadBlob(await attendanceReportPdf(report), attendanceFileName(s.name, m, y, subj));
      toast({
        title: "Report downloaded",
        description: report.workingDays
          ? `${s.name}${subj ? ` (${subj})` : ""} — ${monthLabel}, ${report.workingDays} working day(s).`
          : subj ? `No ${subj} classes were recorded for ${s.name} in ${monthLabel}.` : `${s.name} has no attendance in ${monthLabel}.`,
      });
    } catch (err) {
      console.error("Attendance report failed:", err);
      toast({ variant: "destructive", title: "Could not create the report", description: "Please try again." });
    } finally {
      setBusy(null);
    }
  };

  const downloadAll = async () => {
    setBusy("all");
    try {
      const { records, workLogs } = await fetchMonth();
      const subj = subject === ALL ? undefined : subject;
      const withRecords = new Set(records.map(r => r.studentId));
      // One subject: only students who take it.
      const list = inClass.filter(s => withRecords.has(s.id) && (!subj || takesSubject(s, subj)));
      if (!list.length) {
        toast({ variant: "destructive", title: "No attendance found", description: `No attendance was recorded in ${monthLabel} for the selected class${subj ? ` and ${subj}` : ""}.` });
        return;
      }
      const files: { name: string; blob: Blob }[] = [];
      const used = new Set<string>();
      for (const s of list) {
        const report = buildMonthlyAttendance(s, records, workLogs, m, y, { subject: subj });
        let name = attendanceFileName(s.name, m, y, subj);
        if (used.has(name)) name = name.replace(/\.pdf$/, `_${s.id.slice(0, 5)}.pdf`);  // two students, same name
        used.add(name);
        files.push({ name, blob: await attendanceReportPdf(report) });
      }
      const clsPart = cls && cls !== ALL ? `Class_${cls}_` : "";
      const subjPart = subj ? `${subj.trim().replace(/[^\p{L}\p{N}]+/gu, "_")}_` : "";
      downloadBlob(await makeZip(files), `${clsPart}${subjPart}Attendance_${MONTH_NAMES[m - 1]}_${y}.zip`);
      const skipped = inClass.length - list.length;
      toast({
        title: `${files.length} report${files.length > 1 ? "s" : ""} downloaded`,
        description: `One PDF per student, in a ZIP.${skipped ? ` ${skipped} student(s) skipped (no attendance this month${subj ? ` or not taking ${subj}` : ""}).` : ""}`,
      });
    } catch (err) {
      console.error("Bulk attendance report failed:", err);
      toast({ variant: "destructive", title: "Could not create the reports", description: "Please try again." });
    } finally {
      setBusy(null);
    }
  };

  const chosen = student ?? students.find(s => s.id === studentId);
  const isAll = !student && studentId === ALL;

  // Subject choices: the chosen student's subjects; for bulk, every subject of the class.
  const subjectOptions = useMemo(() => {
    const pool = isAll ? inClass : chosen ? [chosen] : [];
    const seen = new Map<string, string>();
    pool.forEach(s => subjectsForStudent(s, monthLogs, m, y).forEach(n => { const k = subjectKey(n); if (!seen.has(k)) seen.set(k, n); }));
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [isAll, inClass, chosen, monthLogs, m, y]);
  // Reset to All Subjects when the choice no longer exists.
  useEffect(() => {
    if (subject !== ALL && !subjectOptions.some(o => subjectKey(o) === subjectKey(subject))) setSubject(ALL);
  }, [subjectOptions, subject]);

  return (
    <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[#1E2A4A]">Monthly Attendance Report</DialogTitle>
          <DialogDescription>
            {student ? `${student.name} — download a printable PDF for a month.` : "Download a printable PDF for one student, or all students of a class."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Academic Year</Label>
            <Select value={academicYear} onValueChange={setAcademicYear}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{yearOptions().map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Month</Label>
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {months.map(mm => <SelectItem key={mKey(mm)} value={mKey(mm)}>{MONTH_NAMES[mm.month - 1]} {mm.year}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {!student && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Class</Label>
                <Select value={cls} onValueChange={setCls}>
                  <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All Classes</SelectItem>
                    {CLASSES.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Student Name</Label>
                <Select value={studentId} onValueChange={setStudentId} disabled={!cls}>
                  <SelectTrigger><SelectValue placeholder={cls ? "Select student" : "Select class first"} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL} className="font-medium">All students (bulk)</SelectItem>
                    {inClass.length > 0 && <SelectSeparator />}
                    {inClass.map(s => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}{cls === ALL && s.class ? ` · ${classNumberOf(s.class) || s.class}` : ""}
                        {s.status && s.status !== "Active" ? ` (${s.status})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Subject</Label>
          <Select value={subject} onValueChange={setSubject} disabled={!chosen && !isAll}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Subjects</SelectItem>
              {subjectOptions.length > 0 && <SelectSeparator />}
              {subjectOptions.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
          {subject !== ALL && (
            <p className="text-[11px] text-muted-foreground">
              Only the days {subject} was taught (from Daily Work Done) are shown and counted.
              {isAll && ` Students who don't take ${subject} are skipped.`}
            </p>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          Portions come from Teaching Plans → Daily Work Done. X = Present, A = Absent.
          {isAll && " Bulk download gives one PDF per student (only students with attendance that month), in a ZIP."}
        </p>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={!!busy}>Cancel</Button>
          {isAll ? (
            <Button className="bg-[#0D7C8F] gap-2" onClick={downloadAll} disabled={!!busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {busy ? "Preparing..." : "Download All (ZIP)"}
            </Button>
          ) : (
            <Button className="bg-[#0D7C8F] gap-2" onClick={() => chosen && downloadOne(chosen)} disabled={!!busy || !chosen}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              {busy ? "Preparing..." : "Download PDF"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Button + dialog, ready to drop into a page. */
export function MonthlyAttendanceReportButton({ student, label = "Monthly Report (PDF)", className }: {
  student?: StudentDoc; label?: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" className={className ?? "gap-2 border-[#0D7C8F]/40 text-[#0D7C8F]"} onClick={() => setOpen(true)}>
        <FileDown className="h-4 w-4" /> {label}
      </Button>
      <MonthlyAttendanceReportDialog open={open} onOpenChange={setOpen} student={student} />
    </>
  );
}
