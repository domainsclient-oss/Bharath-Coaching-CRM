"use client";

/**
 * Staff Monthly Attendance Register — one row per staff member, one column per
 * day of the month (P / A / H / L), with each person's totals and attendance %.
 * Downloads as a landscape PDF (letterhead + logo) or an Excel (CSV) sheet,
 * for all staff or one person. Reads the `staffAttendance` records saved on
 * Attendance → Staff.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { normalizeAttStatus } from "@/lib/attendanceStatus";
import { createPortal } from "react-dom";
import { FileDown, Loader2 } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/config/firebase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { downloadElementAsPdf } from "@/lib/domToPdf";
import { downloadBlob } from "@/lib/reportFiles";
import { ReportFooter, ReportLetterhead, NAVY } from "@/components/work-done/report-letterhead";

interface StaffDoc { id: string; staffId?: string; name: string; role?: string; status?: string }
interface AttDoc { staffId: string; staffName?: string; role?: string; date: string; status: string; branchId?: string }

const ALL = "__all__";
const MARK: Record<string, string> = { Present: "P", Absent: "A", "Half-Day": "H", Leave: "L" };
const MARK_STYLE: Record<string, { bg: string; fg: string }> = {
  P: { bg: "#dcfce7", fg: "#15803d" },
  A: { bg: "#fee2e2", fg: "#b91c1c" },
  H: { bg: "#dbeafe", fg: "#1d4ed8" },
  L: { bg: "#fef3c7", fg: "#b45309" },
};

interface Row {
  id: string; name: string; code: string; role: string;
  marks: string[];                       // per day: "P" | "A" | "H" | "L" | ""
  present: number; absent: number; halfDay: number; leave: number; marked: number; pct: number;
}

/** "2026-11" → its days, with weekday letters. */
function daysOf(month: string) {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(y, m - 1, i + 1);
    return { day: i + 1, key: `${month}-${String(i + 1).padStart(2, "0")}`, wd: "SMTWTFS"[d.getDay()], sunday: d.getDay() === 0 };
  });
}

export function buildRows(staff: StaffDoc[], records: AttDoc[], month: string, staffId: string): Row[] {
  const days = daysOf(month);
  const byStaff = new Map<string, Map<string, string>>();
  records.forEach(r => {
    const m = byStaff.get(r.staffId) ?? new Map<string, string>();
    m.set(r.date, MARK[normalizeAttStatus(r.status)] ?? "");
    byStaff.set(r.staffId, m);
  });
  // Active staff, plus anyone with attendance this month (e.g. left mid-month).
  const people = new Map<string, { id: string; name: string; code: string; role: string }>();
  staff.filter(s => (s.status ?? "Active") === "Active" || byStaff.has(s.id))
    .forEach(s => people.set(s.id, { id: s.id, name: s.name, code: s.staffId ?? "", role: s.role ?? "" }));
  records.forEach(r => { if (!people.has(r.staffId)) people.set(r.staffId, { id: r.staffId, name: r.staffName ?? "—", code: "", role: r.role ?? "" }); });

  return [...people.values()]
    .filter(p => staffId === ALL || p.id === staffId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(p => {
      const got = byStaff.get(p.id) ?? new Map<string, string>();
      const marks = days.map(d => got.get(d.key) ?? "");
      const count = (c: string) => marks.filter(x => x === c).length;
      const present = count("P"), absent = count("A"), halfDay = count("H"), leave = count("L");
      const marked = present + absent + halfDay + leave;
      return { ...p, marks, present, absent, halfDay, leave, marked,
        pct: marked ? Math.round(((present + halfDay * 0.5) / marked) * 100) : 0 };
    });
}

const monthLabel = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};

