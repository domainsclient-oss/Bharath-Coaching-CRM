"use client";

/**
 * A clean printed report: only `children` reach the paper — no sidebar, header,
 * filters, buttons, pop-ups or scrollbars. It is rendered straight into <body>
 * (a portal) only while printing, and the print rules hide every other child of
 * <body>, so the page layout can't leak in.
 *
 *   {printing && <PrintDocument onDone={() => setPrinting(false)}>…</PrintDocument>}
 *
 * Tables inside can use the `pd-table` class: navy header that repeats on every
 * page, zebra rows, rows never split across pages, numbers right-aligned (`num`).
 */

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { NAVY, TEAL } from "@/components/work-done/report-letterhead";

const ROOT_ID = "print-document-root";

const css = (orientation: "portrait" | "landscape") => `
#${ROOT_ID} { display: none; box-sizing: border-box; padding: 0 10mm; color: #0f172a; font-size: 10.5px; background: #fff; }
#${ROOT_ID} .pd-frame { width: 100%; border-collapse: collapse; }
#${ROOT_ID} .pd-frame > thead > tr > td, #${ROOT_ID} .pd-frame > tfoot > tr > td { height: 10mm; padding: 0; }
@media print {
  /* Margins come from the spacer rows below, so the browser has no room for its own
     header / footer (page URL, date). */
  @page { size: A4 ${orientation}; margin: 0; }
  html, body { background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
  body > *:not(#${ROOT_ID}) { display: none !important; }
  #${ROOT_ID} { display: block !important; }
  #${ROOT_ID}, #${ROOT_ID} * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  #${ROOT_ID} thead { display: table-header-group; }
  #${ROOT_ID} tfoot { display: table-footer-group; }
  #${ROOT_ID} tr, #${ROOT_ID} .keep { break-inside: avoid; page-break-inside: avoid; }
}
#${ROOT_ID} .pd-table { width: 100%; border-collapse: collapse; margin-top: 4px; }
#${ROOT_ID} .pd-table th {
  background: ${NAVY}; color: #fff; font-size: 9px; font-weight: 600; text-transform: uppercase;
  letter-spacing: .03em; padding: 6px 6px; text-align: left; vertical-align: bottom;
}
#${ROOT_ID} .pd-table td { padding: 4px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
#${ROOT_ID} .pd-table tbody tr:nth-child(even) td { background: #f8fafc; }
#${ROOT_ID} .pd-table .num, #${ROOT_ID} .pd-table th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
#${ROOT_ID} .pd-table .center, #${ROOT_ID} .pd-table th.center { text-align: center; }
#${ROOT_ID} .pd-table .nowrap, #${ROOT_ID} .nowrap { white-space: nowrap; }
#${ROOT_ID} .pd-table .strong { font-weight: 600; color: ${NAVY}; }
#${ROOT_ID} .pd-table .sub { display: block; font-size: 8.5px; color: #64748b; font-weight: 400; }
#${ROOT_ID} .pd-table .total td { background: #eef6f8 !important; font-weight: 700; border-top: 2px solid ${TEAL}; }
#${ROOT_ID} .pd-pill { display: inline-block; border-radius: 999px; padding: 1px 7px; font-size: 8.5px; font-weight: 600; white-space: nowrap; }
#${ROOT_ID} .pd-up { color: #047857; font-weight: 600; }
#${ROOT_ID} .pd-down { color: #b91c1c; font-weight: 600; }
#${ROOT_ID} .pd-muted { color: #94a3b8; }
`;

/** A4 sizes in CSS px (96 per inch): page width, and the height left for content per page (10 mm margins). */
const MM = 96 / 25.4;
const PAGE = { portrait: { w: 210, h: 297 }, landscape: { w: 297, h: 210 } };

/**
 * Put the footer (signatures) at the bottom of the LAST page: lay the document out
 * off-screen at A4 width, walk through it the way the printer pages it (blocks and
 * table rows never split, the table header repeats on each page), then size the
 * spacer above the footer to fill the rest of the last page. If the footer doesn't
 * fit there, it starts a new page and sits at that page's bottom.
 */
