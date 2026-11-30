/**
 * Attendance statuses read the same way everywhere. The old HR → Staff
 * Attendance page saved "Half Day"; every other page uses "Half-Day" — both
 * (and any case / spacing) are read as "Half-Day", so a half day counts once,
 * on every page and report.
 */
export function normalizeAttStatus(raw?: string | null): string {
  const v = (raw ?? "").trim();
  const k = v.toLowerCase().replace(/[\s_-]+/g, "");
  if (k === "halfday") return "Half-Day";
  if (k === "present") return "Present";
  if (k === "absent") return "Absent";
  if (k === "leave") return "Leave";
  return v;
}
