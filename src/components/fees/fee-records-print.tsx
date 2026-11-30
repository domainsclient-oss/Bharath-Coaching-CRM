"use client";

/**
 * Printed fee records — a clean A4 (landscape) document on its own:
 * letterhead with logo, summary figures, every filtered record with totals,
 * and signature lines. Nothing else on the screen (sidebar, header, filters,
 * buttons) is printed.
 *
 * It is rendered straight into <body> (a portal) only while printing, and the
 * print rules hide every other child of <body>. That is what keeps the admin
 * sidebar and header off the paper, whatever the page layout looks like.
 *
 *   {printing && <FeeRecordsPrint … onDone={() => setPrinting(false)} />}
 */

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ReportFooter, ReportLetterhead, StatTile, GOLD, NAVY, TEAL } from "@/components/work-done/report-letterhead";

export interface PrintFeeRow {
  id: string;
  billNo?: string;
  studentName?: string;
  studentStatus: string;
  /** "Course Fee", "Exam Fee" … */
  feeFor: string;
  /** Short note under it (e.g. "Board exam – March 2027"); empty when it only repeats the type. */
  feeNote?: string;
  className?: string;
  totalFee: number;
  amountPaid: number;
  balance: number;
  dueDate?: string;
  overdue: boolean;
  /** Days past the due date (0 when not overdue). */
  overdueDays?: number;
  paymentDate?: string | null;
  mode?: string | null;
  status: string;
}

const ROOT_ID = "fee-records-print";

