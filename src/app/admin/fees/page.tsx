"use client";

/**
 * /admin/fees (the "Fees" breadcrumb) opens Collect Fees — the page that lists,
 * collects and prints fee records. The old prototype here showed every record
 * (removed students included), raw student ids, and recorded a fixed ₹500.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function FeesIndexRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/fees/collect"); }, [router]);
  return <p className="p-8 text-sm text-muted-foreground">Opening Collect Fees…</p>;
}
