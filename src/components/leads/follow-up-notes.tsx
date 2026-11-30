"use client";

/**
 * Follow-up Notes on a lead: a table of conversations — Date, Conversation,
 * Attend By, Status (Contacted / Interest / Demo Scheduled / Joined / Not Interest). A note can be edited
 * for 24 hours after it is added, then it is locked.
 *
 * Saved on the lead as `followUpNotes` (an array). Notes written before this
 * existed were one text field (`notes`); they are still shown underneath.
 */

import { useEffect, useMemo, useState } from "react";
import { Lock, Pencil, Plus, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { updateDocument } from "@/services/firestoreService";
import { localDateKey } from "@/lib/workLogs";
import { toast } from "@/hooks/use-toast";
import { LEAD_STATUS_OF_NOTE, latestStageNote } from "@/lib/leadStatus";
import { autoFollowUpFor, completeFollowUp, syncAutoFollowUp, toDateKey, DEFAULT_TIME, type EnquiryDoc } from "@/lib/followUps";

export const NOTE_STATUSES = ["Contacted", "Interest", "Demo Scheduled", "Joined", "Not Interest", "Not Reachable"] as const;
export type NoteStatus = typeof NOTE_STATUSES[number];

export interface FollowUpNote {
  id: string;
  /** YYYY-MM-DD — the follow-up date */
  date: string;
  conversation: string;
  attendedBy: string;
  status: NoteStatus;
  /** ISO time the note was added — editing closes 24 hours after this */
  createdAt: string;
  updatedAt?: string;
}

const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
const canEdit = (n: FollowUpNote, now = Date.now()) => now - new Date(n.createdAt).getTime() < EDIT_WINDOW_MS;

/** "5h 20m left to edit" */
function editTimeLeft(n: FollowUpNote, now = Date.now()) {
  const ms = EDIT_WINDOW_MS - (now - new Date(n.createdAt).getTime());
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m left to edit` : `${m}m left to edit`;
}

const STATUS_TONE: Record<NoteStatus, string> = {
  Contacted: "bg-blue-100 text-blue-700 border-blue-200",
  "Demo Scheduled": "bg-purple-100 text-purple-700 border-purple-200",
  Interest: "bg-amber-100 text-amber-700 border-amber-200",
  Joined: "bg-green-100 text-green-700 border-green-200",
  "Not Interest": "bg-red-100 text-red-700 border-red-200",
  "Not Reachable": "bg-slate-100 text-slate-700 border-slate-300",
};

const fmtDate = (d: string) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

const OTHER = "__other__";

/** Staff dropdown, with "Other…" to type any other name. */
function AttendByField({ value, names, onChange }: { value: string; names: string[]; onChange: (v: string) => void }) {
  const [typing, setTyping] = useState(false);
  // A saved name not on the staff list (e.g. typed earlier) opens as "Other…".
  const other = typing || (!!value && !names.includes(value));
  return (
    <div className="space-y-1.5">
      <Select value={other ? OTHER : value || undefined}
        onValueChange={v => { if (v === OTHER) { setTyping(true); onChange(""); } else { setTyping(false); onChange(v); } }}>
        <SelectTrigger><SelectValue placeholder="Select staff" /></SelectTrigger>
        <SelectContent>
          {names.map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}
          <SelectItem value={OTHER}>Other…</SelectItem>
        </SelectContent>
      </Select>
      {other && (
        <Input autoFocus placeholder="Type the name" value={value} onChange={e => onChange(e.target.value)} />
      )}
    </div>
  );
}

export function FollowUpNotes({ leadId, lead, leadStatus, notes, legacyNotes, onChange }: {
  leadId: string;
  /** The lead, for its follow-up reminder (date / time / name / phone) */
  lead?: EnquiryDoc;
  /** The lead's status now — Discontinued / Admitted leads aren't moved by a note */
  leadStatus?: string;
  notes: FollowUpNote[];
  /** The older single text field, shown underneath if present */
  legacyNotes?: string;
  onChange: (notes: FollowUpNote[], status?: string, followUp?: { date: string; time: string }) => void;
}) {
  const { user } = useAuth();
  const { currentBranch } = useBranch();
  // "Attend By" is picked from the staff list ("Other…" to type a name).
  const { data: staff } = useFirestoreCollection<{ id: string; name?: string; email?: string; status?: string }>("staff", currentBranch);
  const staffNames = useMemo(() => [...new Set(staff
    .filter(s => (s.status ?? "Active") === "Active" && s.name?.trim())
    .map(s => s.name!.trim()))].sort((a, b) => a.localeCompare(b)), [staff]);
  // Pre-filled with the signed-in person only when they are on the staff list —
  // never with a login email (an admin login may have no name).
  const me = useMemo(() => {
    const email = (user?.email ?? "").toLowerCase();
    const byEmail = email ? staff.find(s => (s.email ?? "").toLowerCase() === email)?.name?.trim() : undefined;
    if (byEmail) return byEmail;
    const name = (user?.name ?? "").trim();
    return name && !name.includes("@") && staffNames.includes(name) ? name : "";
  }, [user, staff, staffNames]);

  const blank = () => ({ date: localDateKey(), conversation: "", attendedBy: me, status: "Interest" as NoteStatus });
  // The next call, planned while logging this one (optional).
  const [next, setNext] = useState({ date: "", time: DEFAULT_TIME });
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<FollowUpNote | null>(null);
  const [editForm, setEditForm] = useState(blank);

  // Fill "Attend By" once the signed-in user has loaded.
  useEffect(() => { if (me) setForm(f => (f.attendedBy ? f : { ...f, attendedBy: me })); }, [me]);
  // Re-check the 24-hour window every minute so Edit buttons lock on time.
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);

  const sorted = useMemo(
    () => [...notes].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)),
    [notes],
  );

  /** Saves the notes, and moves the lead to the latest note's status (Kanban column). */
  const save = async (next: FollowUpNote[]) => {
    const fromNote = LEAD_STATUS_OF_NOTE[latestStageNote(next)?.status ?? ""];
    const status = fromNote && leadStatus !== "Discontinued" && leadStatus !== "Admitted" ? fromNote : undefined;
    await updateDocument("enquiries", leadId, { followUpNotes: next, ...(status ? { status } : {}) });
    onChange(next, status);
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.conversation.trim()) {
      toast({ variant: "destructive", title: "Conversation required", description: "Write what was discussed." });
      return;
    }
    setSaving(true);
    try {
      const note: FollowUpNote = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        date: form.date || localDateKey(),
        conversation: form.conversation.trim(),
        attendedBy: form.attendedBy.trim(),
        status: form.status,
        createdAt: new Date().toISOString(),
      };
      await save([...notes, note]);

      // This call is done: complete the lead's pending reminder, then book the next one if a date was given.
      let followUp: { date: string; time: string } | undefined;
      if (lead) {
        try {
          const oldDate = toDateKey(lead.followUpDate);
          const sameSlot = !!next.date && next.date === oldDate && (next.time || DEFAULT_TIME) === (lead.followUpTime || DEFAULT_TIME);
          if (oldDate && !sameSlot) {
            await completeFollowUp(autoFollowUpFor(lead));
            followUp = { date: "", time: "" };
          }
          if (next.date) {
            await updateDocument("enquiries", leadId, { followUpDate: next.date, followUpTime: next.time || DEFAULT_TIME });
            await syncAutoFollowUp({
              id: leadId, name: lead.name, enquiryNo: lead.enquiryNo, phone: lead.phone, branchId: lead.branchId,
              followUpDate: next.date, followUpTime: next.time || DEFAULT_TIME,
              followUpNote: note.conversation.slice(0, 120), createdByName: me,
            });
            followUp = { date: next.date, time: next.time || DEFAULT_TIME };
          }
        } catch (err) {
          console.error("[follow-up reminder]", err);
          toast({ variant: "destructive", title: "Note saved, reminder not updated", description: "Set the next follow-up on the Reminders page." });
        }
        if (followUp) onChange([...notes, note], undefined, followUp);
      }
      toast({
        title: "Follow-up note added",
        description: next.date ? `Next follow-up: ${fmtDate(next.date)}` : lead && !next.date ? "No next follow-up set." : undefined,
      });
      setForm({ ...blank(), attendedBy: form.attendedBy || me });
      setNext({ date: "", time: DEFAULT_TIME });
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not save the note." });
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (n: FollowUpNote) => {
    setEditing(n);
    setEditForm({ date: n.date, conversation: n.conversation, attendedBy: n.attendedBy, status: n.status });
  };

  const saveEdit = async () => {
    if (!editing) return;
    if (!canEdit(editing)) {
      toast({ variant: "destructive", title: "Editing closed", description: "Notes can only be edited within 24 hours of adding them." });
      setEditing(null);
      return;
    }
    if (!editForm.conversation.trim()) {
      toast({ variant: "destructive", title: "Conversation required" });
      return;
    }
    setSaving(true);
    try {
      await save(notes.map(n => n.id === editing.id ? {
        ...n, date: editForm.date, conversation: editForm.conversation.trim(),
        attendedBy: editForm.attendedBy.trim(), status: editForm.status, updatedAt: new Date().toISOString(),
      } : n));
      toast({ title: "Note updated" });
      setEditing(null);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not update the note." });
    } finally {
      setSaving(false);
    }
  };

  const fields = (f: ReturnType<typeof blank>, set: (f: ReturnType<typeof blank>) => void) => (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <Label className="text-xs">Date</Label>
          <Input type="date" value={f.date} onChange={e => set({ ...f, date: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Attend By</Label>
          <AttendByField value={f.attendedBy} names={staffNames} onChange={v => set({ ...f, attendedBy: v })} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Status</Label>
          <Select value={f.status} onValueChange={v => set({ ...f, status: v as NoteStatus })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{NOTE_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs">Conversation</Label>
        <Textarea rows={3} className="resize-none" placeholder="What was discussed with the student / parent…"
          value={f.conversation} onChange={e => set({ ...f, conversation: e.target.value })} />
      </div>
    </>
  );

  return (
    <div className="space-y-6">
      {/* Add */}
      <Card className="border-none shadow-sm">
        <CardContent className="p-6">
          <form onSubmit={add} className="space-y-4">
            <p className="text-xs font-bold uppercase text-muted-foreground">Add Follow-up Note</p>
            {fields(form, setForm)}
            {lead && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-lg border border-dashed border-[#0D7C8F]/30 bg-teal-50/30 p-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Next follow-up date</Label>
                  <Input type="date" min={localDateKey()} value={next.date} onChange={e => setNext(n => ({ ...n, date: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Time</Label>
                  <Input type="time" value={next.time} onChange={e => setNext(n => ({ ...n, time: e.target.value }))} disabled={!next.date} />
                </div>
                <p className="text-[11px] text-muted-foreground self-end pb-2">
                  {next.date
                    ? "A reminder is set for this date; the current one is marked done."
                    : "Leave empty if no more calls are needed — the current reminder is marked done."}
                </p>
              </div>
            )}
            <div className="flex justify-end">
              <Button type="submit" className="bg-[#0D7C8F] gap-2" disabled={saving || !form.conversation.trim()}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                {saving ? "Saving..." : "Add Note"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Table */}
      <Card className="border-none shadow-sm overflow-hidden">
        <CardContent className="p-0">
          <p className="text-xs font-bold text-muted-foreground uppercase px-4 pt-4 pb-2">Follow-up Notes ({notes.length})</p>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="whitespace-nowrap">Date</TableHead>
                  <TableHead className="min-w-[260px]">Conversation</TableHead>
                  <TableHead className="whitespace-nowrap">Attend By</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right w-[150px]"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center text-sm text-muted-foreground">No follow-up notes yet.</TableCell>
                  </TableRow>
                ) : sorted.map(n => {
                  const editable = canEdit(n, now);
                  return (
                    <TableRow key={n.id} className="align-top">
                      <TableCell className="text-sm whitespace-nowrap">{fmtDate(n.date)}</TableCell>
                      <TableCell className="text-sm whitespace-pre-line">
                        {n.conversation}
                        {n.updatedAt && <span className="block text-[10px] text-muted-foreground mt-1">(edited)</span>}
                      </TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{n.attendedBy || "—"}</TableCell>
                      <TableCell><Badge variant="outline" className={`text-xs ${STATUS_TONE[n.status] ?? ""}`}>{n.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {editable ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <Button variant="ghost" size="sm" className="h-7 gap-1 text-[#0D7C8F]" onClick={() => openEdit(n)}>
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </Button>
                            <span className="text-[10px] text-muted-foreground">{editTimeLeft(n, now)}</span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground" title="Notes can be edited for 24 hours after they are added">
                            <Lock className="h-3 w-3" /> Locked
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Notes written before the table existed */}
      {legacyNotes?.trim() && (
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-bold text-muted-foreground uppercase mb-3">Earlier Notes</p>
            <p className="text-sm text-slate-600 whitespace-pre-line leading-relaxed">{legacyNotes}</p>
          </CardContent>
        </Card>
      )}

      <Dialog open={!!editing} onOpenChange={v => { if (!v && !saving) setEditing(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Edit Follow-up Note</DialogTitle></DialogHeader>
          <div className="space-y-4">{fields(editForm, setEditForm)}</div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
            <Button className="bg-[#0D7C8F]" onClick={saveEdit} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
