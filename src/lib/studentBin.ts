/**
 * Student bin — deleting a student moves the record here instead of erasing it.
 *
 *   students/{id} ──moveToBin──▶ studentsBin/{id} ──restore──▶ students/{id}
 *                                       └──deleteForever──▶ (gone)
 *
 * The record keeps its id, so a restored student reconnects with their fees,
 * attendance and marks (all keyed by student id). Because a binned record is
 * no longer in `students`, every page that lists students hides it with no
 * changes. Each move is a transaction: the record is never in both places,
 * and never lost between them.
 */

import { doc, runTransaction, deleteDoc, getDoc, serverTimestamp, type DocumentData } from "firebase/firestore";
import { db } from "@/config/firebase";
import { logAuditAuto } from "@/lib/auditLogger";

/** "Test Log" — App No APP0012 (id: …), for the activity log. */
const who = (id: string, d?: DocumentData) => {
  const name = String(d?.name ?? "").trim();
  return `${name ? `"${name}"` : "student"}${d?.appNo ? ` — App No ${d.appNo}` : ""} (id: ${id})`;
};

export const BIN_COLLECTION = "studentsBin";

/** Fields added while a record sits in the bin; stripped again on restore. */
const BIN_FIELDS = ["binnedAt", "binnedBy"] as const;

/** Move one student into the bin. */
export async function moveStudentToBin(id: string, by: string) {
  const data = await runTransaction(db, async tx => {
    const srcRef = doc(db, "students", id);
    const snap = await tx.get(srcRef);
    if (!snap.exists()) throw new Error("Student no longer exists.");
    tx.set(doc(db, BIN_COLLECTION, id), { ...snap.data(), binnedAt: serverTimestamp(), binnedBy: by });
    tx.delete(srcRef);
    return snap.data();
  });
  logAuditAuto("Delete", "students", `Deleted student (moved to Bin): ${who(id, data)}`, { severity: "Warning" });
}

/** Put a binned student back in the student list, under the same id. */
export async function restoreStudent(id: string) {
  await runTransaction(db, async tx => {
    const binRef = doc(db, BIN_COLLECTION, id);
    const dstRef = doc(db, "students", id);
    const [snap, existing] = await Promise.all([tx.get(binRef), tx.get(dstRef)]);
    if (!snap.exists()) throw new Error("This record is no longer in the bin.");
    if (existing.exists()) throw new Error("A student with this record id already exists.");
    const data = { ...snap.data() };
    BIN_FIELDS.forEach(f => delete data[f]);
    tx.set(dstRef, data);
    tx.delete(binRef);
    return data;
  }).then(data => {
    logAuditAuto("Update", "students", `Restored student from Bin: ${who(id, data)}`);
  });
}

/** Erase a binned student for good. */
export async function deleteStudentForever(id: string) {
  const before = await getDoc(doc(db, BIN_COLLECTION, id)).then(s => s.data()).catch(() => undefined);
  await deleteDoc(doc(db, BIN_COLLECTION, id));
  logAuditAuto("Delete", "students", `Deleted student forever (from Bin): ${who(id, before)}`, { severity: "Critical" });
}
