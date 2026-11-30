/**
 * Deleting activity-log entries (`auditLogs`) — Audit Trail and User Log.
 *
 * Only the super admin may delete (checked by the pages). Each deletion adds
 * one "Deleted N audit log entries" record, so removing history always leaves
 * a trace of who did it and when.
 */

import { doc, writeBatch } from "firebase/firestore";
import { db } from "@/config/firebase";
import { logAudit } from "@/lib/auditLogger";

const AUDIT_LOGS = "auditLogs";
const CHUNK = 450;   // Firestore allows 500 writes per batch

export const canDeleteLogs = (role?: string) => role === "super_admin";

/** Delete these entries, then record that it happened. Returns how many were deleted. */
export async function deleteAuditLogs(
  ids: string[], by: { name: string; role: string }, where: string,
): Promise<number> {
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const batch = writeBatch(db);
    unique.slice(i, i + CHUNK).forEach(id => batch.delete(doc(db, AUDIT_LOGS, id)));
    await batch.commit();
  }
  if (unique.length) {
    await logAudit({
      user: by.name, role: by.role, action: "Delete", module: "Audit Log", severity: "Critical",
      details: `Deleted ${unique.length} audit log entr${unique.length === 1 ? "y" : "ies"} from ${where}`,
    });
  }
  return unique.length;
}
