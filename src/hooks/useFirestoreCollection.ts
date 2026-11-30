"use client";

/**
 * useFirestoreCollection
 *
 * A reusable React hook that opens a real-time Firestore onSnapshot listener
 * for any collection, filtered by branchId and optional extra conditions.
 *
 * Usage:
 *   const { data, loading, error } = useFirestoreCollection<Student>('students', currentBranch);
 *
 * The subscription is torn down automatically when the component unmounts or
 * when branchId / extraConditions change.
 */

import { useEffect, useState, useRef } from "react";
import {
  collection,
  query,
  where,
  onSnapshot,
  QueryConstraint,
  DocumentData,
} from "firebase/firestore";
import { db } from "@/config/firebase";

export interface QueryCondition {
  field: string;
  operator: "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "array-contains";
  value: unknown;
}

export interface UseFirestoreCollectionOptions {
  /** Additional filter conditions beyond branchId */
  conditions?: QueryCondition[];
  /** Field to order by (default: createdAt desc) */
  orderByField?: string;
  orderByDir?: "asc" | "desc";
  /** Set to false to skip branchId filter (e.g., super_admin global views) */
  filterByBranch?: boolean;
}

export interface UseFirestoreCollectionResult<T> {
  data: T[];
  loading: boolean;
  error: string | null;
}

/** Sort key for Timestamps, dates, ISO strings and numbers; missing values sort last. */
function sortKey(v: unknown): number | string | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v;
  if (typeof v === "string") return v;
  if (v instanceof Date) return v.getTime();
  const t = v as { toMillis?: () => number; seconds?: number };
  if (typeof t.toMillis === "function") return t.toMillis();
  if (typeof t.seconds === "number") return t.seconds * 1000;
  return String(v);
}
export function compareField(a: unknown, b: unknown, dir: "asc" | "desc"): number {
  const ka = sortKey(a), kb = sortKey(b);
  if (ka === null && kb === null) return 0;
  if (ka === null) return 1;            // undated last, both directions
  if (kb === null) return -1;
  const c = typeof ka === "number" && typeof kb === "number" ? ka - kb : String(ka).localeCompare(String(kb));
  return dir === "desc" ? -c : c;
}

export function useFirestoreCollection<T extends DocumentData & { id?: string }>(
  collectionName: string,
  branchId: string | null | undefined,
  options: UseFirestoreCollectionOptions = {}
): UseFirestoreCollectionResult<T> {
  const {
    conditions = [],
    orderByField = "createdAt",
    orderByDir = "desc",
    filterByBranch = true,
  } = options;

  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Stable reference for conditions array to avoid infinite re-renders
  const conditionsRef = useRef(conditions);
  conditionsRef.current = conditions;

  useEffect(() => {
    if (!branchId && filterByBranch) {
      setData([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const constraints: QueryConstraint[] = [];

    // Branch filter
    if (filterByBranch && branchId) {
      constraints.push(where("branchId", "==", branchId));
    }

    // Extra conditions
    conditionsRef.current.forEach(c => {
      constraints.push(where(c.field, c.operator, c.value));
    });

    // Fetched WITHOUT orderBy and sorted here. A Firestore orderBy leaves out
    // every document that lacks the field — records saved in bulk (attendance,
    // marks) have no createdAt — and needs a composite index. Sorting in the
    // browser keeps every record, whatever indexes exist; undated ones go last.
    const q = query(collection(db, collectionName), ...constraints);
    const activeUnsub = onSnapshot(
      q,
      (snap) => {
        // "estimate": a just-saved record gets its expected time instead of null, so it sorts in place at once.
        const docs = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) } as unknown as T));
        docs.sort((x, y) => compareField((x as any)[orderByField], (y as any)[orderByField], orderByDir));
        setData(docs);
        setLoading(false);
      },
      (err) => {
        console.error(`[useFirestoreCollection] Error on '${collectionName}':`, err);
        setError("Failed to load data. Please try again.");
        setLoading(false);
      }
    );

    return () => activeUnsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionName, branchId, filterByBranch, orderByField, orderByDir]);

  return { data, loading, error };
}