function placeFooter(root: HTMLElement, orientation: "portrait" | "landscape") {
  const content = root.querySelector<HTMLElement>(".pd-content");
  const spacer = root.querySelector<HTMLElement>(".pd-spacer");
  const footer = root.querySelector<HTMLElement>(".pd-footer");
  if (!content || !spacer || !footer) return;
  const usable = (PAGE[orientation].h - 20) * MM - 6;   // minus top + bottom margin, a little slack

  const prev = root.getAttribute("style");
  root.setAttribute("style", `display:block;position:absolute;left:-10000px;top:0;width:${PAGE[orientation].w}mm`);
  spacer.style.height = "0px";
  spacer.style.breakBefore = "auto";
  try {
    let y = 0;
    const kids = Array.from(content.children) as HTMLElement[];
    const topOf = content.getBoundingClientRect().top;
    kids.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      y += i === 0 ? r.top - topOf : Math.max(0, r.top - kids[i - 1].getBoundingClientRect().bottom);   // margins
      if (el.tagName === "TABLE") {
        const head = el.querySelector("thead")?.getBoundingClientRect().height ?? 0;
        const rows = Array.from(el.querySelectorAll(":scope > tbody > tr")).map(tr => tr.getBoundingClientRect().height);
        if (y > 0 && y + head + (rows[0] ?? 0) > usable) y = 0;
        y += head;
        rows.forEach(h => { if (y + h > usable) y = head; y += h; });
      } else {
        if (y > 0 && y + r.height > usable) y = 0;   // a block never splits: it moves to the next page
        y += r.height;
        while (y > usable) y -= usable;                  // (a block taller than a page runs on)
      }
    });
    const f = footer.getBoundingClientRect().height + 18;   // + its top gap
    if (y + f > usable) {
      spacer.style.breakBefore = "page";                       // new page, footer at its bottom
      spacer.style.height = `${Math.max(0, usable - f)}px`;
    } else {
      spacer.style.height = `${Math.max(0, usable - y - f)}px`;
    }
  } finally {
    if (prev === null) root.removeAttribute("style"); else root.setAttribute("style", prev);
  }
}

export function PrintDocument({ children, footer, onDone, orientation = "landscape" }: {
  children: ReactNode;
  /** Printed at the bottom of the last page (e.g. signatures). */
  footer?: ReactNode;
  /** Called after the print dialog closes — unmount the document then. */
  onDone: () => void;
  orientation?: "portrait" | "landscape";
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  // Once on the page (and its images have loaded), open the print dialog.
  useEffect(() => {
    let cancelled = false;
    const finish = () => { if (!cancelled) onDone(); };
    window.addEventListener("afterprint", finish, { once: true });
    (async () => {
      const imgs = Array.from(rootRef.current?.querySelectorAll("img") ?? []);
      await Promise.all(imgs.map(img => (img.complete ? Promise.resolve() : img.decode().catch(() => {}))));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (cancelled) return;
      if (rootRef.current && footer) placeFooter(rootRef.current, orientation);
      window.print();
      // Only for a browser that never sends "afterprint".
      setTimeout(finish, 60_000);
    })();
    return () => { cancelled = true; window.removeEventListener("afterprint", finish); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDone]);

  return createPortal(
    <div id={ROOT_ID} ref={rootRef}>
      <style>{css(orientation)}</style>
      {/* Spacer rows repeat on every sheet: the top and bottom page margins. */}
      <table className="pd-frame">
        <thead><tr><td /></tr></thead>
        <tfoot><tr><td /></tr></tfoot>
        <tbody><tr><td>
          <div className="pd-content">{children}</div>
          {footer && <>
            <div className="pd-spacer" aria-hidden />
            <div className="pd-footer keep" style={{ paddingTop: 18 }}>{footer}</div>
          </>}
        </td></tr></tbody>
      </table>
    </div>,
    document.body,
  );
}
