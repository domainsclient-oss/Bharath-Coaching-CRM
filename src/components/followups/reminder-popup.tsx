"use client";

/**
 * Pops up a follow-up reminder in the CRM when its date and time arrive.
 * Mounted once in the admin layout, so it works on every admin page.
 *
 * Only reminders due *today* pop up — older missed ones are listed as Overdue
 * on the dashboard instead of flooding the screen at login. Which reminders
 * have been seen (or snoozed) is remembered per user in localStorage; a
 * rescheduled reminder has a new due time, so it pops up again.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing, CalendarClock, Check, Clock, ExternalLink, IndianRupee, Phone, TimerReset } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { releaseUiLock } from "@/lib/release-ui-lock";
import { RescheduleForm } from "@/components/followups/reschedule-form";
import {
  completeFollowUp, dueMillis, formatDue, localDateKey, useFollowUps, type FollowUpDoc,
} from "@/lib/followUps";

const CHECK_EVERY_MS = 15_000;
const SNOOZE_MS = 10 * 60_000;
const ROLES = ["super_admin", "admin"];

const keyOf = (f: FollowUpDoc) => `${f.id}@${f.dueDate}T${f.dueTime}`;
const storeKey = (uid: string) => `ba:followup-popups:${uid}`;

interface SeenState { acked: string[]; snoozed: Record<string, number> }

function load(uid: string): SeenState {
  try {
    const raw = JSON.parse(window.localStorage.getItem(storeKey(uid)) ?? "{}");
    return { acked: Array.isArray(raw.acked) ? raw.acked : [], snoozed: raw.snoozed ?? {} };
  } catch {
    return { acked: [], snoozed: {} };
  }
}

function save(uid: string, s: SeenState) {
  try {
    window.localStorage.setItem(storeKey(uid), JSON.stringify({ acked: s.acked.slice(-300), snoozed: s.snoozed }));
  } catch { /* storage unavailable — popups just may repeat */ }
}

/** Short two-tone chime. Browsers may block audio until the user has clicked the page; that's fine. */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as any).webkitAudioContext;
    const ctx = new Ctx();
    [880, 660].forEach((freq, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.25 + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.25);
      o.stop(ctx.currentTime + i * 0.25 + 0.3);
    });
  } catch { /* no audio */ }
}

export function FollowUpReminderPopup() {
  const { user } = useAuth();
  const { currentBranch } = useBranch();
  const router = useRouter();
  const allowed = !!user && ROLES.includes(user.role);
  const uid = (user as any)?.uid ?? user?.id ?? "";

  const { followUps } = useFollowUps(allowed ? currentBranch : null);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), CHECK_EVERY_MS);
    return () => clearInterval(t);
  }, []);

  const [seen, setSeen] = useState<SeenState>({ acked: [], snoozed: {} });
  const [rescheduling, setRescheduling] = useState<string | null>(null);
  useEffect(() => { if (uid) setSeen(load(uid)); }, [uid]);

  const update = useCallback((fn: (s: SeenState) => SeenState) => {
    setSeen(prev => {
      const next = fn(prev);
      if (uid) save(uid, next);
      return next;
    });
  }, [uid]);

  const due = useMemo(() => {
    if (!allowed) return [];
    const today = localDateKey(new Date(now));
    return followUps.filter(f => {
      if (f.status === "completed" || f.dueDate !== today || dueMillis(f) > now) return false;
      const k = keyOf(f);
      return !seen.acked.includes(k) && (seen.snoozed[k] ?? 0) <= now;
    });
  }, [allowed, followUps, now, seen]);

  // Chime once each time a new reminder appears.
  const dueKeys = due.map(keyOf).join("|");
  useEffect(() => { if (dueKeys) chime(); }, [dueKeys]);

  const ack = (fs: FollowUpDoc[]) => update(s => ({ ...s, acked: [...s.acked, ...fs.map(keyOf)] }));
  const snooze = (f: FollowUpDoc) =>
    update(s => ({ ...s, snoozed: { ...s.snoozed, [keyOf(f)]: Date.now() + SNOOZE_MS } }));

  const complete = async (f: FollowUpDoc) => {
    try {
      await completeFollowUp(f);
      ack([f]);
      toast({ title: "Follow-up completed", description: f.enquiryName });
    } catch (err) {
      console.error("Reminder not updated:", err);
      toast({ title: "Could not update reminder", description: (err as any)?.code === "permission-denied" ? "You don't have permission to save reminders." : (err as any)?.message ?? "Please try again.", variant: "destructive" });
    }
  };

  const openPage = (f: FollowUpDoc, href: string) => {
    ack([f]);
    router.push(href);
    // The dialog unmounts with the navigation; make sure its body lock goes with it.
    setTimeout(releaseUiLock, 300);
  };

  if (!due.length) return null;

  return (
    <Dialog open onOpenChange={o => { if (!o) ack(due); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#1E2A4A]">
            <BellRing className="h-5 w-5 text-amber-500 animate-pulse" />
            Follow-up Reminder{due.length > 1 ? `s (${due.length})` : ""}
          </DialogTitle>
          <DialogDescription>It&apos;s time for {due.length > 1 ? "these follow-ups" : "this follow-up"}.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
          {due.map(f => (
            <div key={f.id} className="rounded-lg border border-l-4 border-l-amber-500 p-3 space-y-2">
              <div>
                <p className="font-semibold text-[#1E2A4A]">
                  {f.kind === "fee" && <span className="text-amber-600">Fee collection · </span>}{f.enquiryName}
                </p>
                <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground mt-0.5">
                  <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> {formatDue(f)}</span>
                  {f.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" /> {f.phone}</span>}
                  {f.kind === "fee" && f.amount ? (
                    <span className="flex items-center gap-0.5 font-semibold text-red-600">
                      <IndianRupee className="h-3 w-3" />{f.amount.toLocaleString("en-IN")} due
                    </span>
                  ) : null}
                </div>
              </div>
              {f.note && <p className="text-sm text-slate-700 whitespace-pre-wrap bg-slate-50 rounded-md p-2">{f.note}</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="h-8 gap-1 bg-green-600 hover:bg-green-700" onClick={() => complete(f)}>
                  <Check className="h-3.5 w-3.5" /> Mark Completed
                </Button>
                <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => snooze(f)}>
                  <TimerReset className="h-3.5 w-3.5" /> Snooze 10 min
                </Button>
                <Button size="sm" variant="outline" className="h-8 gap-1"
                  onClick={() => setRescheduling(r => (r === f.id ? null : f.id))}>
                  <CalendarClock className="h-3.5 w-3.5" /> Reschedule
                </Button>
                {f.kind === "fee" ? (
                  <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => openPage(f, "/admin/fees/collect")}>
                    <IndianRupee className="h-3.5 w-3.5" /> Collect Fee
                  </Button>
                ) : f.enquiryId && (
                  <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => openPage(f, `/admin/leads/${f.enquiryId}`)}>
                    <ExternalLink className="h-3.5 w-3.5" /> Open Lead
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => ack([f])}>
                  Dismiss
                </Button>
              </div>
              {rescheduling === f.id && (
                <div className="rounded-md border bg-slate-50 p-3">
                  {/* The new time is a new reminder key, so it pops up again then. */}
                  <RescheduleForm
                    followUp={f}
                    onDone={() => { ack([f]); setRescheduling(null); }}
                    onCancel={() => setRescheduling(null)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
