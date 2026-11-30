"use client";

/**
 * Discontinued students' fees are shown on Collect Fees (Student: Discontinued),
 * from the real fee records. Old links and bookmarks land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function DiscontinuedFeesRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/fees/collect?student=Discontinued"); }, [router]);
  return <p className="p-8 text-sm text-muted-foreground">Opening Collect Fees…</p>;
}
