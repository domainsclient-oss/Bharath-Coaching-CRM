/**
 * Save an on-screen report as a real PDF file (no print dialog, no library).
 *
 *   element ──clone + inline styles──▶ SVG <foreignObject> ──▶ <canvas>
 *           ──cut into A4 pages (never through a row or block)──▶ JPEGs ──▶ PDF
 *
 * Images are inlined as data URLs and the page's own web fonts are embedded,
 * so the file looks like the screen. Uses jpegsToPdf from reportFiles.
 */

import { canvasToJpeg, downloadBlob, jpegsToPdf } from "@/lib/reportFiles";

const A4_W_PT = 595.28;
const A4_H_PT = 841.89;

const blobToDataUrl = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

async function urlToDataUrl(url: string): Promise<string | null> {
  try {
    const resp = await fetch(url, { cache: "force-cache" });
    if (!resp.ok) return null;
    return await blobToDataUrl(await resp.blob());
  } catch {
    return null;
  }
}

/** One @font-face rule with its font files turned into data URLs. */
async function inlineFontUrls(css: string, base: string): Promise<string> {
  const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(m => m[1]).filter(u => !u.startsWith("data:"));
  for (const u of urls) {
    const data = await urlToDataUrl(new URL(u, base).href);
    if (data) css = css.split(u).join(data);
  }
  return css;
}

/**
 * @font-face rules of this page with their font files embedded — including those
 * in stylesheets from another site (e.g. Google Fonts), whose rules the page can't
 * read directly, so they're fetched. Without them the PDF falls back to another
 * font, text gets wider than its box and lines wrap on top of each other.
 * Read once per page visit.
 */
let fontCssPromise: Promise<string> | null = null;
function embeddedFontCss(): Promise<string> {
  if (!fontCssPromise) {
    fontCssPromise = collectFontCss().catch(() => { fontCssPromise = null; return ""; });
  }
  return fontCssPromise;
}

async function collectFontCss(): Promise<string> {
  const rules: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    const base = sheet.href ?? location.href;
    let list: CSSRuleList | null = null;
    try { list = sheet.cssRules; } catch { /* another site's sheet — fetched below */ }
    if (list) {
      for (const rule of Array.from(list)) {
        if (rule.constructor.name !== "CSSFontFaceRule" && !(rule.cssText ?? "").startsWith("@font-face")) continue;
        rules.push(await inlineFontUrls(rule.cssText, base));
      }
    } else if (sheet.href) {
      try {
        const resp = await fetch(sheet.href, { cache: "force-cache" });
        if (!resp.ok) continue;
        const text = await resp.text();
        for (const face of text.match(/@font-face\s*{[^}]*}/g) ?? []) rules.push(await inlineFontUrls(face, sheet.href));
      } catch { /* not readable — skip */ }
    }
  }
  return rules.join("\n");
}

/**
 * Text that sits on one line on screen must stay on one line in the PDF — every
 * box keeps its on-screen size, so a wrapped line would overlap what's below it.
 */
function isSingleLineText(el: Element): boolean {
  if (!Array.from(el.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) return false;
  const range = document.createRange();
  range.selectNodeContents(el);
  const tops = new Set(Array.from(range.getClientRects()).filter(r => r.width > 0).map(r => Math.round(r.top)));
  return tops.size === 1;
}

/** Copy every computed style onto the clone, so it renders without the page's stylesheets. */
function inlineStyles(src: Element, dst: Element) {
  const cs = getComputedStyle(src);
  const decl: string[] = [];
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i];
    decl.push(`${p}:${cs.getPropertyValue(p)}`);
  }
  if (cs.whiteSpace === "normal" && isSingleLineText(src)) decl.push("white-space:nowrap");
  (dst as HTMLElement).setAttribute("style", decl.join(";"));
  const s = src.children, d = dst.children;
  for (let i = 0; i < s.length; i++) if (d[i]) inlineStyles(s[i], d[i]);
}

async function inlineImages(src: Element, dst: Element) {
  const srcImgs = src.querySelectorAll("img");
  const dstImgs = dst.querySelectorAll("img");
  await Promise.all(Array.from(srcImgs).map(async (img, i) => {
    const data = img.currentSrc || img.src ? await urlToDataUrl(img.currentSrc || img.src) : null;
    if (data) dstImgs[i]?.setAttribute("src", data);
    dstImgs[i]?.removeAttribute("srcset");
  }));
  // <canvas> doesn't survive cloning — swap in its picture.
  const srcCanvases = src.querySelectorAll("canvas");
  const dstCanvases = dst.querySelectorAll("canvas");
  srcCanvases.forEach((c, i) => {
    const img = document.createElement("img");
    try { img.src = c.toDataURL(); } catch { return; }
    img.setAttribute("style", dstCanvases[i]?.getAttribute("style") ?? "");
    dstCanvases[i]?.replaceWith(img);
  });
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Could not render the report"));
    img.src = src;
  });
}

