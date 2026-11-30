/**
 * Individual monthly academic report: the data for one student and month, and
 * an A4 page drawn on a <canvas> (exported as JPEG, or as PDF via reportFiles).
 * Drawing directly keeps every report identical and fast to make in bulk.
 */

import centerConfig from "@/config/centerConfig";
import { classNumberOf } from "@/config/academics";

export interface ReportStudent {
  id: string;
  name: string;
  rollNo?: string;
  applicationNo?: string;
  appNo?: string;
  class: string;
  board?: string;
  mode?: string;
  parentName?: string;
}

export interface ReportMark {
  studentId: string;
  subject: string;
  marksObtained: number;
  maxMarks: number;
  date: string;
  status?: string;
  testName?: string;
}

export interface ReportAttendance { studentId: string; date: string; status: string }

export interface SubjectResult {
  name: string;
  tests: { testName: string; date: string; marks: number; max: number; absent: boolean }[];
  obtained: number;
  max: number;
  pct: number | null;
  grade: string;
  /** Change against the previous period (or first → last test in this one); null when it can't be judged */
  trend: Trend | null;
}

export type TrendDirection = "up" | "down" | "steady";
export interface Trend {
  direction: TrendDirection;
  /** Percentage-point change, e.g. +8 or -6 */
  delta: number;
  /** What it was compared with */
  basis: "previous period" | "first test";
}

/** A change of this many percentage points or more counts as improved / declined. */
export const TREND_THRESHOLD = 5;

export interface StudentReport {
  student: ReportStudent;
  month: string;   // a month ("October") or a range ("Aug – Oct")
  year: string;
  exam: string; // "All Exams" or a test name
  /** Report heading, e.g. "MONTHLY ACADEMIC REPORT" / "QUARTERLY PROGRESS REPORT" */
  title?: string;
  /** Subjects that went up / down (names), for the parent-teacher meeting */
  improved: string[];
  declined: string[];
  subjects: SubjectResult[];
  obtained: number;
  max: number;
  overallPct: number | null;
  grade: string;
  result: "Pass" | "Fail" | "Pending";
  attendance: { present: number; absent: number; late: number; workingDays: number; pct: number | null };
}

/** Same scale as the Monthly Report table. */
export function gradeFor(pct: number | null): string {
  if (pct === null) return "—";
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B";
  if (pct >= 60) return "C";
  if (pct >= 50) return "D";
  return "F";
}

const pctOf = (o: number, m: number) => (m > 0 ? Math.round((o / m) * 100) : null);

/** A student's overall % in one subject across some marks (absences left out). */
function subjectPct(marks: ReportMark[], studentId: string, subject: string): number | null {
  let got = 0, max = 0;
  marks.forEach(m => {
    if (m.studentId !== studentId || m.subject !== subject || m.status === "Absent") return;
    got += Number(m.marksObtained) || 0; max += Number(m.maxMarks) || 0;
  });
  return pctOf(got, max);
}

/**
 * Improved / declined / steady: this period against the previous one; with no
 * earlier marks, the first test of the period against the last.
 */
export function trendFor(
  pct: number | null,
  tests: SubjectResult["tests"],
  previousPct: number | null,
): Trend | null {
  let delta: number, basis: Trend["basis"];
  if (pct !== null && previousPct !== null) {
    delta = pct - previousPct; basis = "previous period";
  } else {
    const scored = tests.filter(t => !t.absent && t.max > 0);
    if (scored.length < 2) return null;
    const first = scored[0], last = scored[scored.length - 1];
    delta = Math.round((last.marks / last.max) * 100) - Math.round((first.marks / first.max) * 100);
    basis = "first test";
  }
  const direction: TrendDirection = delta >= TREND_THRESHOLD ? "up" : delta <= -TREND_THRESHOLD ? "down" : "steady";
  return { direction, delta, basis };
}

/**
 * Build one student's report. `marks` and `attendance` should already be the
 * month's records (and, for marks, the chosen exam); they are filtered to this
 * student here. `workingDays` is the number of days attendance was taken.
 */
