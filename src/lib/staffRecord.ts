/**
 * Login accounts (`users`) and the Staff Directory (`staff`) are separate
 * collections. A teacher login made in Settings must also appear in the Staff
 * Directory — payroll, attendance, class-teacher assignment and the Daily Work
 * Done page all read `staff`, and the work log links a login to its staff
 * record by email.
 */

import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/config/firebase";
import { addDocument, updateDocument } from "@/services/firestoreService";

export interface StaffLogin {
  name: string;
  email: string;
  /** users.role: teacher | admin | super_admin | student */
  role: string;
  branchId: string;
  /** users.status: active | inactive */
  status: string;
  /** Subjects Taught — saved on the staff record (teachers) */
  subjects?: string[];
}

/**
 * Creates the Staff Directory record for a teacher login unless the branch
 * already has one with the same email (case-insensitive). Only teachers are
 * synced — admin, super_admin and student logins are ignored. When subjects
 * are given they are saved on the record (new or existing).
 * Returns true when a record was created.
 */
export async function ensureStaffRecord(login: StaffLogin): Promise<boolean> {
  const email = login.email.trim().toLowerCase();
  if (login.role !== "teacher" || !email || !login.branchId) return false;

  const snap = await getDocs(query(collection(db, "staff"), where("branchId", "==", login.branchId)));
  const existing = snap.docs.find(d => String(d.data().email ?? "").trim().toLowerCase() === email);
  if (existing) {
    if (login.subjects?.length) await updateDocument("staff", existing.id, { subjects: login.subjects });
    return false;
  }

  await addDocument("staff", {
    name: login.name.trim(),
    email,
    role: "Teacher",
    status: login.status === "inactive" ? "Inactive" : "Active",
    staffId: `STF-${Date.now().toString().slice(-6)}`,
    branchId: login.branchId,
    subjects: login.subjects ?? [],
    classes: [],
  });
  return true;
}
