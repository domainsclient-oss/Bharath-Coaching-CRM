"use client";

/**
 * Year + Month filter for report tables (and their exports).
 *
 *   const period = usePeriod(rows.map(r => r.date));   // dates decide which old years appear
 *   const shown  = rows.filter(r => period.match(r.date));
 *   <PeriodFilter period={period} />                     // two compact dropdowns
 *   `report-${period.fileTag}.csv`                       // e.g. "nov-2026", "2026", "all-time"
 *
 * Starts on All Years / All Months, so a page looks the same until a period is chosen.
 * Dates may be "YYYY-MM-DD…", "DD/MM/YYYY", a Firestore Timestamp, a Date or millis.
 */

import { useMemo, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { reportYears } from "@/lib/reportYears";

export const ALL_PERIOD = "all";
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

/** Any stored date as local "YYYY-MM-DD", or "" when it can't be read. */
export function anyDateKey(raw: unknown): string {
  if (raw == null || raw === "") return "";
  let d: Date | null = null;
  if (typeof raw === "string") {
    const s = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;                    // plain date: no time-zone shift
    const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    const t = Date.parse(s);
    if (!Number.isNaN(t)) d = new Date(t);
    else if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 10);
  } else if (raw instanceof Date) d = raw;
  else if (typeof raw === "number") d = new Date(raw);
  else if (typeof (raw as { toDate?: () => Date }).toDate === "function") d = (raw as { toDate: () => Date }).toDate();
  else if (typeof (raw as { seconds?: number }).seconds === "number") d = new Date((raw as { seconds: number }).seconds * 1000);
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function usePeriod(dates: unknown[] = []) {
  const [year, setYear] = useState(ALL_PERIOD);
  const [month, setMonth] = useState(ALL_PERIOD);   // "01".."12" or ALL_PERIOD

  const years = useMemo(() => reportYears(dates.map(d => anyDateKey(d).slice(0, 4))), [dates]);
  const isAll = year === ALL_PERIOD && month === ALL_PERIOD;

  /** True when the date falls in the chosen period (always true for All / All). */
  const match = (raw: unknown) => {
    if (isAll) return true;
    const k = anyDateKey(raw);
    return !!k && (year === ALL_PERIOD || k.slice(0, 4) === year) && (month === ALL_PERIOD || k.slice(5, 7) === month);
  };
  /** True when any of the dates falls in the period. */
  const matchAny = (...raws: unknown[]) => isAll || raws.some(match);

  const monthName = month === ALL_PERIOD ? "" : MONTH_NAMES[Number(month) - 1];
  const label = isAll ? "All time"
    : month === ALL_PERIOD ? year
    : `${monthName} ${year === ALL_PERIOD ? "(all years)" : year}`;
  const fileTag = isAll ? "all-time"
    : [month === ALL_PERIOD ? "" : monthName.slice(0, 3).toLowerCase(), year === ALL_PERIOD ? "all-years" : year].filter(Boolean).join("-");

  return { year, month, setYear, setMonth, years, isAll, match, matchAny, label, fileTag };
}

export type Period = ReturnType<typeof usePeriod>;

/** The two dropdowns; sized to sit in a table's filter bar. */
export function PeriodFilter({ period, className = "h-8 text-xs" }: { period: Period; className?: string }) {
  return (
    <>
      <Select value={period.year} onValueChange={period.setYear}>
        <SelectTrigger className={`w-28 ${className}`} aria-label="Year"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_PERIOD}>All Years</SelectItem>
          {period.years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={period.month} onValueChange={period.setMonth}>
        <SelectTrigger className={`w-32 ${className}`} aria-label="Month"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_PERIOD}>All Months</SelectItem>
          {MONTH_NAMES.map((m, i) => <SelectItem key={m} value={String(i + 1).padStart(2, "0")}>{m}</SelectItem>)}
        </SelectContent>
      </Select>
    </>
  );
}
