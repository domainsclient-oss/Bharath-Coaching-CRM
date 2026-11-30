/**
 * Year choices for report filters: always the last 5 years up to next year,
 * plus any older year that has records. Newest first.
 */
export function reportYears(dataYears: Iterable<string>, back = 5): string[] {
  const now = new Date().getFullYear();
  let from = now - back;
  for (const y of dataYears) { const n = Number(y); if (/^\d{4}$/.test(y) && n < from) from = n; }
  const out: string[] = [];
  for (let y = now + 1; y >= from; y--) out.push(String(y));
  return out;
}
