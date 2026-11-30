"use client";

/** Subjects now live on Academics → Classes & Subjects (Subjects tab). Old links land there. */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function SubjectsRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/academics/classes?tab=subjects"); }, [router]);
  return null;
}