/** The register as a page — rendered off-screen, then saved as a PDF. */
export function Register({ rows, month }: { rows: Row[]; month: string }) {
  const days = daysOf(month);
  const totals = rows.reduce((t, r) => ({ p: t.p + r.present, a: t.a + r.absent, h: t.h + r.halfDay, l: t.l + r.leave }), { p: 0, a: 0, h: 0, l: 0 });
  const th: React.CSSProperties = { background: NAVY, color: "#fff", fontSize: 9, fontWeight: 600, padding: "5px 3px", textAlign: "center", border: "1px solid #334155" };
  const td: React.CSSProperties = { fontSize: 9.5, padding: "4px 3px", textAlign: "center", border: "1px solid #e2e8f0" };
  return (
    <div className="space-y-4 bg-white p-6">
      <ReportLetterhead
        title="Staff Attendance Register"
        subtitle={monthLabel(month)}
        meta={[
          { label: "Month", value: monthLabel(month) },
          { label: "Staff", value: String(rows.length) },
          { label: "Printed on", value: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) },
        ]}
      />
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ ...th, textAlign: "left", width: 26 }}>#</th>
            <th style={{ ...th, textAlign: "left", minWidth: 150 }}>Staff</th>
            {days.map(d => (
              <th key={d.day} style={{ ...th, background: d.sunday ? "#475569" : NAVY, width: 22 }}>
                {d.day}<div style={{ fontWeight: 400, opacity: 0.75 }}>{d.wd}</div>
              </th>
            ))}
            {["P", "A", "H", "L", "%"].map(h => <th key={h} style={{ ...th, width: 28 }}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td style={{ ...td, textAlign: "left", color: "#64748b" }}>{i + 1}</td>
              <td style={{ ...td, textAlign: "left", whiteSpace: "nowrap" }}>
                <span style={{ fontWeight: 600, color: NAVY }}>{r.name}</span>
                {(r.role || r.code) && <span style={{ fontSize: 8.5, color: "#64748b" }}> · {[r.role, r.code].filter(Boolean).join(" · ")}</span>}
              </td>
              {r.marks.map((m, j) => (
                <td key={j} style={{ ...td, fontWeight: 700, background: m ? MARK_STYLE[m].bg : days[j].sunday ? "#f1f5f9" : undefined, color: m ? MARK_STYLE[m].fg : "#cbd5e1" }}>
                  {m || "·"}
                </td>
              ))}
              <td style={{ ...td, fontWeight: 700, color: "#15803d" }}>{r.present}</td>
              <td style={{ ...td, fontWeight: 700, color: "#b91c1c" }}>{r.absent}</td>
              <td style={{ ...td, fontWeight: 700, color: "#1d4ed8" }}>{r.halfDay}</td>
              <td style={{ ...td, fontWeight: 700, color: "#b45309" }}>{r.leave}</td>
              <td style={{ ...td, fontWeight: 700, color: NAVY }}>{r.marked ? `${r.pct}%` : "—"}</td>
            </tr>
          ))}
          <tr>
            <td colSpan={2 + days.length} style={{ ...td, textAlign: "right", fontWeight: 700, background: "#eef6f8" }}>Total</td>
            <td style={{ ...td, fontWeight: 700, background: "#eef6f8" }}>{totals.p}</td>
            <td style={{ ...td, fontWeight: 700, background: "#eef6f8" }}>{totals.a}</td>
            <td style={{ ...td, fontWeight: 700, background: "#eef6f8" }}>{totals.h}</td>
            <td style={{ ...td, fontWeight: 700, background: "#eef6f8" }}>{totals.l}</td>
            <td style={{ ...td, background: "#eef6f8" }} />
          </tr>
        </tbody>
      </table>
      <p style={{ fontSize: 9.5, color: "#64748b" }}>
        P = Present · A = Absent · H = Half-Day (counts ½) · L = Leave · “·” = not marked · % = (Present + ½ Half-Day) ÷ days marked
      </p>
      <ReportFooter />
    </div>
  );
}

