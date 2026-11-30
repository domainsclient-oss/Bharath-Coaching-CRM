"use client";

/**
 * Pick a new date AND time for a follow-up. Used on the Follow-up Tasks page
 * and in the reminder popup. Saving moves the reminder (and the lead's Next
 * Follow-up Date / time), so the popup comes again at the new time.
 */

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { editFollowUp, formatDue, localDateKey, DEFAULT_TIME, type FollowUpDoc } from "@/lib/followUps";

const pad = (n: number) => String(n).padStart(2, "0");

/** One hour from now (rounded to 5 min) — a sensible time for "later today". */
function soonTime() {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  // Don't roll over to tomorrow's time on a late evening.
  return d.getDate() === new Date().getDate() ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "23:55";
}

export function RescheduleForm({ followUp, onDone, onCancel, saveLabel = "Save" }: {
  followUp: FollowUpDoc;
  saveLabel?: string;
  /** Called after the new date/time is saved */
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const today = localDateKey();
  const [date, setDate] = useState(today);
  const [time, setTime] = useState(soonTime);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!date || !time) return;
    if (new Date(`${date}T${time}:00`).getTime() <= Date.now()) {
      toast({ variant: "destructive", title: "Pick a later time", description: "The new date and time must be in the future." });
      return;
    }
    setSaving(true);
    try {
      await editFollowUp(followUp, { dueDate: date, dueTime: time || DEFAULT_TIME, note: followUp.note ?? "" });
      toast({ title: "Rescheduled", description: `${followUp.enquiryName} — ${formatDue({ dueDate: date, dueTime: time })}` });
      onDone?.();
    } catch (err) {
      console.error("Reschedule failed:", err);
      toast({ variant: "destructive", title: "Could not reschedule", description: "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Date</Label>
          <Input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} className="h-9" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Time</Label>
          <Input type="time" value={time} onChange={e => setTime(e.target.value)} className="h-9" />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        {onCancel && <Button size="sm" variant="ghost" className="h-8" onClick={onCancel} disabled={saving}>Cancel</Button>}
        <Button size="sm" className="h-8 bg-[#0D7C8F] gap-1" onClick={save} disabled={saving || !date || !time}>
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {saveLabel}
        </Button>
      </div>
    </div>
  );
}
