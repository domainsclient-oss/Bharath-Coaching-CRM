"use client";

import { useState } from "react";
import { PlusCircle, PhoneIncoming, PhoneOutgoing, Phone, Trash2, UserPlus } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SharedHeader } from "@/components/layout/shared-header";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, deleteDocument } from "@/services/firestoreService";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { Label } from "@/components/ui/label";
import { CLASSES, classNumberOf } from "@/config/academics";
import { BOARDS } from "@/config/boards";
import { normalizePhone } from "@/lib/callLogs";

interface LeadDoc   { id: string; name: string; enquiryNo?: string; phone?: string; classInterested?: string; board?: string; branchId: string; }
interface CallLogDoc {
  id: string;
  date: string;
  time: string;
  name: string;
  number: string;
  type: "Incoming" | "Outgoing";
  duration?: string;
  outcome: string;
  class?: string;
  board?: string;
  enquiryId?: string;
  branchId: string;
}

const PhoneLogPage = () => {
  const { currentBranch } = useBranch();
  const { data: allLeads } = useFirestoreCollection<LeadDoc>("enquiries", currentBranch);
  const { data: logs }     = useFirestoreCollection<CallLogDoc>("callLogs", currentBranch);
  const [toRemove, setToRemove] = useState<CallLogDoc | null>(null);
  const [removing, setRemoving] = useState(false);

  // The list updates by itself (live listener), so the row just disappears.
  const removeLog = async () => {
    if (!toRemove) return;
    setRemoving(true);
    try {
      await deleteDocument("callLogs", toRemove.id);
      toast({ title: "Call removed" });
      setToRemove(null);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not remove the call." });
    } finally {
      setRemoving(false);
    }
  };

  const [number,        setNumber]        = useState("");
  const [type,          setType]          = useState<"Incoming" | "Outgoing">("Incoming");
  const [duration,      setDuration]      = useState("");
  const [outcome,       setOutcome]       = useState("");
  const [cls,           setCls]           = useState("");
  const [board,         setBoard]         = useState("");
  const [saving,        setSaving]        = useState(false);
  const [errors,        setErrors]        = useState<{ number?: boolean; outcome?: boolean }>({});

  // The lead with this phone number, if any — the call is linked to it, and its
  // class / board fill in (anything already chosen is kept).
  const leadFor = (n: string) => {
    const key = normalizePhone(n);
    return key ? allLeads.find(l => normalizePhone(l.phone) === key) : undefined;
  };
  const changeNumber = (v: string) => {
    setNumber(v);
    setErrors(p => ({ ...p, number: false }));
    const lead = leadFor(v);
    if (lead) {
      if (!cls && lead.classInterested) setCls(classNumberOf(lead.classInterested));
      if (!board && lead.board) setBoard(lead.board);
    }
  };
  const matchedLead = leadFor(number);

  const handleLogCall = async () => {
    const newErrors = {
      number:  !number.trim(),
      outcome: !outcome.trim(),
    };
    setErrors(newErrors);
    if (newErrors.number || newErrors.outcome) return;
    const lead = leadFor(number);

    setSaving(true);
    try {
      const now = new Date();
      await addDocument("callLogs", {
        date:      `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`,
        time:      now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        name:      lead?.name ?? "",
        number:    number.trim(),
        type,
        duration:  duration.trim(),
        outcome:   outcome.trim(),
        class:     cls,
        board,
        enquiryId: lead?.id ?? "",
        branchId:  currentBranch,
      });
      toast({ title: "Call logged successfully" });
      setNumber(""); setType("Incoming");
      setDuration(""); setOutcome(""); setCls(""); setBoard(""); setErrors({});
    } catch {
      toast({ title: "Error", description: "Failed to save call log.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // Sort logs newest first
  const sortedLogs = [...logs].sort((a, b) => {
    const da = new Date(`${a.date}T${a.time}`).getTime();
    const db = new Date(`${b.date}T${b.time}`).getTime();
    return db - da;
  });

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Phone Call Log" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        {/* Log form */}
        <Card>
          <CardHeader>
            <CardTitle>Log a New Call</CardTitle>
            <CardDescription>Quickly add a record of a phone call with a lead or parent.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1">
                <Label className="text-xs">Phone Number *</Label>
                <PhoneInput
                  placeholder="10-digit number"
                  value={number}
                  onChange={changeNumber}
                  className={errors.number ? "border-red-500 focus-visible:ring-red-400" : ""}
                />
                {errors.number && <p className="text-xs text-red-500">Phone number is required</p>}
                {matchedLead
                  ? <p className="text-[11px] text-[#0D7C8F]">Lead: {matchedLead.name} — this call will show in their Calls tab</p>
                  : normalizePhone(number).length === 10 && <p className="text-[11px] text-amber-600">No lead has this number — the call is saved here only</p>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Class</Label>
                  <Select value={cls} onValueChange={setCls}>
                    <SelectTrigger><SelectValue placeholder="Class" /></SelectTrigger>
                    <SelectContent>{CLASSES.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Board</Label>
                  <Select value={board} onValueChange={setBoard}>
                    <SelectTrigger><SelectValue placeholder="Board" /></SelectTrigger>
                    <SelectContent>{BOARDS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Call Type</Label>
                <Select value={type} onValueChange={(v: "Incoming" | "Outgoing") => setType(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Incoming">Incoming</SelectItem>
                    <SelectItem value="Outgoing">Outgoing</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Duration</Label>
                <Input placeholder="e.g. 5m 10s" value={duration} onChange={e => setDuration(e.target.value)} />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <Label className="text-xs">Outcome *</Label>
                <Input
                  placeholder="What happened on the call, e.g. Interested, will visit Saturday"
                  value={outcome}
                  onChange={e => { setOutcome(e.target.value); setErrors(p => ({ ...p, outcome: false })); }}
                  className={errors.outcome ? "border-red-500 focus-visible:ring-red-400" : ""}
                />
                {errors.outcome && <p className="text-xs text-red-500">Outcome is required</p>}
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={handleLogCall} disabled={saving} className="w-full sm:w-auto">
                <PlusCircle className="mr-2 h-4 w-4" />
                {saving ? "Saving…" : "Log Call"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Call History */}
        <Card>
          <CardHeader>
            <CardTitle>Call History</CardTitle>
            <CardDescription>
              {sortedLogs.length} call{sortedLogs.length !== 1 ? "s" : ""} logged.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date &amp; Time</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Board</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead>Lead</TableHead>
                  <TableHead className="w-[70px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedLogs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <Phone className="h-8 w-8 opacity-20" />
                        <p>No call logs yet. Log your first call above.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedLogs.map(log => (
                    <TableRow key={log.id}>
                      <TableCell>
                        <div className="font-medium text-sm">{log.date}</div>
                        <div className="text-xs text-muted-foreground">{log.time}</div>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">{log.number}</TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{log.class ? `Class ${log.class}` : "—"}</TableCell>
                      <TableCell className="text-sm">{log.board || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={log.type === "Incoming" ? "default" : "secondary"} className="gap-1">
                          {log.type === "Incoming"
                            ? <PhoneIncoming className="h-3 w-3" />
                            : <PhoneOutgoing className="h-3 w-3" />}
                          {log.type}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">{log.duration || "—"}</TableCell>
                      <TableCell className="text-sm max-w-[200px] truncate">{log.outcome}</TableCell>
                      <TableCell>
                        {/* Linked when saved, or found now by phone — a lead added
                            after the call still shows here. */}
                        {(() => {
                          const lead = (log.enquiryId && allLeads.find(l => l.id === log.enquiryId)) || leadFor(log.number);
                          return lead ? (
                            <Button variant="link" className="p-0 h-auto text-[#0D7C8F] text-sm" asChild>
                              <Link href={`/admin/leads/${lead.id}`}>{lead.name || "View lead"}</Link>
                            </Button>
                          ) : null;
                        })() ?? (
                          <div className="flex flex-col items-start gap-1">
                            {log.name && <span className="text-sm">{log.name}</span>}
                            <Button variant="outline" size="sm" className="h-7 gap-1 text-xs text-[#0D7C8F] border-[#0D7C8F]/40" asChild
                              title="No lead has this phone number — add one with this call's details">
                              <Link href={`/admin/leads/add?${new URLSearchParams({
                                fromCall: log.id, phone: log.number ?? "", class: log.class ?? "",
                                board: log.board ?? "", name: log.name ?? "",
                              })}`}>
                                <UserPlus className="h-3.5 w-3.5" /> Create Lead
                              </Link>
                            </Button>
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50"
                          title="Remove this call" onClick={() => setToRemove(log)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            </div>
          </CardContent>
        </Card>
      </main>

      <AlertDialog open={!!toRemove} onOpenChange={v => { if (!v && !removing) setToRemove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this call?</AlertDialogTitle>
            <AlertDialogDescription>
              {toRemove && <>{toRemove.type} call · {toRemove.number || "no number"} · {toRemove.date} {toRemove.time}<br /></>}
              It will be removed from the call history and from the lead&apos;s page. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" disabled={removing}
              onClick={e => { e.preventDefault(); removeLog(); }}>
              {removing ? "Removing..." : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default PhoneLogPage;
