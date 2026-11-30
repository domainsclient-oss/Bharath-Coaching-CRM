/**
 * Draws the monthly attendance report (black & white, A4) and turns it into a
 * PDF. Drawn on canvas like the other reports, so it needs no PDF library and
 * looks the same on every computer.
 *
 * Layout (each page): logo, BHARATH COACHING CENTRE, ATTENDANCE REPORT – MM/YYYY,
 * STUDENTS NAME and class/board, then a bordered table DATE | PORTION | subjects.
 * Long months continue on further pages with the table header repeated; the
 * summary box (working days / present / absent) follows the last row.
 */

import { canvasToJpeg, jpegsToPdf } from "@/lib/reportFiles";
import { prepareReportFonts } from "@/lib/studentReport";
import { classBoardLabel, type MonthlyAttendance } from "@/lib/attendanceReport";

// A4 at 150 dpi
const W = 1240, H = 1754, M = 80;
const INK = "#000000", GREY = "#555555";
const LOGO_SRC = "/Logo-bcc.webp";
const CENTRE = "BHARATH COACHING CENTRE";

let FONT = `"DM Sans", Helvetica, Arial, sans-serif`;

let logoPromise: Promise<HTMLImageElement | null> | null = null;
function loadLogo(): Promise<HTMLImageElement | null> {
  logoPromise ??= new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);   // report still works without it
    img.src = LOGO_SRC;
  });
  return logoPromise;
}

async function prepare() {
  await prepareReportFonts();
  const body = typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily : "";
  if (body) FONT = `${body}, "DM Sans", Helvetica, Arial, sans-serif`;
  return loadLogo();
}

function setFont(ctx: CanvasRenderingContext2D, size: number, bold = false) {
  ctx.font = `${bold ? "bold" : "normal"} ${size}px ${FONT}`;
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, bold = false, align: CanvasTextAlign = "left", color = INK) {
  setFont(ctx, size, bold);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(s, x, y);
}

