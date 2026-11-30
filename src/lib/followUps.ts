"use client";

/**
 * Follow-up reminders (Firestore `followUps`).
 *
 * Two kinds share one collection:
 *  - auto   — one per enquiry, id `auto_<enquiryId>`, written whenever the
 *             enquiry form is saved with a follow-up date. Mirrors the
 *             enquiry's followUpDate so the Reminders page and the header
 *             notifications (which read the enquiry) stay in step.
 *  - manual — any number, added from the dashboard, with or without an enquiry.
 *  - fee    — one per fee record, id `fee_<feeId>`, set on the Fees Reminder
 *             page: "collect this student's balance on <date> at <time>".
 *             Drops out by itself once the fee has no balance left.
 *
 * Enquiries saved before this existed have a followUpDate but no record here.
 * They are shown as "virtual" reminders at DEFAULT_TIME; the first action on
 * one (edit / complete) writes its real record, so no backfill is needed.
 */

import { useMemo } from "react";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { deleteDocument, getDocument, setDocument, addDocument, updateDocument } from "@/services/firestoreService";

export const FOLLOW_UPS = "followUps";
export const DEFAULT_TIME = "10:00";
const CLOSED = ["Admitted", "Not Interested"];

export type FollowUpStatus = "pending" | "completed";
export type FollowUpState = "overdue" | "pending" | "completed";

export interface FollowUpDoc {
  id: string;
  /** "fee" for a fee-collection reminder; absent for enquiry / general follow-ups. */
  kind?: "fee";
  enquiryId?: string;
  /** Who the reminder is about: the enquiry's name, the student's name, or a general title. */
  enquiryName: string;
  studentId?: string;
  feeId?: string;
  /** Fee balance when the reminder was set. */
  amount?: number;
  enquiryNo?: string;
  phone?: string;
  /** YYYY-MM-DD, local */
  dueDate: string;
  /** HH:mm, 24-hour, local */
  dueTime: string;
  note: string;
  status?: FollowUpStatus; // absent = pending
  completedAt?: string;    // ISO
  auto?: boolean;
  createdByName?: string;
  branchId: string;
  /** Not stored: derived from an enquiry that has no record yet. */
  virtual?: boolean;
}

export interface EnquiryDoc {
  id: string;
  name: string;
  enquiryNo?: string;
  phone?: string;
  classInterested?: string;
  source?: string;
  status?: string;
  followUpDate?: unknown;
  followUpTime?: string;
  followUpNote?: string;
  createdAt?: unknown;
  /** Set on leads made from a discontinued student (see lib/discontinuedLeads) */
  studentId?: string;
  discontinued?: boolean;
  branchId: string;
}

// ─── Dates ────────────────────────────────────────────────────────────────────

export function localDateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Firestore Timestamp | Date | string → ms, or null. */
export function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof (value as any)?.toDate === "function") return (value as any).toDate().getTime();
  if (value instanceof Date) return value.getTime();
  const ms = new Date(value as string).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** Any stored date shape → local YYYY-MM-DD, or "" (older enquiries hold Timestamps). */
export function toDateKey(value: unknown): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value.trim())) return value.trim().slice(0, 10);
  const ms = toMillis(value);
  return ms === null ? "" : localDateKey(new Date(ms));
}

export const dueMillis = (f: Pick<FollowUpDoc, "dueDate" | "dueTime">) =>
  new Date(`${f.dueDate}T${f.dueTime || DEFAULT_TIME}:00`).getTime();

export function stateOf(f: FollowUpDoc, now = Date.now()): FollowUpState {
  if (f.status === "completed") return "completed";
  return dueMillis(f) < now ? "overdue" : "pending";
}

/** "15 Nov, 10:00 AM" (or "Today, 10:00 AM"). */
export function formatDue(f: Pick<FollowUpDoc, "dueDate" | "dueTime">): string {
  const d = new Date(dueMillis(f));
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
  if (f.dueDate === localDateKey()) return `Today, ${time}`;
  return `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${time}`;
}