export function buildStudentReport(
  student: ReportStudent,
  marks: ReportMark[],
  attendance: ReportAttendance[],
  workingDays: number,
  meta: { month: string; year: string; exam: string; title?: string },
  /** Marks from the period before (same length) — used only to judge each subject's trend. */
  previousMarks: ReportMark[] = [],
): StudentReport {
  const bySubject = new Map<string, SubjectResult>();
  marks.filter(m => m.studentId === student.id).forEach(m => {
    const s = bySubject.get(m.subject) ?? { name: m.subject, tests: [], obtained: 0, max: 0, pct: null, grade: "—", trend: null };
    const absent = m.status === "Absent";
    const max = Number(m.maxMarks) || 0;
    const got = Number(m.marksObtained) || 0;
    s.tests.push({ testName: m.testName || "Test", date: m.date, marks: got, max, absent });
    if (!absent) { s.obtained += got; s.max += max; }
    bySubject.set(m.subject, s);
  });
  const subjects = [...bySubject.values()]
    .map(s => {
      const pct = pctOf(s.obtained, s.max);
      const tests = s.tests.sort((a, b) => a.date.localeCompare(b.date));
      return { ...s, tests, pct, grade: gradeFor(pct), trend: trendFor(pct, tests, subjectPct(previousMarks, student.id, s.name)) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const obtained = subjects.reduce((t, s) => t + s.obtained, 0);
  const max = subjects.reduce((t, s) => t + s.max, 0);
  const overallPct = pctOf(obtained, max);

  const att = attendance.filter(a => a.studentId === student.id);
  const present = att.filter(a => a.status === "Present" || a.status === "Half-Day").length;
  const late = att.filter(a => a.status === "Late").length;
  const absent = att.filter(a => a.status === "Absent").length;

  return {
    student, ...meta, subjects, obtained, max, overallPct,
    improved: subjects.filter(s => s.trend?.direction === "up").map(s => s.name),
    declined: subjects.filter(s => s.trend?.direction === "down").map(s => s.name),
    grade: gradeFor(overallPct),
    result: overallPct === null ? "Pending" : overallPct >= 50 ? "Pass" : "Fail",
    attendance: { present: present + late, absent, late, workingDays, pct: pctOf(present + late, workingDays) },
  };
}

// ─── Report period ─────────────────────────────────────────────────────────────

const PERIOD_MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * The report period: the chosen month, or (quarterly) that month and the two
 * before it — e.g. October 2026 → Aug – Oct 2026. Also returns the equal-length
 * period just before, whose marks show whether each subject went up or down.
 */
export function periodRange(m: number, y: number, months: 1 | 3) {
  const startD = new Date(y, m - (months - 1), 1);
  const endD = new Date(y, m + 1, 0);
  const prevStart = new Date(y, m - (2 * months - 1), 1);
  const prevEnd = new Date(startD.getFullYear(), startD.getMonth(), 0);
  const short = (d: Date) => PERIOD_MONTHS[d.getMonth()].slice(0, 3);
  const label = months === 1 ? PERIOD_MONTHS[m]
    : startD.getFullYear() === endD.getFullYear() ? `${short(startD)} – ${short(endD)}`
    : `${short(startD)} ${startD.getFullYear()} – ${short(endD)}`;
  return { start: ymd(startD), end: ymd(endD), prevStart: ymd(prevStart), prevEnd: ymd(prevEnd), label };
}

export type ReportPeriod = "daily" | "monthly" | "quarterly" | "yearly";

/**
 * The dates a report covers, the period before it (for ▲ / ▼ trends), and how to
 * show it: `label` + `year` read as "November 2026", "Sep – Nov 2026",
 * "Year 2026" or "26 Nov 2026".
 *   daily     → one date (`day`, YYYY-MM-DD); compared with the day before
 *   monthly   → the month; quarterly → 3 months ending with it
 *   yearly    → the whole year ("Year 2026"); compared with the year before
 */
export function reportPeriodRange(period: ReportPeriod, monthIndex: number, year: number, day?: string) {
  if (period === "daily" && day) {
    const [y, m, d] = day.split("-").map(Number);
    const prev = new Date(y, m - 1, d - 1);
    const label = new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    return { start: day, end: day, prevStart: ymd(prev), prevEnd: ymd(prev), label, year: String(y) };
  }
  if (period === "yearly") {
    return {
      start: `${year}-01-01`, end: `${year}-12-31`,
      prevStart: `${year - 1}-01-01`, prevEnd: `${year - 1}-12-31`,
      label: "Year", year: String(year),
    };
  }
  return { ...periodRange(monthIndex, year, period === "quarterly" ? 3 : 1), year: String(year) };
}

// ─── Drawing ──────────────────────────────────────────────────────────────────

export const REPORT_W = 1240; // A4 at 150 dpi
export const REPORT_H = 1754;

const NAVY = "#1E2A4A", TEAL = "#0D7C8F", MUTED = "#64748B", LINE = "#E2E8F0", SOFT = "#F5F7FA";
// The app's own web font (DM Sans), so reports never depend on fonts installed
// on the computer. prepareReportFonts() picks up the page's font and waits for it.
let FONT = `"DM Sans", Helvetica, Arial, sans-serif`;

// The centre logo, loaded once by prepareReportFonts() so drawing stays synchronous.
const LOGO_SRC = "/Logo-bcc.webp";
let LOGO: HTMLImageElement | null = null;
let logoLoad: Promise<void> | null = null;
function loadLogo(): Promise<void> {
  logoLoad ??= new Promise(resolve => {
    const img = new Image();
    img.onload = () => { LOGO = img; resolve(); };
    img.onerror = () => resolve();          // the report still works without it
    img.src = LOGO_SRC;
  });
  return logoLoad;
}

/** Call (and await) before drawing: resolves the page font, makes sure it is loaded, and loads the logo. */
export async function prepareReportFonts(): Promise<void> {
  if (typeof document === "undefined") return;
  await loadLogo();
  const body = getComputedStyle(document.body).fontFamily;
  if (body) FONT = `${body}, "DM Sans", Helvetica, Arial, sans-serif`;
  try {
    await Promise.all(["normal 20px", "bold 20px"].map(w => document.fonts.load(`${w} ${FONT}`)));
    await document.fonts.ready;
  } catch { /* fall back to whatever is available */ }
}
const colorFor = (pct: number | null) =>
  pct === null ? "#94A3B8" : pct >= 75 ? "#059669" : pct >= 50 ? TEAL : pct >= 40 ? "#D97706" : "#DC2626";

function remarkFor(r: StudentReport): string {
  const trend = trendRemark(r);
  const base = baseRemark(r);
  return trend ? `${trend} ${base}` : base;
}

/** "Improved in Maths (+8%), Physics (+6%). Needs attention: Chemistry (−7%)." */
function trendRemark(r: StudentReport): string {
  const fmt = (n: string) => { const t = r.subjects.find(s => s.name === n)?.trend; return t ? `${n} (${t.delta > 0 ? "+" : ""}${t.delta}%)` : n; };
  const parts: string[] = [];
  if (r.improved.length) parts.push(`Improved in ${r.improved.map(fmt).join(", ")}.`);
  if (r.declined.length) parts.push(`Needs attention: ${r.declined.map(fmt).join(", ")}.`);
  return parts.join(" ");
}

function baseRemark(r: StudentReport): string {
  if (r.overallPct === null) return "No marks were recorded for this period.";
  const best = [...r.subjects].filter(s => s.pct !== null).sort((a, b) => b.pct! - a.pct!)[0];
  const weak = [...r.subjects].filter(s => s.pct !== null && s.pct < 50).map(s => s.name);
  const base = r.overallPct >= 85 ? "Excellent performance this month. Keep it up!"
    : r.overallPct >= 70 ? "Very good progress this month."
    : r.overallPct >= 50 ? "Satisfactory performance; there is room to improve."
    : "Needs more attention and regular practice.";
  const parts = [base];
  if (best) parts.push(`Strongest subject: ${best.name} (${best.pct}%).`);
  if (weak.length) parts.push(`Focus needed in ${weak.join(", ")}.`);
  if (r.attendance.pct !== null && r.attendance.pct < 75) parts.push("Attendance should improve.");
  return parts.join(" ");
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, opts: { color?: string; weight?: string; align?: CanvasTextAlign; maxWidth?: number } = {}) {
  ctx.font = `${opts.weight ?? "normal"} ${size}px ${FONT}`;
  ctx.fillStyle = opts.color ?? NAVY;
  ctx.textAlign = opts.align ?? "left";
  ctx.textBaseline = "alphabetic";
  let out = s;
  if (opts.maxWidth) while (out.length > 1 && ctx.measureText(out).width > opts.maxWidth) out = out.slice(0, -2) + "…";
  ctx.fillText(out, x, y);
}

function wrap(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, maxWidth: number, lineH: number, size: number, color = NAVY) {
  ctx.font = `normal ${size}px ${FONT}`;
  const words = s.split(" ");
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      text(ctx, line, x, y, size, { color });
      line = w; y += lineH;
    } else line = test;
  }
  if (line) text(ctx, line, x, y, size, { color });
  return y;
}

/** Draw the report on a new A4 canvas. */
/** `address`: the centre address to print (Settings → address); defaults to the built-in one. */
export function drawStudentReport(
  r: StudentReport, opts: { address?: string; name?: string; phone?: string; email?: string } = {},
): HTMLCanvasElement {
  const address = opts.address?.trim() || centerConfig.address;
  const centreName = opts.name?.trim() || centerConfig.centerName;
  const footer = [centreName, opts.phone?.trim() || centerConfig.phone, opts.email?.trim() || centerConfig.email].filter(Boolean).join(" · ");
  const c = document.createElement("canvas");
  c.width = REPORT_W; c.height = REPORT_H;
  const ctx = c.getContext("2d")!;
  const M = 70, W = REPORT_W - M * 2;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, REPORT_W, REPORT_H);

  // Header band
  const g = ctx.createLinearGradient(0, 0, REPORT_W, 0);
  g.addColorStop(0, NAVY); g.addColorStop(1, TEAL);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, REPORT_W, 210);
  if (LOGO) {
    // Logo (it carries the centre's name) on a white panel — it's dark on transparent.
    const lh = 84, lw = Math.min(360, (LOGO.width / LOGO.height) * lh), pad = 14;
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, M, 28, lw + pad * 2, lh + pad * 2, 12); ctx.fill();
    ctx.drawImage(LOGO, M + pad, 28 + pad, lw, lh);
    text(ctx, address, M, 178, 20, { color: "rgba(255,255,255,0.85)", maxWidth: W * 0.62 });
  } else {
    text(ctx, centreName.toUpperCase(), M, 78, 40, { color: "#FFFFFF", weight: "bold" });
    text(ctx, address, M, 116, 20, { color: "rgba(255,255,255,0.8)", maxWidth: W * 0.62 });
  }
  text(ctx, r.title ?? "MONTHLY ACADEMIC REPORT", REPORT_W - M, 78, 26, { color: "#FFFFFF", weight: "bold", align: "right" });
  text(ctx, `${r.month} ${r.year}`, REPORT_W - M, 116, 24, { color: "rgba(255,255,255,0.9)", align: "right" });
  text(ctx, r.exam, REPORT_W - M, 150, 20, { color: "rgba(255,255,255,0.75)", align: "right", maxWidth: 420 });

  // Student card
  let y = 250;
  ctx.fillStyle = SOFT; roundRect(ctx, M, y, W, 150, 16); ctx.fill();
  text(ctx, r.student.name, M + 30, y + 56, 34, { weight: "bold", maxWidth: W - 60 });
  const cls = classNumberOf(r.student.class);
  const info: [string, string][] = [
    ["Class", cls ? `Class ${cls}` : r.student.class || "—"],
    ["Board", r.student.board || "—"],
    ["Roll / App No", r.student.rollNo || r.student.appNo || r.student.applicationNo || "—"],
    ["Mode", r.student.mode || "—"],
  ];
  info.forEach(([k, v], i) => {
    const x = M + 30 + i * (W - 60) / 4;
    text(ctx, k.toUpperCase(), x, y + 100, 15, { color: MUTED, weight: "bold" });
    text(ctx, v, x, y + 128, 22, { weight: "bold", maxWidth: (W - 60) / 4 - 16 });
  });

  // KPI tiles
  y = 430;
  const tiles: [string, string, string][] = [
    ["Overall", r.overallPct === null ? "—" : `${r.overallPct}%`, colorFor(r.overallPct)],
    ["Attendance", r.attendance.pct === null ? "—" : `${r.attendance.pct}%`, r.attendance.pct === null ? "#94A3B8" : r.attendance.pct >= 75 ? "#059669" : "#DC2626"],
    ["Result", r.result, r.result === "Pass" ? "#059669" : r.result === "Fail" ? "#DC2626" : "#94A3B8"],
  ];
  // Overall · Attendance · Result (no grade shown anywhere for students)
  const tw = (W - (tiles.length - 1) * 20) / tiles.length;
  tiles.forEach(([label, value, color], i) => {
    const x = M + i * (tw + 20);
    ctx.fillStyle = "#FFFFFF"; ctx.strokeStyle = LINE; ctx.lineWidth = 2;
    roundRect(ctx, x, y, tw, 120, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.fillRect(x, y + 14, 6, 92);
    text(ctx, label.toUpperCase(), x + 26, y + 42, 16, { color: MUTED, weight: "bold" });
    text(ctx, value, x + 26, y + 96, 44, { color, weight: "bold" });
  });

  // Subject-wise marks table
  y = 600;
  text(ctx, "Subject-wise Marks", M, y, 26, { weight: "bold" });
  y += 20;
  // Subject · Tests · Marks · Max · % (no Grade / Trend columns), spread across the width.
  const cols = [
    { label: "Subject", x: M + 20, w: 300, align: "left" as const },
    { label: "Tests", x: M + 450, align: "center" as const },
    { label: "Marks", x: M + 630, align: "center" as const },
    { label: "Max", x: M + 810, align: "center" as const },
    { label: "%", x: M + 990, align: "center" as const },
  ];
  ctx.fillStyle = NAVY; roundRect(ctx, M, y, W, 50, 10); ctx.fill();
  cols.forEach(cl => text(ctx, cl.label, cl.x, y + 33, 18, { color: "#FFFFFF", weight: "bold", align: cl.align }));
  y += 50;
  const rowH = 46;
  const shown = r.subjects.slice(0, 10);
  if (!shown.length) {
    ctx.strokeStyle = LINE; ctx.strokeRect(M, y, W, rowH * 2);
    text(ctx, "No marks recorded for this period.", REPORT_W / 2, y + rowH + 8, 20, { color: MUTED, align: "center" });
    y += rowH * 2;
  }
  shown.forEach((s, i) => {
    if (i % 2) { ctx.fillStyle = SOFT; ctx.fillRect(M, y, W, rowH); }
    const absentAll = s.max === 0;
    text(ctx, s.name, cols[0].x, y + 30, 20, { weight: "bold", maxWidth: 290 });
    text(ctx, String(s.tests.length), cols[1].x, y + 30, 20, { align: "center" });
    text(ctx, absentAll ? "AB" : String(s.obtained), cols[2].x, y + 30, 20, { align: "center", weight: "bold" });
    text(ctx, absentAll ? "—" : String(s.max), cols[3].x, y + 30, 20, { align: "center", color: MUTED });
    text(ctx, s.pct === null ? "—" : `${s.pct}%`, cols[4].x, y + 30, 20, { align: "center", weight: "bold", color: colorFor(s.pct) });
    y += rowH;
  });
  if (shown.length) {
    ctx.fillStyle = "#E6F2F4"; ctx.fillRect(M, y, W, rowH);
    text(ctx, "TOTAL", cols[0].x, y + 30, 20, { weight: "bold" });
    text(ctx, String(r.subjects.reduce((t, s) => t + s.tests.length, 0)), cols[1].x, y + 30, 20, { align: "center", weight: "bold" });
    text(ctx, String(r.obtained), cols[2].x, y + 30, 20, { align: "center", weight: "bold" });
    text(ctx, String(r.max), cols[3].x, y + 30, 20, { align: "center", weight: "bold" });
    text(ctx, r.overallPct === null ? "—" : `${r.overallPct}%`, cols[4].x, y + 30, 20, { align: "center", weight: "bold", color: colorFor(r.overallPct) });
    y += rowH;
  }
  ctx.strokeStyle = LINE; ctx.lineWidth = 2; roundRect(ctx, M, 620, W, y - 620, 10); ctx.stroke();

  // Performance chart + attendance, side by side
  y += 50;
  const chartW = W * 0.6, attX = M + chartW + 40, attW = W - chartW - 40, boxH = 330;
  text(ctx, "Subject Performance", M, y, 24, { weight: "bold" });
  text(ctx, "Attendance", attX, y, 24, { weight: "bold" });
  y += 20;
  ctx.strokeStyle = LINE; ctx.lineWidth = 2;
  roundRect(ctx, M, y, chartW, boxH, 14); ctx.stroke();
  roundRect(ctx, attX, y, attW, boxH, 14); ctx.stroke();

  const bars = r.subjects.filter(s => s.pct !== null).slice(0, 8);
  const barArea = { x: M + 170, y: y + 30, w: chartW - 260 };
  if (!bars.length) text(ctx, "No marks to chart.", M + chartW / 2, y + boxH / 2, 20, { color: MUTED, align: "center" });
  const bh = Math.min(28, (boxH - 60) / Math.max(1, bars.length) - 10);
  bars.forEach((s, i) => {
    const by = barArea.y + i * (bh + 10);
    text(ctx, s.name, barArea.x - 16, by + bh * 0.72, 18, { align: "right", maxWidth: 150 });
    ctx.fillStyle = "#EEF2F6"; roundRect(ctx, barArea.x, by, barArea.w, bh, bh / 2); ctx.fill();
    ctx.fillStyle = colorFor(s.pct); roundRect(ctx, barArea.x, by, Math.max(bh, barArea.w * s.pct! / 100), bh, bh / 2); ctx.fill();
    text(ctx, `${s.pct}%`, barArea.x + barArea.w + 12, by + bh * 0.72, 18, { weight: "bold", color: colorFor(s.pct) });
  });

  const a = r.attendance;
  const cx = attX + attW / 2, cy = y + 130, rad = 80;
  ctx.lineWidth = 22; ctx.lineCap = "round";
  ctx.strokeStyle = "#EEF2F6"; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
  if (a.pct) {
    ctx.strokeStyle = a.pct >= 75 ? "#059669" : "#DC2626";
    ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * a.pct) / 100); ctx.stroke();
  }
  ctx.lineCap = "butt";
  text(ctx, a.pct === null ? "—" : `${a.pct}%`, cx, cy + 14, 38, { weight: "bold", align: "center" });
  const stats: [string, number][] = [["Present", a.present], ["Absent", a.absent], ["Working days", a.workingDays]];
  stats.forEach(([k, v], i) => {
    const sy = y + 250 + i * 26;
    text(ctx, k, attX + 30, sy, 18, { color: MUTED });
    text(ctx, String(v), attX + attW - 30, sy, 18, { weight: "bold", align: "right" });
  });
  y += boxH + 50;

  // Remarks
  text(ctx, "Remarks", M, y, 24, { weight: "bold" });
  y += 20;
  ctx.fillStyle = SOFT; roundRect(ctx, M, y, W, 110, 14); ctx.fill();
  wrap(ctx, remarkFor(r), M + 26, y + 42, W - 52, 30, 20);

  // Signatures + footer
  const sy = REPORT_H - 150;
  ctx.strokeStyle = "#94A3B8"; ctx.lineWidth = 2;
  [[M, "Class Teacher"], [REPORT_W / 2 - 150, "Parent / Guardian"], [REPORT_W - M - 300, "Principal"]].forEach(([x, label]) => {
    ctx.beginPath(); ctx.moveTo(x as number, sy); ctx.lineTo((x as number) + 300, sy); ctx.stroke();
    text(ctx, label as string, (x as number) + 150, sy + 30, 18, { color: MUTED, align: "center" });
  });
  ctx.fillStyle = NAVY; ctx.fillRect(0, REPORT_H - 56, REPORT_W, 56);
  text(ctx, footer, M, REPORT_H - 20, 17, { color: "rgba(255,255,255,0.85)" });
  text(ctx, `Generated ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`, REPORT_W - M, REPORT_H - 20, 17, { color: "rgba(255,255,255,0.85)", align: "right" });

  return c;
}