/** Split text into lines that fit `maxWidth` (long words are broken). */
function wrapLines(ctx: CanvasRenderingContext2D, s: string, maxWidth: number, size: number): string[] {
  setFont(ctx, size);
  const lines: string[] = [];
  let line = "";
  for (const word of s.split(/\s+/).filter(Boolean)) {
    let w = word;
    while (ctx.measureText(w).width > maxWidth) {           // break very long words
      let cut = w.length - 1;
      while (cut > 1 && ctx.measureText(w.slice(0, cut)).width > maxWidth) cut--;
      if (line) { lines.push(line); line = ""; }
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
    }
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

// ─── Layout ───────────────────────────────────────────────────────────────────

const TABLE_FONT = 21, LINE_H = 28, PAD_Y = 12, HEAD_H = 56;
const DATE_W = 170, MIN_SUBJ_W = 120, MAX_SUBJ_W = 170;

function columnWidths(ctx: CanvasRenderingContext2D, columns: string[]) {
  const tableW = W - 2 * M;
  setFont(ctx, TABLE_FONT, true);
  const widths = columns.map(c => Math.min(MAX_SUBJ_W, Math.max(MIN_SUBJ_W, ctx.measureText(c).width + 32)));
  let subjTotal = widths.reduce((a, b) => a + b, 0);
  // Keep PORTION at least ~40% of the table even with many subjects.
  const maxSubj = tableW - DATE_W - tableW * 0.4;
  if (subjTotal > maxSubj) {
    const f = maxSubj / subjTotal;
    widths.forEach((w, i) => { widths[i] = Math.floor(w * f); });
    subjTotal = widths.reduce((a, b) => a + b, 0);
  }
  return { tableW, portionW: tableW - DATE_W - subjTotal, subjW: widths };
}

function drawHeader(ctx: CanvasRenderingContext2D, r: MonthlyAttendance, logo: HTMLImageElement | null, page: number, pages: number): number {
  let y = M;
  if (logo) {
    const lh = 110, lw = Math.min(380, (logo.width / logo.height) * lh);
    // Black-and-white report: the logo is drawn in greyscale.
    ctx.save();
    ctx.filter = "grayscale(1)";
    ctx.drawImage(logo, (W - lw) / 2, y, lw, lh);
    ctx.restore();
    y += lh + 26;
  }
  text(ctx, CENTRE, W / 2, y + 18, 40, true, "center");
  y += 62;
  const mm = String(r.month).padStart(2, "0");
  text(ctx, `ATTENDANCE REPORT – ${mm}/${r.year}`, W / 2, y + 14, 30, true, "center");
  y += 40;
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke();
  y += 34;

  // Student details (bold label + bold value), on every page so loose pages stay identifiable.
  setFont(ctx, 24, true);
  const label = "STUDENTS NAME: ";
  text(ctx, label, M, y, 24, true);
  text(ctx, r.student.name.toUpperCase(), M + ctx.measureText(label).width, y, 24, true);
  if (pages > 1) text(ctx, `Page ${page} of ${pages}`, W - M, y, 18, false, "right", GREY);
  y += 38;
  text(ctx, classBoardLabel(r.student) || "—", M, y, 24, true);
  if (r.subject) text(ctx, `SUBJECT: ${r.subject.toUpperCase()}`, W - M, y, 24, true, "right");
  return y + 36;
}

function drawTableHead(ctx: CanvasRenderingContext2D, columns: string[], y: number, cw: ReturnType<typeof columnWidths>) {
  ctx.fillStyle = "#E6E6E6";
  ctx.fillRect(M, y, cw.tableW, HEAD_H);
  const cells = [["DATE", DATE_W], ["PORTION", cw.portionW], ...columns.map((c, i) => [c, cw.subjW[i]] as const)] as const;
  let x = M;
  cells.forEach(([label, w]) => {
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w as number, HEAD_H);
    setFont(ctx, TABLE_FONT, true);
    let s = String(label);
    while (s.length > 2 && ctx.measureText(s).width > (w as number) - 12) s = s.slice(0, -2) + "…";
    text(ctx, s, x + (w as number) / 2, y + HEAD_H / 2, TABLE_FONT, true, "center");
    x += w as number;
  });
  return y + HEAD_H;
}

interface PreparedRow { date: string; lines: string[]; marks: string[]; h: number }

function drawRow(ctx: CanvasRenderingContext2D, row: PreparedRow, y: number, cw: ReturnType<typeof columnWidths>) {
  ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
  let x = M;
  ctx.strokeRect(x, y, DATE_W, row.h);
  text(ctx, fmtDate(row.date), x + DATE_W / 2, y + row.h / 2, TABLE_FONT, false, "center");
  x += DATE_W;
  ctx.strokeRect(x, y, cw.portionW, row.h);
  if (row.lines.length) {
    row.lines.forEach((l, i) => text(ctx, l, x + 12, y + PAD_Y + LINE_H / 2 + i * LINE_H, TABLE_FONT));
  } else {
    text(ctx, "—", x + 12, y + row.h / 2, TABLE_FONT, false, "left", GREY);
  }
  x += cw.portionW;
  row.marks.forEach((m, i) => {
    ctx.strokeRect(x, y, cw.subjW[i], row.h);
    if (m) text(ctx, m, x + cw.subjW[i] / 2, y + row.h / 2, 24, true, "center");
    x += cw.subjW[i];
  });
}

const SUMMARY_H = 230;

function drawSummary(ctx: CanvasRenderingContext2D, r: MonthlyAttendance, y: number) {
  const presentDays = r.present + r.halfDay;
  const absentDays = r.absent + r.leave;
  const rows: [string, string][] = [
    ["Total No. of Working Days", String(r.workingDays)],
    ["Number of Days Present", String(presentDays)],
    ["Number of Days Absent", String(absentDays)],
  ];
  const labelW = 520, valW = 140, rowH = 50;
  rows.forEach(([label, val], i) => {
    const yy = y + i * rowH;
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.strokeRect(M, yy, labelW, rowH);
    ctx.strokeRect(M + labelW, yy, valW, rowH);
    text(ctx, label, M + 16, yy + rowH / 2, 22, true);
    text(ctx, val, M + labelW + valW / 2, yy + rowH / 2, 24, true, "center");
  });
  let ny = y + rows.length * rowH + 28;
  const notes: string[] = ["X = Present    A = Absent"];
  if (r.halfDay) notes[0] += "    H = Half-Day";
  if (r.leave) notes[0] += "    L = Leave";
  if (r.halfDay) notes.push(`Days present include ${r.halfDay} half-day${r.halfDay > 1 ? "s" : ""}.`);
  if (r.leave) notes.push(`Days absent include ${r.leave} leave day${r.leave > 1 ? "s" : ""}.`);
  notes.forEach(n => { text(ctx, n, M, ny, 18, false, "left", GREY); ny += 28; });
}

/** Draw every page of one student's report. */
export async function drawAttendancePages(r: MonthlyAttendance): Promise<HTMLCanvasElement[]> {
  const logo = await prepare();
  const measure = document.createElement("canvas").getContext("2d")!;
  const cw = columnWidths(measure, r.columns);

  const rows: PreparedRow[] = r.rows.map(row => {
    const lines = row.portion ? wrapLines(measure, row.portion, cw.portionW - 24, TABLE_FONT) : [];
    return {
      date: row.date, lines,
      marks: r.columns.map(c => row.marks[c] ?? ""),
      h: Math.max(52, lines.length * LINE_H + PAD_Y * 2),
    };
  });

  // Paginate: header height is the same on every page, so measure it once.
  const headerEnd = drawHeader(measure, r, logo, 1, 2) + HEAD_H;
  const bottom = H - M;
  const pagesRows: PreparedRow[][] = [[]];
  let y = headerEnd;
  rows.forEach(row => {
    if (y + row.h > bottom && pagesRows[pagesRows.length - 1].length) { pagesRows.push([]); y = headerEnd; }
    pagesRows[pagesRows.length - 1].push(row);
    y += row.h;
  });
  const needsSummaryPage = y + 40 + SUMMARY_H > bottom;
  const pageCount = pagesRows.length + (needsSummaryPage ? 1 : 0);

  const canvases: HTMLCanvasElement[] = [];
  const newPage = (n: number) => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, W, H);
    canvases.push(c);
    return { ctx, top: drawHeader(ctx, r, logo, n, pageCount) };
  };

  let ctx!: CanvasRenderingContext2D;
  pagesRows.forEach((pr, i) => {
    const p = newPage(i + 1);
    ctx = p.ctx;
    y = drawTableHead(ctx, r.columns, p.top, cw);
    if (i === 0 && rows.length === 0) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
      ctx.strokeRect(M, y, cw.tableW, 80);
      const empty = r.subject ? `No ${r.subject} classes were recorded for this month.` : "No attendance was recorded for this month.";
      text(ctx, empty, W / 2, y + 40, 22, false, "center", GREY);
      y += 80;
    }
    pr.forEach(row => { drawRow(ctx, row, y, cw); y += row.h; });
  });
  if (needsSummaryPage) { const p = newPage(pageCount); ctx = p.ctx; y = p.top; }
  drawSummary(ctx, r, y + 40);
  return canvases;
}

/** The finished PDF for one student. */
export async function attendanceReportPdf(r: MonthlyAttendance): Promise<Blob> {
  const canvases = await drawAttendancePages(r);
  const pages = await Promise.all(canvases.map(async c => ({ jpeg: await canvasToJpeg(c, 0.9), w: c.width, h: c.height })));
  return jpegsToPdf(pages);
}
