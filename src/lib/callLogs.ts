"use client";

/**
 * Call log (Firestore `callLogs`) — the same collection the Phone Log page
 * writes. A call is linked to an enquiry (enquiryId) or a student (studentId);
 * calls typed in on the Phone Log page with only a number are matched to a
 * record by phone number.
 */

import { addDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";

export const CALL_LOGS = "callLogs";
export type CallType = "Incoming" | "Outgoing";

export interface CallLogDoc {
  id: string;
  date: string;      // YYYY-MM-DD local
  time: string;      // display time, e.g. "10:35 AM"
  at?: string;       // ISO — for sorting; absent on older logs
  name: string;
  number: string;
  type: CallType;
  duration?: string;
  outcome: string;   // notes
  enquiryId?: string;
  studentId?: string;
  staffName?: string;
  branchId: string;
}

export interface CallTarget {
  enquiryId?: string;
  studentId?: string;
  name: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeLabel = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

/** Last 10 digits — "+91 98765 43210" and "9876543210" are the same number. */
export const normalizePhone = (n?: string) => (n ?? "").replace(/\D/g, "").slice(-10);

/** Sort key for a log, newest first; older logs only have date + time text. */
export function callMillis(c: CallLogDoc): number {
  if (c.at) return new Date(c.at).getTime();
  const t = new Date(`${c.date} ${c.time}`).getTime();
  return Number.isNaN(t) ? new Date(`${c.date}T00:00:00`).getTime() : t;
}

export async function logCall(data: {
  target: CallTarget; number: string; type: CallType; when?: Date;
  duration?: string; outcome?: string; staffName?: string; branchId: string;
}) {
  const when = data.when ?? new Date();
  return addDocument(CALL_LOGS, {
    date: dateKey(when),
    time: timeLabel(when),
    at: when.toISOString(),
    name: data.target.name,
    number: data.number,
    type: data.type,
    duration: data.duration ?? "",
    outcome: data.outcome ?? "",
    enquiryId: data.target.enquiryId ?? "",
    studentId: data.target.studentId ?? "",
    staffName: data.staffName ?? "",
    branchId: data.branchId,
  });
}

/**
 * Click-to-call: records an Outgoing call, then opens the phone dialler.
 * Resolves to the new log's id (or null if it couldn't be saved — the call
 * still goes through).
 */
export async function callAndLog(opts: {
  target: CallTarget; number: string; staffName?: string; branchId: string;
}): Promise<string | null> {
  let id: string | null = null;
  try {
    const doc = await logCall({ ...opts, type: "Outgoing" });
    id = doc.id;
    toast({ title: "Outgoing call logged", description: `${opts.target.name} · ${opts.number}` });
  } catch (err) {
    console.error("Call not logged:", err);
  }
  window.location.href = `tel:${opts.number.replace(/[^\d+]/g, "")}`;
  return id;
}
