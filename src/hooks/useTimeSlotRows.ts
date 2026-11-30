"use client";

/**
 * The time rows of the weekly timetable grid ("10:00-11:00 AM", …), editable and
 * saved per branch in `timetableSlots/<branchId>`, so a changed row stays changed
 * for everyone. Until it is first edited, the built-in TIME_SLOTS are used.
 */

import { useMemo } from "react";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { setDocument } from "@/services/firestoreService";
import { slotStartMinutes } from "@/lib/timeSlot";
import { TIME_SLOTS } from "@/data/academicsData";

export const TIME_SLOT_ROWS = "timetableSlots";

const byStart = (a: string, b: string) => slotStartMinutes(a) - slotStartMinutes(b) || a.localeCompare(b);

export function useTimeSlotRows(branchId: string | null | undefined) {
  const { data, loading } = useFirestoreCollection<{ id: string; slots?: string[] }>(TIME_SLOT_ROWS, branchId);
  const rows = useMemo(() => {
    // Once saved, the list is used as it is — even if every row was removed.
    const saved = data.find(d => d.id === branchId)?.slots;
    return [...(Array.isArray(saved) ? saved : TIME_SLOTS)].sort(byStart);
  }, [data, branchId]);

  /** Replace one row's time (or add a row when `oldSlot` isn't in the list). */
  const replaceRow = async (oldSlot: string, newSlot: string) => {
    if (!branchId) return;
    const next = [...new Set(rows.map(r => (r === oldSlot ? newSlot : r)).concat(rows.includes(oldSlot) ? [] : [newSlot]))].sort(byStart);
    await setDocument(TIME_SLOT_ROWS, branchId, { slots: next, branchId });
  };

  /** Add a time row (ignored if it is already there). */
  const addRow = async (slot: string) => {
    if (!branchId || rows.includes(slot)) return;
    await setDocument(TIME_SLOT_ROWS, branchId, { slots: [...rows, slot].sort(byStart), branchId });
  };

  /** Remove a time row. Classes saved at that time still show (in their own row). */
  const removeRow = async (slot: string) => {
    if (!branchId) return;
    await setDocument(TIME_SLOT_ROWS, branchId, { slots: rows.filter(r => r !== slot), branchId });
  };

  return { rows, loading, replaceRow, addRow, removeRow };
}
