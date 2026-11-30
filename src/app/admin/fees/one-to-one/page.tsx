"use client";

/**
 * One-to-One fees are on Collect Fees (Fee Type filter), from the real
 * fee records — this page showed sample data. Old links and bookmarks land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function OneToOneFeesRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/fees/collect?feeType=One-to-One"); }, [router]);
  return <p className="p-8 text-sm text-muted-foreground">Opening Collect Fees…</p>;
}
