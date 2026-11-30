"use client";

/**
 * Inventory item categories — the real ones, from Inventory → Item Category
 * (`inventoryCategories`), so a category added there shows in every Category
 * dropdown (Add Item, Add Item Stock, filters). A category already used by an
 * existing item is kept in the list too, so editing that item never loses it.
 */

import { useMemo } from "react";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";

export function useInventoryCategories(branchId: string | null | undefined, items: { category?: string }[] = []) {
  const { data, loading } = useFirestoreCollection<{ id: string; name?: string }>("inventoryCategories", branchId);
  const categories = useMemo(() => {
    const names = new Map<string, string>();   // lower-case → as written
    [...data.map(c => c.name), ...items.map(i => i.category)].forEach(n => {
      const v = n?.trim();
      if (v && !names.has(v.toLowerCase())) names.set(v.toLowerCase(), v);
    });
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [data, items]);
  return { categories, loading };
}

const KNOWN: Record<string, string> = {
  stationery: "bg-blue-100 text-blue-700",
  furniture: "bg-amber-100 text-amber-700",
  "it equipment": "bg-purple-100 text-purple-700",
  sports: "bg-green-100 text-green-700",
  "lab equipment": "bg-teal-100 text-teal-700",
  books: "bg-orange-100 text-orange-700",
  other: "bg-slate-100 text-slate-700",
};
const PALETTE = [
  "bg-blue-100 text-blue-700", "bg-amber-100 text-amber-700", "bg-purple-100 text-purple-700",
  "bg-green-100 text-green-700", "bg-teal-100 text-teal-700", "bg-orange-100 text-orange-700",
  "bg-pink-100 text-pink-700", "bg-indigo-100 text-indigo-700", "bg-rose-100 text-rose-700",
];

/** Badge colour for a category — the same colour for the same name everywhere. */
export function categoryColor(name?: string): string {
  const key = (name ?? "").trim().toLowerCase();
  if (!key) return "bg-slate-100 text-slate-700";
  if (KNOWN[key]) return KNOWN[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