export const autoId = (enquiryId: string) => `auto_${enquiryId}`;

// ─── Hook ─────────────────────────────────────────────────────────────────────

/** Every follow-up for the branch, real and virtual, plus the enquiries they came from. */
export function useFollowUps(branchId: string | null | undefined) {
  const { data: stored, loading: l1 } = useFirestoreCollection<FollowUpDoc>(FOLLOW_UPS, branchId);
  const { data: enquiries, loading: l2 } = useFirestoreCollection<EnquiryDoc>("enquiries", branchId);
  const { data: fees } = useFirestoreCollection<{ id: string; balance?: number; branchId: string }>("fees", branchId);

  const followUps = useMemo(() => {
    const closed = new Set(enquiries.filter(e => CLOSED.includes(e.status ?? "")).map(e => e.id));
    const storedIds = new Set(stored.map(f => f.id));
    // A pending fee reminder stops mattering once the fee is fully paid.
    const paid = new Set(fees.filter(fe => Number(fe.balance ?? 0) <= 0).map(fe => fe.id));

    const real = stored.filter(f =>
      f.dueDate &&
      !(f.status !== "completed" && f.enquiryId && closed.has(f.enquiryId)) &&
      !(f.status !== "completed" && f.feeId && paid.has(f.feeId)),
    );

    const virtual: FollowUpDoc[] = enquiries.flatMap(e => {
      const dueDate = toDateKey(e.followUpDate);
      if (!dueDate || closed.has(e.id) || storedIds.has(autoId(e.id))) return [];
      return [{
        id: autoId(e.id), enquiryId: e.id, enquiryName: e.name, enquiryNo: e.enquiryNo, phone: e.phone,
        dueDate, dueTime: e.followUpTime || DEFAULT_TIME, note: e.followUpNote ?? "",
        auto: true, virtual: true, branchId: e.branchId,
      }];
    });

    return [...real, ...virtual].sort((a, b) => dueMillis(a) - dueMillis(b));
  }, [stored, enquiries, fees]);

  return { followUps, enquiries, loading: l1 || l2 };
}

// ─── Writes ───────────────────────────────────────────────────────────────────

type Editable = Pick<FollowUpDoc, "dueDate" | "dueTime" | "note">;

/**
 * Firestore rejects a whole write if any field is `undefined` ("Unsupported
 * field value"). Reminders are often built from enquiries with optional fields
 * (no enquiry number, no phone), so every write goes through here.
 */
function defined<T extends Record<string, unknown>>(data: T): T {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as T;
}
const saveFollowUp = (id: string, data: Record<string, unknown>) => setDocument(FOLLOW_UPS, id, defined(data));

/** Keep the enquiry's own follow-up fields in step with its auto reminder. */
async function mirrorToEnquiry(f: FollowUpDoc, fields: Record<string, unknown>) {
  if (f.auto && f.enquiryId) await updateDocument("enquiries", f.enquiryId, defined(fields));
}

export async function createFollowUp(data: Omit<FollowUpDoc, "id" | "status" | "virtual">) {
  await addDocument(FOLLOW_UPS, defined({ ...data, status: "pending" as FollowUpStatus }));
}

/** Edit date / time / note. A changed time re-arms the popup and reopens a completed reminder. */
export async function editFollowUp(f: FollowUpDoc, changes: Editable) {
  const rescheduled = changes.dueDate !== f.dueDate || changes.dueTime !== f.dueTime;
  const { virtual, id, ...base } = f;
  await saveFollowUp(id, {
    ...base, ...changes,
    ...(rescheduled ? { status: "pending" as FollowUpStatus, completedAt: "" } : {}),
  });
  await mirrorToEnquiry(f, {
    followUpTime: changes.dueTime, followUpNote: changes.note,
    ...(rescheduled || f.status !== "completed" ? { followUpDate: changes.dueDate } : {}),
  });
}

