"use client";

/**
 * One student's mark list for one exam, as printed. Shared by the View dialog
 * (single print) and the page's bulk print, so both come out the same.
 */

import {
  Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { useSettings } from "@/context/SettingsContext";
import { MarkListRow, ResultBadge, dateRange, formatDate } from "./markList";

export function MarkListHeader({ title }: { title: React.ReactNode }) {
  const { settings } = useSettings();
  return (
    <div className="bg-[#1E2A4A] text-white p-6 text-center space-y-1">
      {/* Logo centred (it already carries the name); address underneath.
          The logo has dark text on transparent, so it sits on a white chip. */}
      <div className="flex flex-col items-center gap-2 mb-2">
        <div className="bg-white rounded-md px-3 py-1.5">
          <img src="/Logo-bcc.webp" alt={settings.appName} className="h-12 w-auto object-contain" />
        </div>
        <p className="text-xs text-blue-200">{settings.address}</p>
      </div>
      <div className="border-t border-blue-700 pt-3">{title}</div>
    </div>
  );
}

export function MarkListBody({ row }: { row: MarkListRow }) {
  const { settings } = useSettings();
  const exam = row.exam;
  return (
    <div className="mark-sheet-body p-6 space-y-6">
      {/* Student info */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-slate-50 rounded-lg p-4">
        {[
          { label: "Student Name", value: row.name },
          { label: "Class", value: row.classNumber ? `Class ${row.classNumber}${row.board ? ` · ${row.board}` : ""}` : (row.board || "—") },
          { label: "Roll No", value: row.rollNo || "—" },
          { label: "Exam Date", value: dateRange(exam.subjects) },
        ].map(item => (
          <div key={item.label}>
            <p className="text-xs text-muted-foreground">{item.label}</p>
            <p className="font-semibold text-sm text-[#1E2A4A]">{item.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-lg border overflow-hidden">
        <div className="bg-slate-100 px-4 py-2.5">
          <p className="text-xs text-muted-foreground">Exam Name</p>
          <p className="font-bold text-[#1E2A4A]">{exam.name}</p>
        </div>

        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead>Subject</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Max Marks</TableHead>
              <TableHead className="text-right">Pass Marks</TableHead>
              <TableHead className="text-right">Marks Obtained</TableHead>
              <TableHead className="text-center">Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {exam.subjects.map(sub => (
              <TableRow key={sub.id}>
                <TableCell className="font-medium">{sub.subject}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{formatDate(sub.date)}</TableCell>
                <TableCell className="text-right">{sub.maxMarks}</TableCell>
                <TableCell className="text-right">{sub.passMarks}</TableCell>
                <TableCell className="text-right font-bold text-[#1E2A4A]">
                  {sub.result === "Absent" ? "—" : sub.marksObtained}
                </TableCell>
                <TableCell className="text-center"><ResultBadge result={sub.result} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter className="bg-slate-50">
            <TableRow>
              <TableCell colSpan={2} className="font-semibold">Total</TableCell>
              <TableCell className="text-right font-semibold">{exam.totalMax}</TableCell>
              <TableCell />
              <TableCell className="text-right font-bold text-[#1E2A4A]">{exam.totalObtained}</TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>

        {/* Exam summary */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t px-4 py-3">
          <div>
            <p className="text-xs text-muted-foreground">Total Marks</p>
            <p className="font-bold text-sm text-[#1E2A4A]">{exam.totalObtained} / {exam.totalMax}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Percentage</p>
            <p className="font-bold text-sm text-[#1E2A4A]">{exam.percentage.toFixed(1)}%</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Overall Result</p>
            <ResultBadge result={exam.result} />
          </div>
        </div>
      </div>

      {/* Footer — on paper it sits at the bottom of the sheet (see .mark-sheet-footer) */}
      <div className="mark-sheet-footer space-y-6">
        <div className="grid grid-cols-2 gap-8 pt-10 text-xs text-muted-foreground">
          <div className="border-t pt-2 text-center">Class Teacher</div>
          <div className="border-t pt-2 text-center">Parent / Guardian</div>
        </div>
        <div className="text-center text-xs text-muted-foreground border-t pt-4">
          <p>{settings.appName} — {settings.address}</p>
          <p>Phone: {settings.contactPhone} | Email: {settings.contactEmail}</p>
        </div>
      </div>
    </div>
  );
}

// ─── Printing ────────────────────────────────────────────────────────────────
// Print one element on its own. The rules only apply while the body carries
// PRINT_CLASS (added just before printing, removed after), so they never affect
// printing anywhere else in the app. Everything else is taken out with
// display:none and the element's ancestors are flattened, so the printout is
// only as long as the element — hiding with visibility alone left the rest of
// the page's height behind as blank sheets. Render <style>{MARK_PRINT_CSS}</style>
// on any page that prints this way.

const PRINT_CLASS = "student-marks-printing";
const PRINT_TARGET = "student-marks-print-target";

export const MARK_PRINT_CSS = `
@media print {
  /* margin 0 leaves the browser no room for its own header/footer (date, URL,
     "1/12" page numbers), which made each student's sheet look numbered. The
     8mm white space is put back as padding on each sheet below. */
  @page { size: A4 portrait; margin: 0; }
  /* Fallback for browsers without :has() */
  body.${PRINT_CLASS} * { visibility: hidden; }
  body.${PRINT_CLASS} .${PRINT_TARGET}, body.${PRINT_CLASS} .${PRINT_TARGET} * { visibility: visible; }
  body.${PRINT_CLASS} .${PRINT_TARGET} {
    position: absolute !important; left: 0 !important; top: 0 !important;
    transform: none !important; width: 100% !important; max-width: none !important;
    max-height: none !important; overflow: visible !important;
    border: none !important; box-shadow: none !important;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  @supports selector(:has(*)) {
    body.${PRINT_CLASS} { height: auto !important; min-height: 0 !important; overflow: visible !important; margin: 0 !important; background: #fff !important; }
    body.${PRINT_CLASS} *:not(:has(.${PRINT_TARGET})):not(.${PRINT_TARGET}):not(.${PRINT_TARGET} *) { display: none !important; }
    body.${PRINT_CLASS} *:has(.${PRINT_TARGET}) {
      display: block !important; position: static !important; transform: none !important;
      height: auto !important; min-height: 0 !important; max-height: none !important;
      margin: 0 !important; padding: 0 !important; overflow: visible !important;
      border: 0 !important; box-shadow: none !important; background: transparent !important;
    }
    body.${PRINT_CLASS} .${PRINT_TARGET} { position: static !important; display: block !important; }
  }
  /* One student per sheet (single and bulk print). Each sheet is a full A4 page
     with its own 8mm edge; the signatures + centre address go to the bottom. */
  .mark-sheet-page {
    display: flex !important; flex-direction: column; min-height: 296mm;
    padding: 8mm; box-sizing: border-box;
  }
  /* New sheet before every student but the first (no blank page at the end) */
  .mark-sheet-page + .mark-sheet-page { break-before: page; page-break-before: always; }
  .mark-sheet-page .mark-sheet-body { flex: 1 1 auto; display: flex; flex-direction: column; }
  .mark-sheet-page .mark-sheet-footer { margin-top: auto !important; padding-top: 1.5rem; break-inside: avoid; }
}`;

/** Print `target` on its own, then tidy up. Waits for its images (the logo) first. */
export async function printElement(target: HTMLElement) {
  await Promise.all(Array.from(target.querySelectorAll("img")).map(img =>
    img.complete ? null : new Promise(res => { img.onload = img.onerror = () => res(null); })));
  target.classList.add(PRINT_TARGET);
  document.body.classList.add(PRINT_CLASS);
  const cleanup = () => {
    target.classList.remove(PRINT_TARGET);
    document.body.classList.remove(PRINT_CLASS);
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}
