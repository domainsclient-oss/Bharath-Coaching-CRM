"use client";

/**
 * The Website Lead Report was merged into Front Office → Website Leads
 * (/admin/leads/website-enquiry), which now has Export CSV, the Source filter,
 * Message, Date and quick status change. Old links land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function WebsiteLeadReportRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/leads/website-enquiry"); }, [router]);
  return null;
}
