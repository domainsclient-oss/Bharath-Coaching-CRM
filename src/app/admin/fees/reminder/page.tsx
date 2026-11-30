"use client";

import { useState, useMemo } from "react";
import { anyDateKey } from "@/components/reports/period-filter";
import Link from "next/link";
import {
  ChevronRight, MessageSquare, Phone, Send, CheckCircle2,
  Bell, Filter, IndianRupee, Loader2, RotateCcw, AlarmClock, Search, ExternalLink, Check,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { updateDocument } from "@/services/firestoreService";
import { FeeReminderDialog, type FeeReminderTarget } from "@/components/followups/fee-reminder-dialog";
import { formatDue, stateOf, useFollowUps, type FollowUpDoc } from "@/lib/followUps";
import { DEFAULT_TEMPLATES, reminderFeeName, studentWaNumber } from "@/lib/feeReminder";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { studentStatus } from "@/lib/studentStatus";
import { normalizeRollNo } from "@/lib/studentAuth";
import { CLASSES, classNumberOf } from "@/config/academics";
import { FEE_FOR } from "@/lib/studentFees";
import { feeBalance, linkFees } from "@/lib/feeStudents";

interface FeeDoc {
  id: string;
  feeFor?: string;
  description?: string;
  studentName?: string;
  name?: string;
  class?: string;
  billNo?: string;
  totalFee: number;
  amountPaid: number;
  balance: number;
  status: string;
  dueDate?: string;
  branchId: string;
  studentId?: string;
  /** Day (YYYY-MM-DD) a reminder was last sent; null once cleared with "Send Again". */
  reminderSentOn?: string | null;
}

interface StudentDoc {
  id: string;
  name?: string;
  class?: string;
  status?: string;
  rollNo?: string;
  whatsapp?: string;
  phone?: string;
  fatherMobile?: string;
  motherMobile?: string;
}


function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const fmt = (n: number) => `₹${(n ?? 0).toLocaleString("en-IN")}`;

export default function FeesReminderPage() {
  const { currentBranch } = useBranch();
  const { data: rawFees, loading: feesLoading } = useFirestoreCollection<FeeDoc>(
    "fees",
    currentBranch,
    { orderByField: "createdAt", orderByDir: "desc" }
  );
  // Due dates as "YYYY-MM-DD" — some older / sample records hold a database timestamp.
  const allFees = useMemo(() => rawFees.map(r => ({ ...r, dueDate: anyDateKey(r.dueDate) || undefined })), [rawFees]);

  const [channel,     setChannel]     = useState<"whatsapp" | "sms">("whatsapp");
  const [filterType,  setFilterType]  = useState("all");
  const [template,    setTemplate]    = useState("default");
  const [selected,    setSelected]    = useState<Set<string>>(new Set());
  const [message,     setMessage]     = useState(DEFAULT_TEMPLATES.default);
  const [sending,     setSending]     = useState(false);
  // Narrow the list; "Select All" then picks everyone that matches (all pages).
  const [search,        setSearch]        = useState("");
  const [classFilter,   setClassFilter]   = useState("all");
  const [feeForFilter,  setFeeForFilter]  = useState("all");
  const [studentFilter, setStudentFilter] = useState("all");
  // WhatsApp: one chat per click (browsers block several pop-ups at once).
  const [queue,  setQueue]  = useState<string[] | null>(null);
  const [opened, setOpened] = useState<Set<string>>(new Set());

  // Parent's WhatsApp number per student, from the student record the fee
  // belongs to: WhatsApp number first, then the primary phone, then parents.
  const { data: allStudents, loading: studentsLoading } = useFirestoreCollection<StudentDoc>("students", currentBranch);
  // Wait for both, so a removed student's fee never flashes up before the student list arrives.
  const loading = feesLoading || studentsLoading;
  const phoneByStudent = useMemo(() => {
    const map = new Map<string, string>();
    allStudents.forEach(s => {
      const num = studentWaNumber(s);
      if (num) map.set(s.id, num);
    });
    return map;
  }, [allStudents]);

  const today = localToday();

  // Collection reminders (date + time staff should collect the balance), one per fee record.
  const { followUps } = useFollowUps(currentBranch);
  const reminderByFee = useMemo(() => {
    const map = new Map<string, FollowUpDoc>();
    followUps.forEach(f => { if (f.kind === "fee" && f.feeId) map.set(f.feeId, f); });
    return map;
  }, [followUps]);
  const [reminderFor, setReminderFor] = useState<FeeReminderTarget | null>(null);


  // Fees of students on the All Students list only (Active, Discontinued, Alumni) —
  // never a removed student's; same rule as every fee page (lib/feeStudents).
  // Worked out live: balance from total and paid, the student's current name,
  // class and status.
  const linkedFees = useMemo(() => linkFees(allFees, allStudents)
    .map(({ fee: r, student: st }) => {
      return {
        ...r,
        balance: feeBalance(r),
        isOverdue: !!(r.dueDate && r.dueDate < today),
        studentId: st.id,
        displayName: st.name || r.studentName || r.name || "—",
        class: st.class || r.class,
        rollNo: st.rollNo ?? "",
        studentState: studentStatus(st.status),
        waPhone: phoneByStudent.get(st.id) ?? "",
      };
    })
    , [allFees, allStudents, today, phoneByStudent]);
  const dueRecords = useMemo(() => linkedFees.filter(r => r.balance > 0), [linkedFees]);

  // Sent today, as saved on the fee record (so it survives a reload) — existing students only.
  const sent = useMemo(
    () => new Set(linkedFees.filter(r => r.reminderSentOn === today).map(r => r.id)),
    [linkedFees, today],
  );

  // Search + Class / Fee For / Student filters (the Overdue / Upcoming buttons apply on top).
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qRoll = normalizeRollNo(q);
    return dueRecords.filter(r =>
      (!q || r.displayName.toLowerCase().includes(q) || (r.billNo ?? "").toLowerCase().includes(q)
        || (!!qRoll && normalizeRollNo(r.rollNo).includes(qRoll))) &&
      (classFilter === "all" || classNumberOf(r.class) === classFilter) &&
      (feeForFilter === "all" || (r.feeFor ?? "") === feeForFilter) &&
      (studentFilter === "all" || r.studentState === studentFilter));
  }, [dueRecords, search, classFilter, feeForFilter, studentFilter]);

  const pendingRecords = useMemo(() => {
    if (filterType === "overdue")  return matching.filter(r => r.isOverdue);
    if (filterType === "upcoming") return matching.filter(r => !r.isOverdue);
    return matching;
  }, [matching, filterType]);
  const page = usePaged(pendingRecords, 25);

  // A changed filter starts a fresh selection, so a bulk send only reaches what is shown.
  const narrow = <T,>(set: (v: T) => void) => (v: T) => { set(v); setSelected(new Set()); };

  const handleTemplateChange = (val: string) => {
    setTemplate(val);
    setMessage(DEFAULT_TEMPLATES[val] ?? DEFAULT_TEMPLATES.default);
  };

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    const eligible = pendingRecords.filter(r => !sent.has(r.id));
    if (selected.size === eligible.length && eligible.length > 0) {
      setSelected(new Set());
    } else {
      setSelected(new Set(eligible.map(r => r.id)));
    }
  };

  const handleSend = async () => {
    if (selected.size === 0) {
      toast({ title: "No students selected", description: "Select at least one student.", variant: "destructive" });
      return;
    }
    const ids = Array.from(selected);

    // WhatsApp: a list to open one chat per click — each is marked Sent as it opens.
    if (channel === "whatsapp") {
      setOpened(new Set());
      setQueue(ids.filter(id => pendingRecords.some(x => x.id === id)));
      return;
    }

    setSending(true);
    try {
      await Promise.all(ids.map(id => updateDocument("fees", id, { reminderSentOn: today })));
      // No SMS service is connected to the app yet, so nothing is sent from here:
      // the students are only marked as reminded (e.g. after texting from a phone).
      toast({
        title: `Marked ${ids.length} as reminded`,
        description: "SMS sending isn't connected yet, so no SMS went out from here. Send it from your phone, or use WhatsApp.",
      });
      setSelected(new Set());
    } catch {
      toast({ title: "Could not save reminder status", description: "Please try again.", variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const messageFor = (r: (typeof pendingRecords)[number]) => message
    .replace("{feeFor}",  reminderFeeName(r))
    .replace("{name}",    r.displayName)
    .replace("{balance}", (r.balance ?? 0).toLocaleString("en-IN"))
    .replace("{class}",   r.class ?? "")
    .replace("{dueDate}", r.dueDate ?? "");
  const queueRows = useMemo(
    () => (queue ?? []).map(id => dueRecords.find(r => r.id === id)).filter((r): r is (typeof dueRecords)[number] => !!r),
    [queue, dueRecords]);
  const nextUp = queueRows.find(r => !opened.has(r.id)) ?? null;
  const openChat = async (r: (typeof dueRecords)[number]) => {
    // Straight to the parent's chat when the student has a number on file;
    // otherwise WhatsApp asks which contact to send to.
    window.open(`https://wa.me/${r.waPhone}?text=${encodeURIComponent(messageFor(r))}`, "_blank");
    setOpened(prev => new Set(prev).add(r.id));
    try { await updateDocument("fees", r.id, { reminderSentOn: today }); }
    catch { toast({ title: "Could not save the Sent mark", description: r.displayName, variant: "destructive" }); }
  };
  const closeQueue = () => {
    const n = opened.size;
    setQueue(null);
    if (n > 0) {
      toast({ title: "Reminders opened in WhatsApp", description: `${n} chat${n > 1 ? "s" : ""} opened. If one wasn't sent, use "Send Again" on that student.` });
      setSelected(prev => { const next = new Set(prev); opened.forEach(id => next.delete(id)); return next; });
    }
  };

  // Opening WhatsApp doesn't mean the message went out, so a Sent mark can be
  // cleared: the student becomes selectable again for another send.
  const unmarkSent = async (id: string) => {
    try {
      await updateDocument("fees", id, { reminderSentOn: null });
    } catch {
      toast({ title: "Could not clear the Sent mark", description: "Please try again.", variant: "destructive" });
    }
  };

  const overdueCount  = useMemo(() => matching.filter(r => r.isOverdue).length, [matching]);
  const totalBalance  = useMemo(() => pendingRecords.reduce((s, r) => s + (r.balance ?? 0), 0), [pendingRecords]);
  const eligibleCount = pendingRecords.filter(r => !sent.has(r.id)).length;

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Fees Reminder" />
      {currentBranch && (
        <FeeReminderDialog
          target={reminderFor}
          existing={reminderFor ? reminderByFee.get(reminderFor.feeId) ?? null : null}
          branchId={currentBranch}
          onClose={() => setReminderFor(null)}
        />
      )}
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/fees/collect" className="hover:text-[#0D7C8F]">Fees</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Fees Reminder</span>
        </div>

        <h2 className="text-2xl font-bold text-[#1E2A4A]">Fees Reminder</h2>

        {/* Summary pills */}
        <div className="flex flex-wrap gap-3">
          <div className="bg-white rounded-lg border shadow-sm px-4 py-2 flex items-center gap-2">
            <IndianRupee className="h-4 w-4 text-red-500" />
            <div>
              <p className="text-xs text-muted-foreground">Total Outstanding</p>
              <p className="text-sm font-bold text-red-600">{fmt(totalBalance)}</p>
            </div>
          </div>
          <div className="bg-white rounded-lg border shadow-sm px-4 py-2 flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-500" />
            <div>
              <p className="text-xs text-muted-foreground">Overdue</p>
              <p className="text-sm font-bold text-amber-600">{overdueCount}</p>
            </div>
          </div>
          <div className="bg-white rounded-lg border shadow-sm px-4 py-2 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-green-500" />
            <div>
              <p className="text-xs text-muted-foreground">Reminders Sent</p>
              <p className="text-sm font-bold text-green-600">{sent.size} today</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Left — student list */}
          <div className="lg:col-span-2 space-y-4">
            {/* Filter bar */}
            <Card className="border-none shadow-sm">
              <CardContent className="p-4 flex flex-wrap gap-3 items-center">
                <Filter className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                {[
                  { value: "all",      label: `All Dues (${matching.length})` },
                  { value: "overdue",  label: `Overdue (${overdueCount})` },
                  { value: "upcoming", label: `Upcoming (${matching.filter(r => !r.isOverdue).length})` },
                ].map(opt => (
                  <Button
                    key={opt.value}
                    variant={filterType === opt.value ? "default" : "outline"}
                    size="sm"
                    className={filterType === opt.value ? "bg-[#1E2A4A]" : ""}
                    onClick={() => { setFilterType(opt.value); setSelected(new Set()); }}
                  >
                    {opt.label}
                  </Button>
                ))}
              </CardContent>
              {/* Search + filters — Select All below then takes everyone who matches */}
              <CardContent className="px-4 pb-4 pt-0 flex flex-wrap gap-2 items-center">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input autoCapitalize="off" className="pl-9 h-9" placeholder="Search name, bill no, roll no..."
                    value={search} onChange={e => narrow(setSearch)(e.target.value)} />
                </div>
                <Select value={classFilter} onValueChange={narrow(setClassFilter)}>
                  <SelectTrigger className="h-9 w-[130px]" aria-label="Class"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Classes</SelectItem>
                    {CLASSES.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={feeForFilter} onValueChange={narrow(setFeeForFilter)}>
                  <SelectTrigger className="h-9 w-[150px]" aria-label="Fee for"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Fees</SelectItem>
                    {FEE_FOR.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={studentFilter} onValueChange={narrow(setStudentFilter)}>
                  <SelectTrigger className="h-9 w-[150px]" aria-label="Student"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Students</SelectItem>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Discontinued">Discontinued</SelectItem>
                    <SelectItem value="Alumni">Alumni</SelectItem>
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>

            {/* Table */}
            <Card className="border-none shadow-sm overflow-hidden">
              <CardHeader className="bg-slate-50 border-b py-3 px-6 flex flex-row items-center justify-between">
                <div className="flex items-center gap-3">
                  <Checkbox
                    checked={selected.size === eligibleCount && eligibleCount > 0}
                    onCheckedChange={toggleAll}
                  />
                  <CardTitle className="text-sm font-semibold">
                    {selected.size > 0
                      ? `${selected.size} selected${page.totalPages > 1 ? " (all pages)" : ""}`
                      : `Select All (${eligibleCount})`}
                  </CardTitle>
                </div>
                {selected.size > 0 && (
                  <Badge className="bg-[#0D7C8F] text-white">{selected.size} to send</Badge>
                )}
              </CardHeader>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="w-10"></TableHead>
                      <TableHead>Student</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                      <TableHead>Due Date</TableHead>
                      <TableHead className="text-center">Status</TableHead>
                      <TableHead className="text-center">Collection Reminder</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="h-32 text-center">
                          <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ) : pendingRecords.length > 0 ? page.items.map(r => (
                      <TableRow
                        key={r.id}
                        className={`hover:bg-slate-50/50 ${selected.has(r.id) ? "bg-blue-50/50" : ""} ${r.isOverdue ? "bg-red-50/30" : ""}`}
                      >
                        <TableCell>
                          <Checkbox
                            checked={selected.has(r.id)}
                            onCheckedChange={() => toggleSelect(r.id)}
                            disabled={sent.has(r.id)}
                          />
                        </TableCell>
                        <TableCell>
                          <p className="font-semibold text-sm text-[#1E2A4A]">
                            {r.displayName}
                            {r.studentState !== "Active" && (
                              <Badge className={`ml-1.5 text-[10px] ${r.studentState === "Alumni" ? "bg-purple-100 text-purple-700 hover:bg-purple-100" : "bg-slate-200 text-slate-700 hover:bg-slate-200"}`}>{r.studentState}</Badge>
                            )}
                          </p>
                          {r.billNo && <p className="text-xs text-muted-foreground font-mono">{r.billNo}</p>}
                          {channel === "whatsapp" && !r.waPhone && (
                            <p className="text-[11px] text-amber-600">No phone on file — pick the contact in WhatsApp</p>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          {r.class ? `Class ${r.class}` : "—"}
                        </TableCell>
                        <TableCell className="text-right font-bold text-red-600">
                          {fmt(r.balance)}
                        </TableCell>
                        <TableCell className={`text-xs ${r.isOverdue ? "text-red-600 font-semibold" : "text-muted-foreground"}`}>
                          {r.dueDate ?? "—"}
                        </TableCell>
                        <TableCell className="text-center">
                          {sent.has(r.id)
                            ? (
                              <div className="flex flex-col items-center gap-1">
                                <Badge className="bg-green-100 text-green-700 hover:bg-green-100 gap-1 text-xs"><CheckCircle2 className="h-3 w-3" /> Sent</Badge>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 px-2 text-[11px] text-[#0D7C8F] gap-1"
                                  onClick={() => unmarkSent(r.id)}
                                  title="Not actually sent? Clear the Sent mark and select the student again."
                                >
                                  <RotateCcw className="h-3 w-3" /> Send Again
                                </Button>
                              </div>
                            )
                            : (
                              <div className="flex flex-col items-center gap-1">
                                {r.isOverdue
                                  ? <Badge className="bg-red-100 text-red-700 hover:bg-red-100 text-xs">Overdue</Badge>
                                  : <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 text-xs">Pending</Badge>}
                                {r.reminderSentOn && (
                                  <span className="text-[10px] text-muted-foreground">Last reminded {r.reminderSentOn}</span>
                                )}
                              </div>
                            )
                          }
                        </TableCell>
                        <TableCell className="text-center">
                          {(() => {
                            const rem = reminderByFee.get(r.id);
                            const state = rem ? stateOf(rem) : null;
                            const open = () => setReminderFor({
                              feeId: r.id, studentId: r.studentId, studentName: r.displayName,
                              className: r.class, phone: r.waPhone ? r.waPhone.slice(-10) : "", balance: r.balance, dueDate: r.dueDate,
                            });
                            return rem && state !== "completed" ? (
                              <button onClick={open} title="Edit reminder"
                                className={`inline-flex flex-col items-center rounded-md px-2 py-1 text-[11px] hover:bg-slate-100 ${state === "overdue" ? "text-red-600" : "text-[#0D7C8F]"}`}>
                                <span className="flex items-center gap-1 font-semibold"><AlarmClock className="h-3 w-3" /> {formatDue(rem)}</span>
                                {state === "overdue" && <span className="text-[10px]">Overdue</span>}
                              </button>
                            ) : (
                              <Button variant="outline" size="sm" className="h-7 px-2 text-[11px] gap-1" onClick={open}>
                                <AlarmClock className="h-3 w-3" /> Set Reminder
                              </Button>
                            );
                          })()}
                        </TableCell>
                      </TableRow>
                    )) : (
                      <TableRow>
                        <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                          <div className="flex flex-col items-center gap-2">
                            <Bell className="h-8 w-8 opacity-20" />
                            <p>{dueRecords.length === 0 ? "No pending fee records." : "No students match these filters."}</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <TablePager pager={page} label="students" />
            </Card>
          </div>

          {/* Right — compose panel */}
          <div className="space-y-4">
            <Card className="border-none shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#0D7C8F]" /> Compose Reminder
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">

                <div className="space-y-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Send Via</Label>
                  <div className="flex gap-2">
                    <Button
                      variant={channel === "whatsapp" ? "default" : "outline"}
                      className={`flex-1 gap-2 ${channel === "whatsapp" ? "bg-green-600 hover:bg-green-700" : ""}`}
                      onClick={() => setChannel("whatsapp")}
                    >
                      <MessageSquare className="h-4 w-4" /> WhatsApp
                    </Button>
                    <Button
                      variant={channel === "sms" ? "default" : "outline"}
                      className={`flex-1 gap-2 ${channel === "sms" ? "bg-[#1E2A4A]" : ""}`}
                      onClick={() => setChannel("sms")}
                    >
                      <Phone className="h-4 w-4" /> SMS
                    </Button>
                  </div>
                  {channel === "sms" && (
                    <p className="text-[11px] text-amber-700">SMS isn't connected yet — this only marks students as reminded. Use WhatsApp to send from here.</p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Template</Label>
                  <Select value={template} onValueChange={handleTemplateChange}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">Default Reminder</SelectItem>
                      <SelectItem value="overdue">Overdue Notice</SelectItem>
                      <SelectItem value="final">Final Notice</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Message</Label>
                  <Textarea
                    className="text-xs h-36 resize-none"
                    value={message}
                    onChange={e => setMessage(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Variables: {"{name}"} {"{feeFor}"} {"{balance}"} {"{class}"} {"{dueDate}"}
                  </p>
                </div>

                <Button
                  className="w-full gap-2 bg-[#0D7C8F] hover:bg-[#1E2A4A]"
                  onClick={handleSend}
                  disabled={selected.size === 0 || sending}
                >
                  <Send className="h-4 w-4" />
                  Send to {selected.size > 0 ? `${selected.size} student${selected.size > 1 ? "s" : ""}` : "selected"}
                </Button>

                <div className="border rounded-lg p-3 space-y-2 bg-slate-50">
                  <p className="text-xs font-bold text-muted-foreground uppercase">Summary</p>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Total pending</span>
                    <span className="font-semibold">{pendingRecords.length} students</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Overdue</span>
                    <span className="font-semibold text-red-600">{overdueCount}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Reminders sent</span>
                    <span className="font-semibold text-green-600">{sent.size} today</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Selected</span>
                    <span className="font-semibold text-[#0D7C8F]">{selected.size}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* WhatsApp: one chat per click */}
        <Dialog open={!!queue} onOpenChange={v => { if (!v) closeQueue(); }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Send Reminders on WhatsApp</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Each click opens WhatsApp with the message ready — press send there. {opened.size} of {queueRows.length} opened.
            </p>
            {nextUp && (
              <div className="rounded-lg border border-green-200 bg-green-50 p-3">
                <p className="text-xs font-semibold text-green-800 mb-1">Next: {nextUp.displayName}{nextUp.waPhone ? ` (${nextUp.waPhone})` : " — no phone, pick the contact in WhatsApp"}</p>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">{messageFor(nextUp)}</p>
              </div>
            )}
            <div className="max-h-56 overflow-y-auto divide-y rounded-md border text-sm">
              {queueRows.map(r => (
                <div key={r.id} className="flex items-center gap-2 px-3 py-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{r.displayName}</p>
                    <p className="text-xs text-muted-foreground">{fmt(r.balance)} due{r.waPhone ? ` · ${r.waPhone}` : " · no phone"}</p>
                  </div>
                  {opened.has(r.id)
                    ? <span className="flex items-center gap-1 text-xs text-green-700"><Check className="h-3 w-3" /> Opened</span>
                    : <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => openChat(r)}><ExternalLink className="mr-1 h-3 w-3" /> Open</Button>}
                </div>
              ))}
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={closeQueue}>{nextUp ? "Stop" : "Done"}</Button>
              {nextUp && (
                <Button className="bg-green-600 hover:bg-green-700 gap-2" onClick={() => openChat(nextUp)}>
                  <MessageSquare className="h-4 w-4" /> Open next ({nextUp.displayName})
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
