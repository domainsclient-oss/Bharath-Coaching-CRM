"use client";

/**
 * Overdue fees by how long they are overdue are on Collect Fees (Overdue filter), from the real
 * fee records — this page showed sample data. Old links and bookmarks land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function DueTrackingRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/fees/collect?overdue=any"); }, [router]);
  return <p className="p-8 text-sm text-muted-foreground">Opening Collect Fees…</p>;
}
