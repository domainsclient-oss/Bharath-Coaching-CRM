/**
 * Fee receipt as a downloadable PDF, with no third-party libraries: the receipt
 * is drawn on an A4 <canvas> (the same layout as the on-screen receipt) and
 * saved as a one-page PDF by lib/reportFiles.
 */

import { canvasToJpeg, downloadBlob, fileSafe, jpegToPdf, jpegsToPdf, makeZip } from "@/lib/reportFiles";

export interface ReceiptData {
  appName: string;
  billNo?: string;
  receiptDate: string;        // already formatted
  studentName: string;
  classBoard: string;         // e.g. "Class 10 — CBSE"
  subjects?: string[];
  /** What the fee is for, e.g. "Exam Fee — Board exam March 2027" */
  feeFor?: string;
  payments: { label: string; date: string; mode: string; amount: number }[];
  paymentMethod?: string;
  totalFee: number;
  collected: number;
  balance: number;
  notes?: string;
  nextPaymentDate?: string;
  qrAccountLabel?: string;
  /**
   * Show the UPI QR so the parent can pay the balance (chosen when sending fee-due
   * receipts). Left out: shown only when the payment method is UPI.
   */
  showUpiQr?: boolean;
}

/** Whether the receipt shows the UPI QR box (same rule for the screen and the PDF). */
export function receiptShowsUpiQr(r: Pick<ReceiptData, "showUpiQr" | "paymentMethod" | "payments">): boolean {
  return r.showUpiQr ?? /upi/i.test(r.paymentMethod ?? r.payments[0]?.mode ?? "");
}

const W = 1240, H = 1754;   // A4 at 150 dpi
const M = 110;              // side margin
const NAVY = "#1E2A4A", TEAL = "#0D7C8F", MUTED = "#64748B", LINE = "#E2E8F0";
const GREEN = "#15803D", RED = "#DC2626";
const LOGO_SRC = "/Logo-bcc.webp";

let FONT = `"DM Sans", Helvetica, Arial, sans-serif`;

/** The app's own font, loaded, so the PDF never depends on fonts installed on the computer. */
async function prepareFont() {
  const body = getComputedStyle(document.body).fontFamily;
  if (body) FONT = `${body}, "DM Sans", Helvetica, Arial, sans-serif`;
  try {
    await Promise.all(["normal 20px", "bold 20px"].map(w => document.fonts.load(`${w} ${FONT}`)));
    await document.fonts.ready;
  } catch { /* fall back to whatever is available */ }
}

function loadLogo(): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);   // a missing logo never blocks the receipt
    img.src = LOGO_SRC;
  });
}

const amount = (n: number) => (n ?? 0).toLocaleString("en-IN");
const formatReceiptDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

/**
 * The ₹ sign drawn as lines rather than as a font character, so it shows on
 * every computer — many fonts (including the app's) have no ₹ glyph, and the
 * canvas would otherwise draw an empty box. `x` is the left edge, `y` the
 * text baseline; returns the width used.
 */
function drawRupee(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, bold: boolean): number {
  const w = size * 0.5, top = y - size * 0.7;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = size * (bold ? 0.085 : 0.065);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x, top); ctx.lineTo(x + w, top);                              // top bar
  ctx.moveTo(x, top + size * 0.2); ctx.lineTo(x + w, top + size * 0.2);    // second bar
  ctx.moveTo(x, top);                                                     // the bowl…
  ctx.bezierCurveTo(x + w * 0.95, top, x + w * 0.95, top + size * 0.38, x, top + size * 0.38);
  ctx.lineTo(x + w * 0.85, y);                                             // …and the leg
  ctx.stroke();
  ctx.restore();
  return w + size * 0.12;
}

