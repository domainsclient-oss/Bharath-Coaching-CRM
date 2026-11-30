"use client";

/**
 * Staff attendance is marked on one page: Attendance → Staff (HR → Staff
 * Attendance opens it too). It saves to the same records this page did, keeps
 * the Absent / Leave reasons, and has the Monthly Report. Old links land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function HrStaffAttendanceRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/attendance/staff"); }, [router]);
  return <p className="p-8 text-sm text-muted-foreground">Opening Staff Attendance…</p>;
}
