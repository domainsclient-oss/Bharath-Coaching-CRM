"use client";

/**
 * Live Meeting Link was merged into Live Classes (/admin/online-classes), which creates,
 * edits, joins and copies Meet links and opens attendance. Old links land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function Redirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/online-classes"); }, [router]);
  return null;
}
