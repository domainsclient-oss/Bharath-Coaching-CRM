"use client";

/**
 * Items given on admission (handbook, bag, ID card …).
 *
 *   Inventory → Add Item   tick "Give on admission" (any number of items) and set a price
 *   Add Student            each such item is listed with a tick box; Total = Course Fee + ticked items.
 *                          Each ticked item becomes its own fee record and is reserved in stock.
 *   Edit Student           items already charged show as "Already added"; others can be ticked
 *   Collect Fees           an item's fee fully paid → it leaves stock (reserved → issued)
 *
 * The stock / fee rules for every priced item are in lib/itemSales.
 * Older items were marked `isHandbook` (one handbook) — they count as admission items too.
 */

import { useMemo } from "react";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { chargeItemToStudent, type SellableItem } from "@/lib/itemSales";

export interface AdmissionItem extends SellableItem {
  onAdmission?: boolean;
  /** Older flag: the one student handbook */
  isHandbook?: boolean;
  branchId: string;
}

/** Shown on Add Student: ticked "Give on admission" (or the older handbook flag) and has a price. */
export const isAdmissionItem = (i: AdmissionItem) => !!(i.onAdmission || i.isHandbook) && (Number(i.price) || 0) > 0;

/** The branch's admission items, by name. */
export function useAdmissionItems(branchId: string | null | undefined) {
  const { data, loading } = useFirestoreCollection<AdmissionItem>("inventoryItems", branchId);
  const items = useMemo(
    () => data.filter(isAdmissionItem).sort((a, b) => a.name.localeCompare(b.name)),
    [data]);
  return { items, loading };
}

/** What the student record keeps (for the printed application). */
export interface AdmissionItemCharge { itemId: string; name: string; price: number }

/** Charge one admission item to a student: its own fee record, one piece reserved if in stock. */
export async function chargeAdmissionItem(s: {
  studentId: string; studentName: string; class?: string; board?: string; subjects?: string[];
  feeType?: string; dueDate?: string; branchId: string;
}, item: AdmissionItem): Promise<AdmissionItemCharge> {
  const d = new Date();
  const issueDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await chargeItemToStudent({
    item, handbook: !!item.isHandbook, qty: 1, dueDate: s.dueDate, issueDate, issuedBy: "Admission",
    student: { studentId: s.studentId, studentName: s.studentName, class: s.class, board: s.board, subjects: s.subjects, feeType: s.feeType, branchId: s.branchId },
  });
  return { itemId: item.id, name: item.name, price: Number(item.price) || 0 };
}
