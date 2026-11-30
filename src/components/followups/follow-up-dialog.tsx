"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import {
  DEFAULT_TIME, createFollowUp, editFollowUp, localDateKey,
  type EnquiryDoc, type FollowUpDoc,
} from "@/lib/followUps";

const GENERAL = "__general__";
const CLOSED = ["Admitted", "Not Interested"];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Reminder to edit; omit to add a new one. */
  followUp?: FollowUpDoc | null;
  enquiries: EnquiryDoc[];
  branchId: string;
}

/** Add or edit a follow-up reminder: enquiry (optional), date, time and a note. */
export function FollowUpDialog({ open, onOpenChange, followUp, enquiries, branchId }: Props) {
  const { user } = useAuth();
  const editing = !!followUp;

  const [enquiryId, setEnquiryId] = useState(GENERAL);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState(localDateKey());
  const [dueTime, setDueTime] = useState(DEFAULT_TIME);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEnquiryId(followUp?.enquiryId ?? GENERAL);
    setTitle(followUp && !followUp.enquiryId ? followUp.enquiryName : "");
    setDueDate(followUp?.dueDate ?? localDateKey());
    setDueTime(followUp?.dueTime ?? DEFAULT_TIME);
    setNote(followUp?.note ?? "");
  }, [open, followUp]);

  const openEnquiries = useMemo(
    () => enquiries.filter(e => !CLOSED.includes(e.status ?? "")).sort((a, b) => a.name.localeCompare(b.name)),
    [enquiries],
  );
  const enquiry = enquiries.find(e => e.id === enquiryId);
  const isGeneral = enquiryId === GENERAL;
  const canSave = !!dueDate && !!dueTime && !!note.trim() && (!isGeneral || !!title.trim());

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      if (followUp) {
        await editFollowUp(followUp, { dueDate, dueTime, note: note.trim() });
        toast({ title: "Reminder updated" });
      } else {
        await createFollowUp({
          ...(enquiry ? { enquiryId: enquiry.id, enquiryNo: enquiry.enquiryNo ?? "", phone: enquiry.phone ?? "" } : {}),
          enquiryName: enquiry ? enquiry.name : title.trim(),
          dueDate, dueTime, note: note.trim(),
          auto: false,
          createdByName: user?.name ?? user?.email ?? "",
          branchId,
        });
        toast({ title: "Reminder added", description: `You'll get a popup on ${dueDate} at ${dueTime}.` });
      }
      onOpenChange(false);
    } catch (err) {
      console.error(err);
      toast({ title: "Could not save reminder", description: (err as any)?.code === "permission-denied" ? "You don't have permission to save reminders." : (err as any)?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[#1E2A4A]">{editing ? "Edit Follow-up Reminder" : "Add Follow-up Reminder"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label>Lead</Label>
            {editing ? (
              <div className="flex h-10 items-center rounded-md border bg-slate-50 px-3 text-sm font-medium">
                {followUp!.enquiryName}{followUp!.enquiryNo ? ` · ${followUp!.enquiryNo}` : ""}
              </div>
            ) : (
              <Select value={enquiryId} onValueChange={setEnquiryId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={GENERAL}>General reminder (no lead)</SelectItem>
                  {openEnquiries.map(e => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}{e.classInterested ? ` · Class ${e.classInterested}` : ""}{e.phone ? ` · ${e.phone}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {!editing && isGeneral && (
            <div className="space-y-1.5">
              <Label>Title *</Label>
              <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Call back school principal" />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Date *</Label>
              <Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Time *</Label>
              <Input type="time" value={dueTime} onChange={e => setDueTime(e.target.value)} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Description / Notes *</Label>
            <Textarea
              rows={3}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="e.g. Parent asked to call after 10 AM to confirm demo class for Maths."
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={!canSave || saving} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {editing ? "Update" : "Add Reminder"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