/** "₹15,000" with a drawn ₹, aligned like text(). */
function money(ctx: CanvasRenderingContext2D, n: number, x: number, y: number, size: number,
  o: { color?: string; weight?: string; align?: "left" | "right" } = {}) {
  const color = o.color ?? NAVY, bold = o.weight === "bold";
  ctx.font = `${o.weight ?? "normal"} ${size}px ${FONT}`;
  const digits = amount(n);
  const total = size * 0.62 + ctx.measureText(digits).width;
  const left = o.align === "right" ? x - total : x;
  const sw = drawRupee(ctx, left, y, size, color, bold);
  text(ctx, digits, left + sw, y, size, { color, weight: o.weight });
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

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number,
  o: { color?: string; weight?: string; align?: CanvasTextAlign; maxWidth?: number } = {}) {
  ctx.font = `${o.weight ?? "normal"} ${size}px ${FONT}`;
  ctx.fillStyle = o.color ?? NAVY;
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = "alphabetic";
  let out = s;
  if (o.maxWidth) while (out.length > 1 && ctx.measureText(out).width > o.maxWidth) out = out.slice(0, -2) + "…";
  ctx.fillText(out, x, y);
}

/** Split text into lines that fit maxWidth at the given size. */
function wrapLines(ctx: CanvasRenderingContext2D, s: string, maxWidth: number, size: number): string[] {
  ctx.font = `normal ${size}px ${FONT}`;
  const lines: string[] = [];
  let line = "";
  for (const w of s.split(" ")) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Word-wrapped text; returns the y of the last line. */
function wrap(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, maxWidth: number, lineH: number, size: number, color = NAVY) {
  const lines = wrapLines(ctx, s, maxWidth, size);
  lines.forEach((l, i) => text(ctx, l, x, y + i * lineH, size, { color }));
  return y + (lines.length - 1) * lineH;
}

function rule(ctx: CanvasRenderingContext2D, y: number) {
  ctx.fillStyle = LINE;
  ctx.fillRect(M, y, W - 2 * M, 2);
}

function amountInWords(amount: number): string {
  const n = Math.max(0, Math.floor(amount));
  if (!n) return "Zero";
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const underHundred = (v: number) => v < 20 ? ones[v] : `${tens[Math.floor(v / 10)]}${v % 10 ? ` ${ones[v % 10]}` : ""}`;
  const underThousand = (v: number) => v < 100 ? underHundred(v) : `${ones[Math.floor(v / 100)]} Hundred${v % 100 ? ` ${underHundred(v % 100)}` : ""}`;
  const units: [number, string][] = [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [1, ""]];
  let remainder = n, words = "";
  for (const [divisor, label] of units) {
    if (remainder >= divisor) {
      const count = Math.floor(remainder / divisor);
      words += `${underThousand(count)}${label ? ` ${label}` : ""} `;
      remainder %= divisor;
    }
  }
  return words.trim();
}

function drawDummyQr(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = "#fff";
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = "#111";
  ctx.fillRect(x, y, size * 0.28, size * 0.28);
  ctx.fillRect(x + size * 0.72, y, size * 0.28, size * 0.28);
  ctx.fillRect(x, y + size * 0.72, size * 0.28, size * 0.28);
  ctx.fillStyle = "#fff";
  ctx.fillRect(x + size * 0.06, y + size * 0.06, size * 0.16, size * 0.16);
  ctx.fillRect(x + size * 0.78, y + size * 0.06, size * 0.16, size * 0.16);
  ctx.fillRect(x + size * 0.06, y + size * 0.78, size * 0.16, size * 0.16);
  ctx.fillStyle = "#111";
  ctx.fillRect(x + size * 0.11, y + size * 0.11, size * 0.06, size * 0.06);
  ctx.fillRect(x + size * 0.83, y + size * 0.11, size * 0.06, size * 0.06);
  ctx.fillRect(x + size * 0.11, y + size * 0.83, size * 0.06, size * 0.06);
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 10; col++) {
      if ((row * 3 + col * 5 + row * col) % 4 === 0) {
        ctx.fillRect(x + size * (0.32 + col * 0.038), y + size * (0.32 + row * 0.038), size * 0.025, size * 0.025);
      }
    }
  }
  ctx.strokeStyle = "#CBD5E1";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, size, size);
}