const CSS = `
#${ROOT_ID} { display: none; }
@media print {
  /* A4 landscape. Margins are made by the spacer rows below, so the browser
     has no room for its own header/footer (URL, date). */
  @page { size: A4 landscape; margin: 0; }
  html, body { background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
  body > *:not(#${ROOT_ID}) { display: none !important; }
  #${ROOT_ID} { display: block !important; padding: 0 10mm; color: #0f172a; font-size: 10.5px; }
  #${ROOT_ID}, #${ROOT_ID} * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  #${ROOT_ID} .page-frame { width: 100%; border-collapse: collapse; }
  #${ROOT_ID} .page-frame > thead > tr > td, #${ROOT_ID} .page-frame > tfoot > tr > td { height: 10mm; padding: 0; }
  #${ROOT_ID} thead { display: table-header-group; }
  #${ROOT_ID} tfoot { display: table-footer-group; }
  #${ROOT_ID} tr, #${ROOT_ID} .keep { break-inside: avoid; page-break-inside: avoid; }
}
#${ROOT_ID} .grid-table { width: 100%; border-collapse: collapse; }
#${ROOT_ID} .grid-table th {
  background: ${NAVY}; color: #fff; font-size: 9.5px; font-weight: 600; text-transform: uppercase;
  letter-spacing: .03em; padding: 6px 6px; text-align: left; white-space: nowrap;
}
#${ROOT_ID} .grid-table td { padding: 4px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
#${ROOT_ID} .sub { display: block; font-size: 9px; color: #64748b; font-weight: 400; }
#${ROOT_ID} .grid-table tbody tr:nth-child(even) td { background: #f8fafc; }
#${ROOT_ID} .grid-table .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
#${ROOT_ID} .grid-table .total td { background: #eef6f8 !important; font-weight: 700; border-top: 2px solid ${TEAL}; }
#${ROOT_ID} .pill { display: inline-block; border-radius: 999px; padding: 1px 7px; font-size: 9px; font-weight: 600; white-space: nowrap; }
#${ROOT_ID} .note { display: block; max-width: 150px; font-size: 9.5px; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;

const inr = (n: number) => `₹${(n ?? 0).toLocaleString("en-IN")}`;
const STATUS_STYLE: Record<string, { background: string; color: string }> = {
  Paid:             { background: "#dcfce7", color: "#15803d" },
  "Partially Paid": { background: "#fef3c7", color: "#b45309" },
  Unpaid:           { background: "#fee2e2", color: "#b91c1c" },
};

export function FeeRecordsPrint({ rows, filters, onDone }: {
  rows: PrintFeeRow[];
  /** What the list was narrowed to, e.g. "Class 10 · Due"; empty for everything. */
  filters: string;
  onDone: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  // Once on the page (and the logo has loaded), open the print dialog; tidy up after.
  useEffect(() => {
    let cancelled = false;
    const finish = () => { if (!cancelled) onDone(); };
    window.addEventListener("afterprint", finish, { once: true });
    (async () => {
      const imgs = Array.from(rootRef.current?.querySelectorAll("img") ?? []);
      await Promise.all(imgs.map(img => (img.complete ? Promise.resolve() : img.decode().catch(() => {}))));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (cancelled) return;
      window.print();
      // "afterprint" ends it. A long fallback only for a browser that never sends it —
      // short enough to free the Print button, long enough not to cut a print short
      // where print() returns before the dialog closes (e.g. phones).
      setTimeout(finish, 60_000);
    })();
    return () => { cancelled = true; window.removeEventListener("afterprint", finish); };
  }, [onDone]);

  const billed = rows.reduce((s, r) => s + r.totalFee, 0);
  const paid = rows.reduce((s, r) => s + r.amountPaid, 0);
  const balance = rows.reduce((s, r) => s + r.balance, 0);
  const overdue = rows.filter(r => r.overdue).length;
  const today = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

  return createPortal(
    <div id={ROOT_ID} ref={rootRef}>
      <style>{CSS}</style>
      {/* Spacer rows repeat on every sheet: the top and bottom page margins. */}
      <table className="page-frame">
        <thead><tr><td /></tr></thead>
        <tfoot><tr><td /></tr></tfoot>
        <tbody><tr><td>
          <div className="keep">
            <ReportLetterhead
              title="Fee Records Report"
              subtitle={filters || "All fee records"}
              meta={[
                { label: "Records", value: String(rows.length) },
                { label: "Filters", value: filters || "None" },
                { label: "Printed on", value: today },
              ]}
            />
          </div>

          <div className="keep" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, margin: "14px 0" }}>
            <StatTile label="Total Billed" value={inr(billed)} accent={NAVY} />
            <StatTile label="Collected" value={inr(paid)} accent="#059669" />
            <StatTile label="Balance Due" value={inr(balance)} accent="#dc2626" />
            <StatTile label="Overdue Records" value={overdue} accent={GOLD} />
          </div>

          <table className="grid-table">
            <thead>
              <tr>
                <th>#</th><th>Bill No</th><th>Student</th><th>Fee For</th><th>Class</th>
                <th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th>
                <th>Due Date</th><th>Last Paid</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td style={{ color: "#64748b" }}>{i + 1}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.billNo || "—"}</td>
                  <td style={{ fontWeight: 600, color: NAVY }}>
                    {r.studentName || "—"}
                    {r.studentStatus !== "Active" && <span style={{ fontWeight: 400, color: "#64748b" }}> ({r.studentStatus})</span>}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {r.feeFor || "—"}
                    {r.feeNote && <span className="note">{r.feeNote}</span>}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.className ? `Class ${r.className}` : "—"}</td>
                  <td className="num">{inr(r.totalFee)}</td>
                  <td className="num" style={{ color: "#047857" }}>{inr(r.amountPaid)}</td>
                  <td className="num" style={{ color: r.balance > 0 ? "#b91c1c" : "#047857", fontWeight: 600 }}>{inr(r.balance)}</td>
                  <td style={{ whiteSpace: "nowrap", color: r.overdue ? "#b91c1c" : undefined, fontWeight: r.overdue ? 600 : undefined }}>
                    {r.dueDate || "—"}
                    {r.overdue && <span className="sub" style={{ color: "#b91c1c", fontWeight: 600 }}>{r.overdueDays ? `${r.overdueDays} day${r.overdueDays === 1 ? "" : "s"} overdue` : "Overdue"}</span>}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {r.paymentDate || "—"}
                    {r.paymentDate && r.mode && <span className="sub">{r.mode}</span>}
                  </td>
                  <td>
                    <span className="pill" style={STATUS_STYLE[r.status] ?? { background: "#f1f5f9", color: "#475569" }}>{r.status}</span>
                  </td>
                </tr>
              ))}
              <tr className="total">
                <td colSpan={5}>Total ({rows.length} record{rows.length === 1 ? "" : "s"})</td>
                <td className="num">{inr(billed)}</td>
                <td className="num">{inr(paid)}</td>
                <td className="num">{inr(balance)}</td>
                <td colSpan={3} />
              </tr>
            </tbody>
          </table>

          <div className="keep" style={{ marginTop: 18 }}>
            <ReportFooter />
          </div>
        </td></tr></tbody>
      </table>
    </div>,
    document.body,
  );
}
