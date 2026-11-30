"use client";

/** "← Back to Reports" — shown at the top of every report page. */

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export function BackToReports() {
  return (
    <Button asChild variant="outline" size="sm" className="print-hide h-8 gap-1.5 border-[#0D7C8F]/40 text-[#0D7C8F] hover:bg-[#0D7C8F]/10 hover:text-[#0D7C8F]">
      <Link href="/admin/reports"><ArrowLeft className="h-4 w-4" /> Back to Reports</Link>
    </Button>
  );
}