export async function completeFollowUp(f: FollowUpDoc) {
  const { virtual, id, ...base } = f;
  await saveFollowUp(id, { ...base, status: "completed" as FollowUpStatus, completedAt: new Date().toISOString() });
  // Same as "Mark done" on the Reminders page: the enquiry no longer has a follow-up due.
  await mirrorToEnquiry(f, { followUpDate: "" });
}

export async function reopenFollowUp(f: FollowUpDoc) {
  await saveFollowUp(f.id, { status: "pending" as FollowUpStatus, completedAt: "" });
  await mirrorToEnquiry(f, { followUpDate: f.dueDate });
}

export async function removeFollowUp(f: FollowUpDoc) {
  if (!f.virtual) await deleteDocument(FOLLOW_UPS, f.id);
  await mirrorToEnquiry(f, { followUpDate: "" });
}

export const feeReminderId = (feeId: string) => `fee_${feeId}`;

/** Set (or move) the collection reminder for a fee record. One per fee; setting it again reschedules it. */
export async function setFeeReminder(r: {
  feeId: string; studentId?: string; studentName: string; phone?: string; amount: number;
  dueDate: string; dueTime: string; note: string; createdByName?: string; branchId: string;
}) {
  await saveFollowUp(feeReminderId(r.feeId), {
    kind: "fee",
    feeId: r.feeId,
    ...(r.studentId ? { studentId: r.studentId } : {}),
    enquiryName: r.studentName,
    phone: r.phone ?? "",
    amount: r.amount,
    dueDate: r.dueDate,
    dueTime: r.dueTime || DEFAULT_TIME,
    note: r.note,
    status: "pending" as FollowUpStatus,
    completedAt: "",
    createdByName: r.createdByName ?? "",
    branchId: r.branchId,
  });
}

/** The auto reminder for an enquiry, built from the enquiry itself (for pages that only have the enquiry). */
export function autoFollowUpFor(e: EnquiryDoc): FollowUpDoc {
  return {
    id: autoId(e.id), enquiryId: e.id, enquiryName: e.name, enquiryNo: e.enquiryNo, phone: e.phone,
    dueDate: toDateKey(e.followUpDate), dueTime: e.followUpTime || DEFAULT_TIME, note: e.followUpNote ?? "",
    auto: true, branchId: e.branchId,
  };
}

/**
 * Called by the enquiry form after it saves. Creates / updates the enquiry's
 * auto reminder; a changed date or time makes it pending again. Clearing the
 * date removes a still-pending reminder but keeps a completed one as history.
 */
export async function syncAutoFollowUp(enquiry: {
  id: string; name: string; enquiryNo?: string; phone?: string; branchId: string;
  followUpDate: string; followUpTime: string; followUpNote: string; createdByName?: string;
}) {
  const id = autoId(enquiry.id);
  const existing = await getDocument<FollowUpDoc>(FOLLOW_UPS, id);

  if (!enquiry.followUpDate) {
    if (existing && existing.status !== "completed") await deleteDocument(FOLLOW_UPS, id);
    return;
  }

  const dueTime = enquiry.followUpTime || DEFAULT_TIME;
  const rescheduled = !existing || existing.dueDate !== enquiry.followUpDate || existing.dueTime !== dueTime;
  await saveFollowUp(id, {
    enquiryId: enquiry.id,
    enquiryName: enquiry.name,
    ...(enquiry.enquiryNo ? { enquiryNo: enquiry.enquiryNo } : {}),
    phone: enquiry.phone ?? "",
    dueDate: enquiry.followUpDate,
    dueTime,
    note: enquiry.followUpNote,
    auto: true,
    branchId: enquiry.branchId,
    ...(existing ? {} : { createdByName: enquiry.createdByName ?? "" }),
    ...(rescheduled ? { status: "pending" as FollowUpStatus, completedAt: "" } : {}),
  });
}
