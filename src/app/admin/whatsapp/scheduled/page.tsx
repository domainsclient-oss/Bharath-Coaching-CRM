"use client";

/**
 * Scheduling now lives on the Broadcast page (Compose → "Schedule for later",
 * and the "Scheduled" tab below it). Old links and bookmarks land there.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function ScheduledMessagesRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/whatsapp?tab=scheduled"); }, [router]);
  return <p className="p-8 text-sm text-muted-foreground">Opening WhatsApp Broadcast…</p>;
}