/**
 * Draw one element onto a canvas, exactly as it looks (styles inlined, images and
 * the page's fonts embedded). `fonts` can be passed in when drawing many elements,
 * so the font files are read only once.
 */
async function captureElement(el: HTMLElement, scale = 2, fonts?: string): Promise<HTMLCanvasElement> {
  const width = el.scrollWidth;
  const height = el.scrollHeight;
  const clone = el.cloneNode(true) as HTMLElement;
  inlineStyles(el, clone);
  await inlineImages(el, clone);
  clone.style.margin = "0";
  clone.style.boxShadow = "none";
  clone.querySelectorAll("style").forEach(s => s.remove());
  const xhtml = new XMLSerializer().serializeToString(clone);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject x="0" y="0" width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml"><style>${fonts ?? await embeddedFontCss()}</style>${xhtml}</div>` +
    `</foreignObject></svg>`;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  if ("decode" in img) await img.decode().catch(() => {});
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Elements that are each exactly one A4 page (e.g. application-form sheets),
 * saved as one PDF — one sheet per page, nothing split. onProgress(done, total).
 */
export async function downloadSheetsAsPdf(
  sheets: HTMLElement[],
  fileName: string,
  onProgress?: (done: number, total: number) => void,
) {
  if (!sheets.length) return;
  if (document.fonts?.ready) await document.fonts.ready;
  const fonts = await embeddedFontCss();
  const pages: { jpeg: Blob; w: number; h: number }[] = [];
  for (let i = 0; i < sheets.length; i++) {
    const canvas = await captureElement(sheets[i], 2, fonts);
    pages.push({ jpeg: await canvasToJpeg(canvas, 0.88), w: canvas.width, h: canvas.height });
    onProgress?.(i + 1, sheets.length);
    await new Promise(r => setTimeout(r, 0));   // let the page repaint between sheets
  }
  downloadBlob(await jpegsToPdf(pages, A4_W_PT, A4_H_PT), fileName);
}

/** Headings that must stay on the same page as what follows them. */
const KEEP_WITH_NEXT = "h1, h2, h3, .pdf-keep-next";

/**
 * Y positions (CSS px from the element's top) where a page may end: at the
 * edge of a table row or a .report-block, so pages never cut through them —
 * and never straight after a heading or a table's header row (those move to
 * the next page together with their first row).
 */
function breakPoints(el: HTMLElement, limit: number): number[] {
  const top = el.getBoundingClientRect().top;
  const rel = (n: Element) => { const r = n.getBoundingClientRect(); return { t: r.top - top, b: r.bottom - top }; };

  const ys = new Set<number>();
  el.querySelectorAll("tr, .report-block, .pdf-section, header, h2, h3").forEach(n => {
    const r = rel(n);
    ys.add(Math.round(r.t));
    ys.add(Math.round(r.b));
  });

  // Ranges a page must not end in.
  const forbidden: [number, number][] = [];
  el.querySelectorAll(KEEP_WITH_NEXT).forEach(n => {
    const r = rel(n);
    forbidden.push([r.t + 1, r.b + 60]);                    // heading + the start of what follows
  });
  // Don't leave just the bottom edge of a box for the next page: end the page earlier instead.
  el.querySelectorAll(".report-block, .pdf-section").forEach(n => {
    const r = rel(n);
    if (r.b - r.t > 80) forbidden.push([r.b - 40, r.b - 1]);
  });
  el.querySelectorAll("thead").forEach(th => {
    const r = rel(th);
    const first = th.closest("table")?.querySelector("tbody tr");
    forbidden.push([r.t + 1, first ? rel(first).b - 1 : r.b + 40]);  // header row + first data row
  });

  return [...ys]
    .filter(y => y > 0 && y <= limit && !forbidden.some(([a, b]) => y >= a && y <= b))
    .sort((a, b) => a - b);
}

/**
 * Render `el` to an A4 PDF and download it as `fileName`.
 * `widthPx` is the layout width used while capturing (≈ A4 at 96 dpi).
 */
export async function downloadElementAsPdf(el: HTMLElement, fileName: string, widthPx = 800, opts: { landscape?: boolean } = {}) {
  // Page size in points: A4 portrait, or turned sideways for wide tables (e.g. a month register).
  const [pageWPt, pageHPt] = opts.landscape ? [A4_H_PT, A4_W_PT] : [A4_W_PT, A4_H_PT];
  // Lay the report out at a fixed, A4-like width while capturing.
  const prev = el.getAttribute("style");
  el.style.width = `${widthPx}px`;
  el.style.maxWidth = `${widthPx}px`;
  el.classList.add("pdf-capture");   // compact tables, no chart tooltip (see reportPrintCss)
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (document.fonts?.ready) await document.fonts.ready;

  try {
    const width = el.scrollWidth;
    const height = el.scrollHeight;
    // The signature footer goes at the bottom of the last page, not straight after the content.
    const footerEl = el.querySelector(":scope > footer") as HTMLElement | null;
    const footerTop = footerEl ? Math.round(footerEl.getBoundingClientRect().top - el.getBoundingClientRect().top) : height;
    const contentEnd = footerTop;
    const footH = height - footerTop;
    const cuts = breakPoints(el, contentEnd);

    const clone = el.cloneNode(true) as HTMLElement;
    inlineStyles(el, clone);
    await inlineImages(el, clone);
    clone.style.margin = "0";
    clone.style.boxShadow = "none";
    clone.querySelectorAll("style").forEach(s => s.remove());

    const fonts = await embeddedFontCss();
    const xhtml = new XMLSerializer().serializeToString(clone);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<foreignObject x="0" y="0" width="100%" height="100%">` +
      `<div xmlns="http://www.w3.org/1999/xhtml"><style>${fonts}</style>${xhtml}</div>` +
      `</foreignObject></svg>`;
    const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    if ("decode" in img) await img.decode().catch(() => {});

    // Whole report on one tall canvas, at 2× for sharp text.
    const scale = 2;
    const full = document.createElement("canvas");
    full.width = Math.ceil(width * scale);
    full.height = Math.ceil(height * scale);
    const fctx = full.getContext("2d")!;
    fctx.fillStyle = "#ffffff";
    fctx.fillRect(0, 0, full.width, full.height);
    fctx.drawImage(img, 0, 0, full.width, full.height);

    // A4 pages with a margin; each page holds as much as fits, ending at a break point.
    const marginPx = 28;                                      // ≈ 7.5 mm at this width
    const pageW = width + marginPx * 2;
    const pageH = Math.round(pageW * (pageHPt / pageWPt));
    const usable = pageH - marginPx * 2;
    // 1. Content slices, one per page.
    const slices: [number, number][] = [];
    let y = 0;
    while (y < contentEnd - 1) {
      let end = Math.min(y + usable, contentEnd);
      if (end < contentEnd) {
        const fit = cuts.filter(c => c > y + usable * 0.3 && c <= y + usable);
        if (fit.length) end = fit[fit.length - 1];
      }
      slices.push([y, end]);
      y = end;
    }
    if (!slices.length) slices.push([0, 0]);
    // 2. Footer at the foot of the last page — or of a new page when it doesn't fit.
    const last = slices[slices.length - 1];
    const footerOnNewPage = footH > 0 && (last[1] - last[0]) + footH > usable;

    const newPage = () => {
      const page = document.createElement("canvas");
      page.width = Math.round(pageW * scale);
      page.height = Math.round(pageH * scale);
      const ctx = page.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, page.width, page.height);
      return { page, ctx };
    };
    const drawFooter = (ctx: CanvasRenderingContext2D) => {
      if (footH <= 0) return;
      const dy = marginPx + usable - footH;
      ctx.drawImage(full, 0, footerTop * scale, width * scale, footH * scale, marginPx * scale, dy * scale, width * scale, footH * scale);
    };

    const pages: { jpeg: Blob; w: number; h: number }[] = [];
    for (let i = 0; i < slices.length; i++) {
      const [a, b] = slices[i];
      const { page, ctx } = newPage();
      if (b > a) ctx.drawImage(full, 0, a * scale, width * scale, (b - a) * scale, marginPx * scale, marginPx * scale, width * scale, (b - a) * scale);
      if (i === slices.length - 1 && !footerOnNewPage) drawFooter(ctx);
      pages.push({ jpeg: await canvasToJpeg(page, 0.88), w: page.width, h: page.height });
    }
    if (footerOnNewPage) {
      const { page, ctx } = newPage();
      drawFooter(ctx);
      pages.push({ jpeg: await canvasToJpeg(page, 0.88), w: page.width, h: page.height });
    }

    downloadBlob(await jpegsToPdf(pages, pageWPt, pageHPt), fileName);
  } finally {
    el.classList.remove("pdf-capture");
    if (prev === null) el.removeAttribute("style"); else el.setAttribute("style", prev);
  }
}
