"use client";

/**
 * Manage Alumni was merged into Alumni (/admin/alumni), which now has Add /
 * Edit / Move to Bin alongside the old-students view. Old links land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function ManageAlumniRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/alumni"); }, [router]);
  return null;
}
