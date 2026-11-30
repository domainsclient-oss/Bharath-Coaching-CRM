"use client";

/**
 * Search Expenses was merged into Expenditure (/admin/expenditure), which now
 * has the summary, Top Categories, every filter, the full list, total, Export
 * CSV and Delete together. Old links land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function SearchExpensesRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/expenditure"); }, [router]);
  return null;
}