function draw(r: ReceiptData, logo: HTMLImageElement | null): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  let ctx = canvas.getContext("2d")!;
  const noteText = r.notes ? `Note: ${r.notes.replace(/₹\s*/g, "Rs. ")}` : "";
  const noteLines = noteText ? wrapLines(ctx, noteText, W - 2 * M, 19).length : 0;
  const subjectLines = r.subjects?.length
    ? wrapLines(ctx, r.subjects.join("  •  "), (W - 2 * M) / 2 - 48, 18).length
    : 1;
  const paidTowardsLines = wrapLines(ctx, [r.feeFor || "Tuition Fee", "Hand Book", "Book Material"].join("  •  "), (W - 2 * M) / 2 - 48, 18).length;
  canvas.height = H + Math.max(0, noteLines - 3) * 28 + Math.max(0, r.payments.length - 2) * 50 + Math.max(0, Math.max(subjectLines, paidTowardsLines) - 3) * 24;
  ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, canvas.height);
  const outerW = W - 2 * M;
  const isPaidInFull = r.collected > 0 && r.balance <= 0;
  const statusLabel = isPaidInFull ? "PAID IN FULL" : r.collected > 0 ? "PART PAYMENT RECEIVED" : "PAYMENT DUE";
  const statusColor = isPaidInFull ? GREEN : r.collected > 0 ? "#B45309" : RED;
  const drawSectionTitle = (label: string, x: number, y: number) => {
    ctx.fillStyle = TEAL;
    roundRect(ctx, x, y - 15, 7, 22, 3);
    ctx.fill();
    text(ctx, label.toUpperCase(), x + 20, y + 2, 17, { color: MUTED, weight: "bold" });
  };

  let y = 48;
  const headerH = 380;
  ctx.fillStyle = "#F8FAFC";
  roundRect(ctx, M, y, outerW, headerH, 22);
  ctx.fill();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const logoSize = 174, logoX = (W - logoSize) / 2, logoY = y + 8;
  if (logo) {
    const scale = Math.min(logoSize / logo.naturalWidth, logoSize / logo.naturalHeight);
    const lw = logo.naturalWidth * scale, lh = logo.naturalHeight * scale;
    ctx.drawImage(logo, logoX + (logoSize - lw) / 2, logoY + (logoSize - lh) / 2, lw, lh);
  }
  text(ctx, r.appName, W / 2, y + 205, 29, { color: NAVY, weight: "bold", align: "center", maxWidth: outerW - 100 });
  text(ctx, "OFFICIAL FEE RECEIPT", W / 2, y + 230, 13, { color: MUTED, weight: "bold", align: "center" });

  const statusW = Math.max(180, ctx.measureText(statusLabel).width + 44);
  const statusX = (W - statusW) / 2;
  text(ctx, "PAYMENT STATUS", W / 2, y + 252, 11, { color: MUTED, weight: "bold", align: "center" });
  ctx.fillStyle = isPaidInFull ? "#DCFCE7" : r.collected > 0 ? "#FEF3C7" : "#FFE4E6";
  roundRect(ctx, statusX, y + 261, statusW, 38, 19);
  ctx.fill();
  ctx.fillStyle = statusColor;
  ctx.beginPath();
  ctx.arc(statusX + 22, y + 280, 5, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, statusLabel, statusX + 38, y + 285, 13, { color: statusColor, weight: "bold", maxWidth: statusW - 48 });

  const metaY = y + 307;
  const metaGap = 14, metaW = (outerW - 60 - metaGap) / 2, metaH = 54;
  [
    ["RECEIPT NUMBER", r.billNo || "—"],
    ["RECEIPT DATE", r.receiptDate],
  ].forEach(([label, value], i) => {
    const x = M + 30 + i * (metaW + metaGap);
    ctx.fillStyle = "#fff";
    roundRect(ctx, x, metaY, metaW, metaH, 10);
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.stroke();
    text(ctx, label, x + 14, metaY + 21, 10, { color: MUTED, weight: "bold" });
    text(ctx, value, x + 14, metaY + 42, 16, { color: NAVY, weight: "bold", maxWidth: metaW - 28 });
  });
  y += headerH + 30;

  drawSectionTitle("Student information", M, y);
  const studentY = y + 22, studentH = 112, studentGap = 12, studentW = (outerW - studentGap * 2) / 3;
  const fields = r.classBoard.match(/Class\s+([^—]+)\s*—\s*(.+)/);
  const boxes = [
    ["STUDENT NAME", r.studentName],
    ["STANDARD", fields?.[1]?.trim() || "—"],
    ["BOARD", fields?.[2]?.trim() || "—"],
  ] as const;
  boxes.forEach(([label, value], i) => {
    const x = M + i * (studentW + studentGap);
    ctx.fillStyle = i === 0 ? "#F0FDFA" : "#F8FAFC";
    roundRect(ctx, x, studentY, studentW, studentH, 13);
    ctx.fill();
    ctx.strokeStyle = i === 0 ? "#CCFBF1" : LINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, label, x + 16, studentY + 35, 12, { color: MUTED, weight: "bold" });
    text(ctx, value, x + 16, studentY + 76, 20, { weight: "bold", maxWidth: studentW - 32 });
  });
  y = studentY + studentH + 27;

  const halfGap = 16, halfW = (outerW - halfGap) / 2, cardX2 = M + halfW + halfGap;
  const subjectText = r.subjects?.length ? r.subjects.join("  •  ") : "—";
  const paidTowardsText = [r.feeFor || "Tuition Fee", "Hand Book", "Book Material"].join("  •  ");
  const subjectRows = wrapLines(ctx, subjectText, halfW - 42, 18);
  const paidRows = wrapLines(ctx, paidTowardsText, halfW - 42, 18);
  const detailCardH = Math.max(112, 68 + Math.max(subjectRows.length, paidRows.length) * 25);
  const detailCards = [
    { x: M, label: "SUBJECTS", lines: subjectRows },
    { x: cardX2, label: "PAID TOWARDS", lines: paidRows },
  ];
  detailCards.forEach(({ x: cardX, label, lines }) => {
    ctx.fillStyle = "#fff";
    roundRect(ctx, cardX, y, halfW, detailCardH, 13);
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawSectionTitle(label, cardX + 16, y + 25);
    lines.forEach((line, index) => text(ctx, line, cardX + 20, y + 60 + index * 25, 16, { color: "#334155", maxWidth: halfW - 40 }));
  });
  y += detailCardH + 25;

  drawSectionTitle("Payment details", M, y);
  const tableY = y + 20, tableHeadH = 36, rowH = 42;
  ctx.fillStyle = "#F1F5F9";
  roundRect(ctx, M, tableY, outerW, tableHeadH, 8);
  ctx.fill();
  const cols = [M + 18, M + 430, M + 680, W - M - 18];
  text(ctx, "PAYMENT", cols[0], tableY + 24, 12, { color: MUTED, weight: "bold" });
  text(ctx, "DATE", cols[1], tableY + 24, 12, { color: MUTED, weight: "bold" });
  text(ctx, "MODE", cols[2], tableY + 24, 12, { color: MUTED, weight: "bold" });
  text(ctx, "AMOUNT", cols[3], tableY + 24, 12, { color: MUTED, weight: "bold", align: "right" });
  const paymentRows = r.payments.length ? r.payments : [{ label: "No payment recorded", date: "—", mode: "—", amount: 0 }];
  paymentRows.forEach((payment, index) => {
    const rowY = tableY + tableHeadH + index * rowH;
    if (index % 2 === 0) {
      ctx.fillStyle = "#FBFCFE";
      ctx.fillRect(M, rowY, outerW, rowH);
    }
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(M, rowY + rowH);
    ctx.lineTo(W - M, rowY + rowH);
    ctx.stroke();
    text(ctx, payment.label || "Payment", cols[0], rowY + 27, 16, { weight: "bold", maxWidth: 390 });
    const paymentDate = payment.date && payment.date !== "—" ? formatReceiptDate(payment.date) : "—";
    text(ctx, paymentDate, cols[1], rowY + 27, 15, { color: MUTED, maxWidth: 225 });
    text(ctx, payment.mode || "—", cols[2], rowY + 27, 15, { color: MUTED, maxWidth: 220 });
    money(ctx, payment.amount, cols[3], rowY + 27, 16, { weight: "bold", align: "right" });
  });
  y = tableY + tableHeadH + paymentRows.length * rowH + 24;

  const words = `${amountInWords(r.collected)}${r.collected > 0 ? " Rupees only" : ""}`;
  ctx.fillStyle = "#F8FAFC";
  roundRect(ctx, M, y, outerW, 65, 12);
  ctx.fill();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(ctx, "(IN WORDS RUPEES)", M + 18, y + 39, 13, { color: MUTED, weight: "bold" });
  text(ctx, words, M + 220, y + 39, 18, { weight: "bold", maxWidth: outerW - 245 });
  y += 88;

  const totalGap = 12, totalW = (outerW - totalGap * 3) / 4, totalH = 105;
  const totals: { label: string; value: string; color: string; fill: string; border: string }[] = [
    { label: "TOTAL FEE", value: `Rs. ${amount(r.totalFee)}`, color: NAVY, fill: "#fff", border: LINE },
    { label: "PAID AMOUNT", value: `Rs. ${amount(r.collected)}`, color: GREEN, fill: "#F0FDF4", border: "#BBF7D0" },
    { label: "BALANCE AMOUNT", value: `Rs. ${amount(r.balance)}`, color: r.balance > 0 ? "#B45309" : MUTED, fill: r.balance > 0 ? "#FFFBEB" : "#F8FAFC", border: r.balance > 0 ? "#FDE68A" : LINE },
    { label: "NEXT PAYMENT", value: r.balance > 0 && r.nextPaymentDate ? formatReceiptDate(r.nextPaymentDate) : r.balance > 0 ? "—" : "Paid", color: NAVY, fill: "#F8FAFC", border: LINE },
  ];
  totals.forEach((item, index) => {
    const x = M + index * (totalW + totalGap);
    ctx.fillStyle = item.fill;
    roundRect(ctx, x, y, totalW, totalH, 12);
    ctx.fill();
    ctx.strokeStyle = item.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, item.label, x + 14, y + 29, 11, { color: MUTED, weight: "bold" });
    text(ctx, item.value, x + 14, y + 72, 18, { color: item.color, weight: "bold", maxWidth: totalW - 28 });
  });
  y += totalH + 22;

  if (receiptShowsUpiQr(r)) {
    ctx.fillStyle = "#F0FDFA";
    roundRect(ctx, M, y, outerW, 130, 12);
    ctx.fill();
    ctx.strokeStyle = "#CCFBF1";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawDummyQr(ctx, M + 20, y + 17, 92);
    text(ctx, r.showUpiQr && r.balance > 0 ? `PAY BALANCE BY UPI — RS. ${r.balance.toLocaleString("en-IN")}` : "UPI PAYMENT OPTION", M + 132, y + 37, 13, { color: TEAL, weight: "bold" });
    text(ctx, r.qrAccountLabel ?? "Bank Account 1", M + 132, y + 65, 19, { weight: "bold" });
    text(ctx, "DEMO QR — NOT FOR PAYMENT", M + 132, y + 91, 13, { color: RED, weight: "bold" });
    text(ctx, "This placeholder cannot be used to make a payment.", M + 132, y + 113, 13, { color: MUTED });
    y += 150;
  }

  if (noteText) {
    const lines = wrapLines(ctx, noteText, outerW - 36, 17);
    const noteH = Math.max(65, 38 + lines.length * 24);
    ctx.fillStyle = "#FFFBEB";
    roundRect(ctx, M, y, outerW, noteH, 11);
    ctx.fill();
    ctx.strokeStyle = "#FDE68A";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, "NOTE", M + 16, y + 24, 11, { color: "#B45309", weight: "bold" });
    lines.forEach((line, index) => text(ctx, line, M + 16, y + 46 + index * 22, 15, { color: "#334155", maxWidth: outerW - 32 }));
    y += noteH + 20;
  }

  const footerY = Math.max(y + 32, canvas.height - 72);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(M, footerY - 38);
  ctx.lineTo(W - M, footerY - 38);
  ctx.stroke();
  text(ctx, "* Your tuition fee cannot refund any circumstances", M, footerY, 15, { color: MUTED, weight: "bold" });
  ctx.strokeStyle = "#64748B";
  ctx.beginPath();
  ctx.moveTo(W - M - 285, footerY - 34);
  ctx.lineTo(W - M - 28, footerY - 34);
  ctx.stroke();
  text(ctx, "AUTHORISED SIGN.", W - M - 155, footerY, 14, { color: MUTED, weight: "bold", align: "center" });

  return canvas;
}

