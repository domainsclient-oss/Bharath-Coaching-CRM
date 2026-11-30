"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlarmClock, Check, Clock, Pencil, Phone, Plus, RotateCcw, UserPlus,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { useBranch } from "@/context/BranchContext";
import { cn } from "@/lib/utils";
import {
  completeFollowUp, formatDue, localDateKey, reopenFollowUp, stateOf, toMillis, useFollowUps,
  type FollowUpDoc, type FollowUpState,
} from "@/lib/followUps";
import { FollowUpDialog } from "@/components/followups/follow-up-dialog";
import { isDiscontinuedLead } from "@/lib/discontinuedLeads";

const TABS: { key: FollowUpState; label: string; tone: string }[] = [
  { key: "overdue",   label: "Overdue",   tone: "bg-red-100 text-red-700" },
  { key: "pending",   label: "Pending",   tone: "bg-amber-100 text-amber-700" },
  { key: "completed", label: "Completed", tone: "bg-green-100 text-green-700" },
];

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

/** Dashboard: today's new enquiries next to pending / overdue / completed follow-ups. */
export function TodayLeadsCard() {
  const { currentBranch } = useBranch();
  const { followUps, enquiries, loading } = useFollowUps(currentBranch);

  // Re-check every 30 s so a reminder turns "overdue" without a refresh.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const [tab, setTab] = useState<FollowUpState>("pending");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FollowUpDoc | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const today = localDateKey(new Date(now));

  const todaysEnquiries = useMemo(
    () => enquiries
      // A discontinued student's lead is not a new enquiry.
      .filter(e => !isDiscontinuedLead(e))
      .map(e => ({ e, at: toMillis(e.createdAt) }))
      .filter(({ at }) => at !== null && localDateKey(new Date(at)) === today)
      .sort((a, b) => b.at! - a.at!),
    [enquiries, today],
  );

  const grouped = useMemo(() => {
    const g: Record<FollowUpState, FollowUpDoc[]> = { overdue: [], pending: [], completed: [] };
    followUps.forEach(f => g[stateOf(f, now)].push(f));
    g.overdue.reverse(); // most recently missed first
    g.completed.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
    g.completed = g.completed.slice(0, 20);
    return g;
  }, [followUps, now]);

  const dueToday = followUps.filter(f => f.dueDate === today && f.status !== "completed").length;

  const act = async (f: FollowUpDoc, fn: (f: FollowUpDoc) => Promise<void>, msg: string) => {
    setBusyId(f.id);
    try {
      await fn(f);
      toast({ title: msg, description: f.enquiryName });
    } catch (err) {
      console.error("Reminder not updated:", err);
      toast({ title: "Could not update reminder", description: (err as any)?.code === "permission-denied" ? "You don't have permission to save reminders." : (err as any)?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const openAdd = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = (f: FollowUpDoc) => { setEditing(f); setDialogOpen(true); };

  return (
    <Card className="border-none shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-lg font-bold text-[#1E2A4A] flex items-center gap-2">
          <AlarmClock className="h-5 w-5 text-[#0D7C8F]" />
          Today&apos;s Leads &amp; Follow-ups
        </CardTitle>
        <div className="flex items-center gap-2">
          <Badge variant="outline">{todaysEnquiries.length} new today</Badge>
          <Badge variant="outline">{dueToday} follow-ups due today</Badge>
          <Button size="sm" onClick={openAdd} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 gap-1.5">
            <Plus className="h-4 w-4" /> Add Reminder
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-48 w-full" /><Skeleton className="h-48 w-full" />
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-5">
            {/* Today's enquiries */}
            <div className="lg:col-span-2 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[#1E2A4A] flex items-center gap-1.5">
                  <UserPlus className="h-4 w-4 text-[#0D7C8F]" /> New Leads Today
                </h4>
                <Link href="/admin/leads/add" className="text-xs text-[#0D7C8F] hover:underline">+ New lead</Link>
              </div>
              {todaysEnquiries.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed p-4 text-center">No new leads today.</p>
              ) : (
                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {todaysEnquiries.map(({ e, at }) => (
                    <Link key={e.id} href={`/admin/leads/${e.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg border p-3 hover:border-[#0D7C8F]/40 hover:bg-slate-50 transition-colors">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1E2A4A] truncate">{e.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {[e.classInterested && `Class ${e.classInterested}`, e.source, e.phone].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-xs font-semibold text-[#1E2A4A]">{fmtTime(at!)}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {new Date(at!).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Follow-ups */}
            <div className="lg:col-span-3 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {TABS.map(t => (
                  <button key={t.key} onClick={() => setTab(t.key)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                      tab === t.key ? "border-[#0D7C8F] bg-[#0D7C8F]/10 text-[#0D7C8F]" : "text-muted-foreground hover:bg-slate-50",
                    )}>
                    {t.label}
                    <span className={cn("rounded-full px-1.5 text-[10px]", t.tone)}>{grouped[t.key].length}</span>
                  </button>
                ))}
              </div>

              {grouped[tab].length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed p-4 text-center">
                  {tab === "overdue" ? "Nothing overdue." : tab === "pending" ? "No pending follow-ups." : "No completed follow-ups yet."}
                </p>
              ) : (
                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {grouped[tab].map(f => (
                    <div key={f.id} className={cn(
                      "rounded-lg border border-l-4 p-3",
                      tab === "overdue" ? "border-l-red-500" : tab === "pending" ? "border-l-amber-500" : "border-l-green-500",
                    )}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          {f.enquiryId || f.studentId ? (
                            <Link href={f.studentId ? `/admin/students/${f.studentId}` : `/admin/leads/${f.enquiryId}`} className="text-sm font-semibold text-[#1E2A4A] hover:text-[#0D7C8F]">
                              {f.enquiryName}
                            </Link>
                          ) : (
                            <p className="text-sm font-semibold text-[#1E2A4A]">{f.enquiryName}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground mt-0.5">
                            <span className={cn("flex items-center gap-1", tab === "overdue" && "text-red-600 font-semibold")}>
                              <Clock className="h-3 w-3" /> {formatDue(f)}
                            </span>
                            {f.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" /> {f.phone}</span>}
                            {f.kind === "fee" ? (
                              <Badge className="text-[9px] h-4 px-1 bg-amber-100 text-amber-800 hover:bg-amber-100">
                                Fee{f.amount ? ` ₹${f.amount.toLocaleString("en-IN")}` : ""}
                              </Badge>
                            ) : !f.enquiryId && <Badge variant="secondary" className="text-[9px] h-4 px-1">General</Badge>}
                          </div>
                        </div>
                        <div className="flex flex-shrink-0">
                          {tab !== "completed" ? (
                            <>
                              <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit" onClick={() => openEdit(f)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-green-600 hover:text-green-700 hover:bg-green-50"
                                title="Mark completed" disabled={busyId === f.id}
                                onClick={() => act(f, completeFollowUp, "Follow-up completed")}>
                                <Check className="h-4 w-4" />
                              </Button>
                            </>
                          ) : (
                            <Button variant="ghost" size="icon" className="h-7 w-7" title="Reopen" disabled={busyId === f.id}
                              onClick={() => act(f, reopenFollowUp, "Follow-up reopened")}>
                              <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                      {f.note && <p className="text-xs text-slate-600 mt-1.5 whitespace-pre-wrap">{f.note}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>

      {currentBranch && (
        <FollowUpDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          followUp={editing}
          enquiries={enquiries}
          branchId={currentBranch}
        />
      )}
    </Card>
  );
}
