/**
 * Daily work-done entries written by teachers (Firestore `workLogs`).
 * Shared by the Daily Work Done page and the dashboard card.
 */

export const WORK_LOGS = "workLogs";

export interface WorkLogDoc {
  id: string;
  staffId: string;
  staffName: string;
  /** YYYY-MM-DD in local time */
  date: string;
  classNumber: string;
  board: string;
  subject: string;
  description: string;
  /** Class timing, 24-hour "HH:MM" (shown as 12-hour with AM/PM). Absent on older entries. */
  startTime?: string;
  endTime?: string;
  branchId: string;
}

/** "16:05" → "4:05 PM" */
export function to12Hour(hhmm?: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? "");
  if (!m) return "";
  const h = Number(m[1]) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? "PM" : "AM"}`;
}

/** "4:00 PM – 5:00 PM", one end only, or "" for older entries without a time. */
export function workTimeLabel(l: { startTime?: string; endTime?: string }): string {
  const a = to12Hour(l.startTime), b = to12Hour(l.endTime);
  return a && b ? `${a} – ${b}` : a || b;
}

/** Sort key within a day: entries with a time first, in time order. */
export const workTimeKey = (l: { startTime?: string }) => l.startTime || "99:99";

/** Local YYYY-MM-DD. toISOString() would use UTC and can land on yesterday in India before 5:30 am. */
export function localDateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
