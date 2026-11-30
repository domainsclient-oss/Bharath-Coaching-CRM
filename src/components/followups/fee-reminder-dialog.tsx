"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import {
  DEFAULT_TIME, localDateKey, removeFollowUp, setFeeReminder, type FollowUpDoc,
} from "@/lib/followUps";

export interface FeeReminderTarget {
  feeId: string;
  studentId?: string;
  studentName: string;
  className?: string;
  phone?: string;
  balance: number;
  /** The fee's due date, used as the default reminder date. */
  dueDate?: string;
}

interface Props {
  target: FeeReminderTarget | null;
  /** The reminder already set for this fee, if any. */
  existing?: FollowUpDoc | null;
  branchId: string;
  onClose: () => void;
}

const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Pick the date and time staff should collect a student's fee balance; the CRM pops up then. */
export function FeeReminderDialog({ target, existing, branchId, onClose }: Props) {
  const { user } = useAuth();
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState(DEFAULT_TIME);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    const today = localDateKey();
    const pending = existing && existing.status !== "completed" ? existing : null;
    setDueDate(pending?.dueDate ?? (target.dueDate && target.dueDate >= today ? target.dueDate : today));
    setDueTime(pending?.dueTime ?? DEFAULT_TIME);
    setNote(pending?.note ?? `Collect fee balance ${fmt(target.balance)} for ${target.studentName}${target.className ? ` (Class ${target.className})` : ""}.`);
  }, [target, existing]);

  const save = async () => {
    if (!target || !dueDate || !dueTime || !note.trim()) return;
    setSaving(true);
    try {
      await setFeeReminder({
        feeId: target.feeId, studentId: target.studentId, studentName: target.studentName,
        phone: target.phone, amount: target.balance,
        dueDate, dueTime, note: note.trim(),
        createdByName: user?.name ?? user?.email ?? "", branchId,
      });
      toast({ title: "Fee reminder set", description: `${target.studentName} — ${dueDate} at ${dueTime}` });
      onClose();
    } catch (err) {
      console.error("Fee reminder not saved:", err);
      toast({ title: "Could not save reminder", description: (err as any)?.code === "permission-denied" ? "You don't have permission to save reminders." : (err as any)?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setSaving(true);
    try {
      await removeFollowUp(existing);
      toast({ title: "Fee reminder removed" });
      onClose();
    } catch {
      toast({ title: "Could not remove reminder", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[#1E2A4A]">Fee Collection Reminder</DialogTitle>
          <DialogDescription>
            {target && <>{target.studentName}{target.className ? ` · Class ${target.className}` : ""} · Balance <span className="font-semibold text-red-600">{fmt(target.balance)}</span></>}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Reminder Date *</Label>
              <Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Time *</Label>
              <Input type="time" value={dueTime} onChange={e => setDueTime(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Notes *</Label>
            <Textarea rows={3} value={note} onChange={e => setNote(e.target.value)} />
          </div>
          <p className="text-[11px] text-muted-foreground">
            A reminder pops up in the CRM at this date and time, and appears in the dashboard&apos;s follow-ups.
          </p>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {existing && existing.status !== "completed" ? (
            <Button variant="ghost" className="text-red-600 hover:text-red-700" onClick={remove} disabled={saving}>
              Remove reminder
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={save} disabled={saving || !dueDate || !dueTime || !note.trim()} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Save Reminder
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
