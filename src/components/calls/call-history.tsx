"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Loader2, Pencil, Phone, PhoneIncoming, PhoneOutgoing, Plus, Trash2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { deleteDocument, updateDocument } from "@/services/firestoreService";
import { cn } from "@/lib/utils";
import {
  CALL_LOGS, callAndLog, callMillis, dateKey, logCall, normalizePhone, timeLabel,
  type CallLogDoc, type CallTarget, type CallType,
} from "@/lib/callLogs";

interface Props {
  target: CallTarget;
  /** Numbers that belong to this record; the first is the one "Call" dials. */
  phones: (string | undefined)[];
  branchId: string;
}

interface FormState { type: CallType; date: string; time: string; duration: string; outcome: string }

const toTimeInput = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** Click-to-call plus every incoming and outgoing call for one lead or student. */
export function CallHistory({ target, phones, branchId }: Props) {
  const { user } = useAuth();
  const staffName = user?.name ?? user?.email ?? "";
  const numbers = useMemo(() => [...new Set(phones.filter(Boolean) as string[])], [phones]);
  const normalized = useMemo(() => new Set(numbers.map(normalizePhone).filter(Boolean)), [numbers]);

  const { data: logs, loading } = useFirestoreCollection<CallLogDoc>(CALL_LOGS, branchId);

  // Linked by id, or typed in on the Phone Log page with only a matching number.
  const calls = useMemo(() => logs
    .filter(c =>
      (target.enquiryId && c.enquiryId === target.enquiryId) ||
      (target.studentId && c.studentId === target.studentId) ||
      normalized.has(normalizePhone(c.number)))
    .sort((a, b) => callMillis(b) - callMillis(a)),
  [logs, target.enquiryId, target.studentId, normalized]);

  const incoming = calls.filter(c => c.type === "Incoming").length;

  // ── Log / edit dialog ────────────────────────────────────────────────────
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CallLogDoc | null>(null);
  const [form, setForm] = useState<FormState>({ type: "Incoming", date: "", time: "", duration: "", outcome: "" });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<CallLogDoc | null>(null);
  // After click-to-call, offer to add notes to the call that was just logged.
  const [justCalledId, setJustCalledId] = useState<string | null>(null);

  const openNew = (type: CallType) => {
    const now = new Date();
    setEditing(null);
    setForm({ type, date: dateKey(now), time: toTimeInput(now), duration: "", outcome: "" });
    setOpen(true);
  };

  const openEdit = (c: CallLogDoc) => {
    const when = new Date(callMillis(c));
    setEditing(c);
    setForm({ type: c.type, date: c.date, time: Number.isNaN(when.getTime()) ? "" : toTimeInput(when), duration: c.duration ?? "", outcome: c.outcome ?? "" });
    setOpen(true);
  };

  // The dialler takes the user away; when the logged call shows up, open it for notes.
  useEffect(() => {
    if (!justCalledId) return;
    const c = calls.find(x => x.id === justCalledId);
    if (c) { setJustCalledId(null); openEdit(c); }
  }, [justCalledId, calls]); // eslint-disable-line react-hooks/exhaustive-deps

  const dial = async (number: string) => {
    const id = await callAndLog({ target, number, staffName, branchId });
    if (id) setJustCalledId(id);
  };

  const save = async () => {
    if (!form.date || !form.time) return;
    setSaving(true);
    try {
      const when = new Date(`${form.date}T${form.time}:00`);
      if (editing) {
        await updateDocument(CALL_LOGS, editing.id, {
          type: form.type, date: form.date, time: timeLabel(when), at: when.toISOString(),
          duration: form.duration.trim(), outcome: form.outcome.trim(),
        });
        toast({ title: "Call updated" });
      } else {
        await logCall({
          target, number: numbers[0] ?? "", type: form.type, when,
          duration: form.duration.trim(), outcome: form.outcome.trim(), staffName, branchId,
        });
        toast({ title: `${form.type} call logged` });
      }
      setOpen(false);
    } catch {
      toast({ title: "Could not save call", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await deleteDocument(CALL_LOGS, deleting.id);
      toast({ title: "Call removed" });
    } catch {
      toast({ title: "Could not delete", variant: "destructive" });
    } finally {
      setDeleting(null);
    }
  };

  return (
    <Card className="border-none shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3 border-b">
        <div>
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Phone className="h-4 w-4 text-[#0D7C8F]" /> Call History
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            {incoming} incoming · {calls.length - incoming} outgoing
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {numbers.map(n => (
            <Button key={n} size="sm" onClick={() => dial(n)} className="gap-1.5 bg-green-600 hover:bg-green-700">
              <Phone className="h-3.5 w-3.5" /> Call {n}
            </Button>
          ))}
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => openNew("Incoming")}>
            <Plus className="h-3.5 w-3.5" /> Log Call
          </Button>
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        {loading ? (
          <Skeleton className="h-24 w-full" />
        ) : calls.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No calls yet. Use <span className="font-semibold">Call</span> to dial (logged as outgoing) or <span className="font-semibold">Log Call</span> to record an incoming call.
          </p>
        ) : (
          <div className="space-y-2">
            {calls.map(c => {
              const In = c.type === "Incoming";
              return (
                <div key={c.id} className="flex items-start gap-3 rounded-lg border bg-white p-3">
                  <div className={cn("h-8 w-8 rounded-full flex items-center justify-center flex-shrink-0",
                    In ? "bg-blue-100 text-blue-600" : "bg-green-100 text-green-600")}>
                    {In ? <PhoneIncoming className="h-4 w-4" /> : <PhoneOutgoing className="h-4 w-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Badge variant="outline" className={cn("text-[10px]", In ? "border-blue-200 text-blue-700" : "border-green-200 text-green-700")}>
                        {c.type}
                      </Badge>
                      <span className="text-xs font-semibold text-[#1E2A4A]">
                        {new Date(`${c.date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}, {c.time}
                      </span>
                      {c.duration && <span className="text-xs text-muted-foreground">· {c.duration}</span>}
                      <span className="text-xs text-muted-foreground">· {c.number}</span>
                      {c.staffName && <span className="text-xs text-muted-foreground">· by {c.staffName}</span>}
                    </div>
                    {c.outcome
                      ? <p className="text-sm text-slate-700 mt-1 whitespace-pre-wrap">{c.outcome}</p>
                      : <button onClick={() => openEdit(c)} className="text-xs text-[#0D7C8F] hover:underline mt-1">+ Add notes</button>}
                  </div>
                  <div className="flex flex-shrink-0">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(c)}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500 hover:text-red-600" onClick={() => setDeleting(c)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">{editing ? "Call Details" : "Log Call"} — {target.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="grid grid-cols-2 gap-2">
              {(["Incoming", "Outgoing"] as const).map(t => (
                <button key={t} onClick={() => setForm(f => ({ ...f, type: t }))}
                  className={cn("flex items-center justify-center gap-1.5 rounded-md border py-2 text-sm font-semibold",
                    form.type === t ? "border-[#0D7C8F] bg-[#0D7C8F]/10 text-[#0D7C8F]" : "text-muted-foreground")}>
                  {t === "Incoming" ? <PhoneIncoming className="h-4 w-4" /> : <PhoneOutgoing className="h-4 w-4" />} {t}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Time</Label>
                <Input type="time" value={form.time} onChange={e => setForm(f => ({ ...f, time: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Duration</Label>
                <Input value={form.duration} placeholder="e.g. 3m 20s" onChange={e => setForm(f => ({ ...f, duration: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea rows={3} value={form.outcome} placeholder="What was discussed, outcome, next step…"
                onChange={e => setForm(f => ({ ...f, outcome: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !form.date || !form.time} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={o => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this call?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && `${deleting.type} call on ${deleting.date} at ${deleting.time}. This cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
