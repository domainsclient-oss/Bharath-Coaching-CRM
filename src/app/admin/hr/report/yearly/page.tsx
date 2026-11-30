"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { StaffYearlyReport } from "@/components/hr/staff-yearly-report";

/**
 * The Staff Yearly Report now lives in Reports → Human Resource. This page
 * shows the same report (one shared component), so existing links keep working.
 */
export default function StaffYearlyReportPage() {
  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Staff Yearly Report" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/reports/hr" className="hover:text-[#0D7C8F]">HR Report</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Year Report</span>
        </div>

        <StaffYearlyReport />
      </main>
    </div>
  );
}