export function StaffMonthlyReportDialog({ open, onOpenChange, initialMonth }: {
  open: boolean; onOpenChange: (o: boolean) => void;
  /** "YYYY-MM" to open on (e.g. the month picked on the page) */
  initialMonth?: string;
}) {
  const { currentBranch } = useBranch();
  const { data: staff } = useFirestoreCollection<StaffDoc>("staff", open ? currentBranch : null);
  const now = new Date();
  const [month, setMonth] = useState(initialMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  useEffect(() => { if (open && initialMonth) setMonth(initialMonth); }, [open, initialMonth]);
  const [staffId, setStaffId] = useState(ALL);
  const [busy, setBusy] = useState<"pdf" | "csv" | null>(null);
  const [pdfRows, setPdfRows] = useState<Row[] | null>(null);   // set while the PDF is being drawn
  const regRef = useRef<HTMLDivElement>(null);

  const staffOptions = useMemo(() => [...staff].sort((a, b) => a.name.localeCompare(b.name)), [staff]);

  /** The month's records for this branch (date range only, then the branch — no extra index needed). */
  const load = async () => {
    const days = daysOf(month);
    const snap = await getDocs(query(collection(db, "staffAttendance"),
      where("date", ">=", days[0].key), where("date", "<=", days[days.length - 1].key)));
    return snap.docs.map(d => d.data() as AttDoc).filter(r => !currentBranch || r.branchId === currentBranch);
  };
  const fileBase = () => {
    const who = staffId === ALL ? "all-staff" : (staff.find(s => s.id === staffId)?.name ?? "staff").replace(/[^\p{L}\p{N}]+/gu, "-");
    return `staff-attendance-${month}-${who}`;
  };

  const downloadCsv = async () => {
    setBusy("csv");
    try {
      const rows = buildRows(staff, await load(), month, staffId);
      if (!rows.length) { toast({ title: "No staff to show", description: monthLabel(month) }); return; }
      const days = daysOf(month);
      const grid = [
        [`Staff Attendance Register — ${monthLabel(month)}`],
        ["#", "Staff", "Role", "Staff ID", ...days.map(d => `${d.day} ${d.wd}`), "Present", "Absent", "Half-Day", "Leave", "Days Marked", "Attendance %"],
        ...rows.map((r, i) => [i + 1, r.name, r.role, r.code, ...r.marks, r.present, r.absent, r.halfDay, r.leave, r.marked, r.marked ? `${r.pct}%` : ""]),
      ];
      const csv = grid.map(row => row.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
      downloadBlob(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), `${fileBase()}.csv`);
      toast({ title: "Downloaded", description: `${rows.length} staff · ${monthLabel(month)}` });
    } catch (err) {
      console.error("[staff register csv]", err);
      toast({ variant: "destructive", title: "Could not create the report", description: "Please try again." });
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async () => {
    setBusy("pdf");
    try {
      const rows = buildRows(staff, await load(), month, staffId);
      if (!rows.length) { toast({ title: "No staff to show", description: monthLabel(month) }); setBusy(null); return; }
      setPdfRows(rows);   // the effect below draws it, then saves
    } catch (err) {
      console.error("[staff register pdf]", err);
      toast({ variant: "destructive", title: "Could not create the report", description: "Please try again." });
      setBusy(null);
    }
  };
  useEffect(() => {
    if (!pdfRows) return;
    (async () => {
      try {
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (regRef.current) await downloadElementAsPdf(regRef.current, `${fileBase()}.pdf`, 1120, { landscape: true });
        toast({ title: "Downloaded", description: `${pdfRows.length} staff · ${monthLabel(month)}` });
      } catch (err) {
        console.error("[staff register pdf]", err);
        toast({ variant: "destructive", title: "Could not create the PDF", description: "Try the Excel download instead." });
      } finally {
        setPdfRows(null);
        setBusy(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfRows]);

  return (
    <Dialog open={open} onOpenChange={o => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Staff Monthly Attendance Report</DialogTitle>
          <DialogDescription>Day-by-day register for a month — every staff member, or one person.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-1">
          <div className="space-y-1.5">
            <Label>Month</Label>
            <Input type="month" value={month} max={`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`}
              onChange={e => e.target.value && setMonth(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Staff</Label>
            <Select value={staffId} onValueChange={setStaffId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Staff</SelectItem>
                {staffOptions.map(s => <SelectItem key={s.id} value={s.id}>{s.name}{s.role ? ` — ${s.role}` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="gap-2" onClick={downloadCsv} disabled={!!busy}>
            {busy === "csv" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Excel (CSV)
          </Button>
          <Button className="gap-2 bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={downloadPdf} disabled={!!busy}>
            {busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Download PDF
          </Button>
        </DialogFooter>

        {/* Drawn off-screen only while the PDF is made */}
        {pdfRows && createPortal(
          <div aria-hidden style={{ position: "fixed", left: -10000, top: 0, width: 1120, pointerEvents: "none" }}>
            <div ref={regRef}><Register rows={pdfRows} month={month} /></div>
          </div>,
          document.body,
        )}
      </DialogContent>
    </Dialog>
  );
}

export function StaffMonthlyReportButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" className={`gap-2 ${className ?? ""}`} onClick={() => setOpen(true)}>
        <FileDown className="h-4 w-4" /> Monthly Report
      </Button>
      <StaffMonthlyReportDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
