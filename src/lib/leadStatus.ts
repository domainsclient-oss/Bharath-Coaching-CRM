/**
 * A lead's real status — what the Kanban board, list and report show.
 *
 * The status was only ever set when a lead was added ("New"), discontinued or
 * reactivated. The status picked on a follow-up note (Demo Scheduled, Joined …)
 * stayed inside the note, and converting a lead to a student never marked it
 * Admitted — so those columns stayed empty. The rule, in order:
 *
 *   1. Discontinued            → stays Discontinued
 *   2. Became a student         → Admitted  (lead marked Admitted, a student
 *                                  linked to it, or a student with the same
 *                                  phone number and first name)
 *   3. Has follow-up notes      → the latest note's status
 *                                  (Interest → Interested, Joined → Admitted,
 *                                   Not Interest → Not Interested)
 *   4. Otherwise                → the saved status, or New
 */

export const LEAD_STATUS_OF_NOTE: Record<string, string> = {
  "Contacted": "Contacted",
  "Interest": "Interested",
  "Demo Scheduled": "Demo Scheduled",
  "Joined": "Admitted",
  "Not Interest": "Not Interested",
};

export interface StatusLead {
  id: string;
  name?: string;
  phone?: string;
  whatsapp?: string;
  status?: string;
  followUpNotes?: { date?: string; createdAt?: string; status?: string }[];
}

export interface StatusStudent {
  id: string;
  name?: string;
  leadId?: string;
  phone?: string;
  fatherMobile?: string;
  motherMobile?: string;
  whatsapp?: string;
}

/** The latest note that says where the lead stands (a "Not Reachable" call doesn't move it). */
export function latestStageNote<N extends { date?: string; createdAt?: string; status?: string }>(notes?: N[]): N | undefined {
  return latestNote(notes?.filter(n => !!LEAD_STATUS_OF_NOTE[n.status ?? ""]));
}

/** Last 10 digits of a phone number ("" when too short to compare). */
const phoneKey = (p?: string) => { const d = (p ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const firstName = (n?: string) => (n ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";

/** The latest follow-up note (by follow-up date, then when it was added). */
export function latestNote<N extends { date?: string; createdAt?: string }>(notes?: N[]): N | undefined {
  if (!notes?.length) return undefined;
  return [...notes].sort((a, b) => ((b.date ?? "") + (b.createdAt ?? "")).localeCompare((a.date ?? "") + (a.createdAt ?? "")))[0];
}

/**
 * Lead ids that became students: linked by the student's `leadId`, or — for
 * students added before that link existed — the same phone and first name.
 */
export function admittedLeadIds(leads: StatusLead[], students: StatusStudent[]): Set<string> {
  const ids = new Set<string>();
  const byPhone = new Map<string, StatusStudent[]>();
  students.forEach(s => {
    if (s.leadId) ids.add(s.leadId);
    [s.phone, s.fatherMobile, s.motherMobile, s.whatsapp].map(phoneKey).filter(Boolean).forEach(k =>
      byPhone.set(k, [...(byPhone.get(k) ?? []), s]));
  });
  leads.forEach(l => {
    if (ids.has(l.id)) return;
    const fn = firstName(l.name);
    if (!fn) return;
    const keys = [l.phone, l.whatsapp].map(phoneKey).filter(Boolean);
    if (keys.some(k => (byPhone.get(k) ?? []).some(s => firstName(s.name) === fn))) ids.add(l.id);
  });
  return ids;
}

export function effectiveLeadStatus(l: StatusLead, admitted: Set<string>): string {
  if (l.status === "Discontinued") return "Discontinued";
  if (l.status === "Admitted" || admitted.has(l.id)) return "Admitted";
  const note = latestStageNote(l.followUpNotes);
  const fromNote = note?.status ? LEAD_STATUS_OF_NOTE[note.status] : undefined;
  return fromNote ?? (l.status || "New");
}

/** A stored date (string or Firestore Timestamp) as local YYYY-MM-DD, or "". */
function dateKeyOf(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "";
  const d = typeof (v as { toDate?: () => Date }).toDate === "function" ? (v as { toDate: () => Date }).toDate() : null;
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
}

// ─── Follow-up Status ─────────────────────────────────────────────────────────
// Worked out, never typed: from the next follow-up date and the latest note.

export const FOLLOW_UP_STATUSES = ["Pending", "Overdue", "Completed", "Not Reachable", "Not Set"] as const;
export type LeadFollowUpStatus = typeof FOLLOW_UP_STATUSES[number];

/**
 *   Not Reachable → the latest note says the call wasn't answered
 *   Pending       → a next follow-up date today or later
 *   Overdue       → a next follow-up date that has passed
 *   Completed     → no next date, and the lead has been followed up (a note)
 *   Not Set       → no date and no notes yet
 */
export function followUpStatusOf(
  l: { followUpDate?: unknown; followUpNotes?: { date?: string; createdAt?: string; status?: string }[] },
  today: string,
): LeadFollowUpStatus {
  if (latestNote(l.followUpNotes)?.status === "Not Reachable") return "Not Reachable";
  const due = dateKeyOf(l.followUpDate);
  if (due) return due < today ? "Overdue" : "Pending";
  return l.followUpNotes?.length ? "Completed" : "Not Set";
}

export const FOLLOW_UP_STATUS_TONE: Record<LeadFollowUpStatus, string> = {
  "Pending": "bg-blue-100 text-blue-700 border-blue-200",
  "Overdue": "bg-red-100 text-red-700 border-red-200",
  "Completed": "bg-green-100 text-green-700 border-green-200",
  "Not Reachable": "bg-amber-100 text-amber-700 border-amber-200",
  "Not Set": "bg-slate-100 text-slate-600 border-slate-200",
};