export const feeReceiptFileName = (r: ReceiptData) =>
  `${["Fee-Receipt", r.billNo, r.studentName].filter(Boolean).map(s => fileSafe(String(s))).join("-")}.pdf`;

/** Build a one-page fee receipt PDF. */
export async function createFeeReceiptPdf(r: ReceiptData): Promise<Blob> {
  await prepareFont();
  const logo = await loadLogo();
  const canvas = draw(r, logo);
  const jpeg = await canvasToJpeg(canvas);
  return jpegToPdf(jpeg, W, canvas.height);
}

/** Build the receipt and download it as "Fee-Receipt-<bill>-<student>.pdf". */
export async function downloadFeeReceiptPdf(r: ReceiptData) {
  downloadBlob(await createFeeReceiptPdf(r), feeReceiptFileName(r));
}

/**
 * Many receipts at once, drawn exactly like the single one:
 *   "pdf" → one PDF, one receipt per page (to print)
 *   "zip" → a ZIP with one PDF per receipt (to send each family theirs)
 * Font and logo are loaded once; onProgress(done, total) after each receipt.
 */
export async function downloadFeeReceiptsBulk(
  list: ReceiptData[],
  format: "pdf" | "zip",
  fileName: string,
  onProgress?: (done: number, total: number) => void,
) {
  if (!list.length) return;
  await prepareFont();
  const logo = await loadLogo();
  const pages: { jpeg: Blob; w: number; h: number }[] = [];
  for (let i = 0; i < list.length; i++) {
    const canvas = draw(list[i], logo);
    pages.push({ jpeg: await canvasToJpeg(canvas), w: W, h: canvas.height });
    onProgress?.(i + 1, list.length);
    // Let the page repaint (progress) between receipts.
    await new Promise(r => setTimeout(r, 0));
  }
  if (format === "pdf") {
    downloadBlob(await jpegsToPdf(pages), `${fileName}.pdf`);
    return;
  }
  // One PDF per receipt; the same name twice gets "-2", "-3" …
  const used = new Map<string, number>();
  const files = await Promise.all(pages.map(async (p, i) => {
    const base = feeReceiptFileName(list[i]);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return { name: n === 1 ? base : base.replace(/\.pdf$/, `-${n}.pdf`), blob: await jpegToPdf(p.jpeg, W, H) };
  }));
  downloadBlob(await makeZip(files), `${fileName}.zip`);
}
