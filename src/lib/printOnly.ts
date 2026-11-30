/**
 * Print styles that print one element on its own: the sidebar, header, search
 * bar, notifications and everything else on the screen are left out.
 *
 * Render the result in a <style> tag *inside* the element to print, so the
 * rules exist only while it is on screen and never affect printing elsewhere:
 *
 *   <Card id="receipt-print"><style>{printOnlyCss("receipt-print")}</style>…</Card>
 *
 * The page margin is zero so the browser leaves out its own header and footer
 * (page URL, date, title); the white space is added around the element instead.
 *
 * Everything else is removed with display:none, and the element's ancestors are
 * flattened (no min-height, padding or flex), so the printout is only as long as
 * the element. Hiding with visibility alone left the rest of the page's height in
 * place, which came out as extra blank sheets.
 */
export function printOnlyCss(id: string, margin = "12mm"): string {
  const el = `#${id}`;
  return `
@media print {
  @page { size: A4; margin: 0; }

  /* Fallback for browsers without :has() — hide the rest and lift the element out. */
  body * { visibility: hidden; }
  ${el}, ${el} * { visibility: visible; }
  ${el} {
    position: absolute !important; left: ${margin} !important; top: ${margin} !important;
    width: calc(100% - 2 * ${margin}) !important; margin: 0 !important;
    box-shadow: none !important; border: 1px solid #e2e8f0 !important;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }

  /* Current browsers: take everything else out of the page entirely. */
  @supports selector(:has(*)) {
    html, body {
      height: auto !important; min-height: 0 !important; overflow: visible !important;
      margin: 0 !important; padding: 0 !important; background: #fff !important;
    }
    body *:not(:has(${el})):not(${el}):not(${el} *) { display: none !important; }
    *:has(> ${el}), *:has(${el}) {
      display: block !important; position: static !important;
      height: auto !important; min-height: 0 !important; max-height: none !important;
      width: auto !important; margin: 0 !important; padding: 0 !important;
      overflow: visible !important; transform: none !important; animation: none !important;
      border: 0 !important; box-shadow: none !important; background: transparent !important;
    }
    ${el} {
      position: static !important;
      margin: ${margin} !important; width: auto !important;
    }
  }
}`;
}
