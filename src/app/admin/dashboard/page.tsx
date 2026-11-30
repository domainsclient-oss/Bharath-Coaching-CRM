"use client";

/**
 * Admin dashboard, laid out as:
 *   1. KPI tiles — Total Students · Absentees Yesterday · Absentees Today ·
 *      This Month Enquiries · Staff Work Done
 *   2. This Week Leads Reminder | Fees Dues Alerts
 *   3. Lead Count (last 6 months) | Recent Enquiries
 *   4. Today's Attendance | Quick Actions
 *
 * Everything except fee alerts is live (onSnapshot). A discontinued student's
 * lead is never counted as an enquiry (see lib/discontinuedLeads).
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Users, UserX, CalendarX, PhoneCall, ClipboardList, BellRing, AlertCircle, ArrowRight,
  Plus, CreditCard, UserPlus, CalendarDays, ClipboardCheck, BarChart3, MapPin,
  UserRoundPlus, PhoneForwarded, Hourglass, Contact,
} from "lucide-react";
import { anyDateKey } from "@/components/reports/period-filter";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList } from "recharts";
import { SharedHeader } from "@/components/layout/shared-header";
import { sourceLabel } from "@/lib/leadSource";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { dashboardService, type FeeAlert } from "@/services/dashboardService";
import { useFollowUps, formatDue, stateOf, toMillis, localDateKey } from "@/lib/followUps";
import { isDiscontinuedLead } from "@/lib/discontinuedLeads";
import { WORK_LOGS, type WorkLogDoc } from "@/lib/workLogs";
import { TodayWorkCard } from "@/components/dashboard/today-work-card";
import { cn } from "@/lib/utils";
import { TeacherSetupNotice } from "@/components/staff/teacher-setup-notice";
import { AlumniReminder } from "@/components/dashboard/alumni-reminder";

interface AttendanceDoc { id: string; studentId: string; studentName?: string; className?: string; status: string; branchId: string }
interface StaffDoc { id: string; name: string; role?: string; status?: string; branchId: string }

const MONTHS = 6;

/** Monday 00:00 → Sunday 23:59 of the current week, as YYYY-MM-DD keys. */
function weekRange(now = new Date()) {
  const start = new Date(now);
  start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start: localDateKey(start), end: localDateKey(end) };
}

const yesterdayKey = () => { const d = new Date(); d.setDate(d.getDate() - 1); return localDateKey(d); };

export default function AdminDashboard() {
  const { user } = useAuth();
  const { currentBranch, branches } = useBranch();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";
  const isTeacher = user?.role === "teacher";

  const today = localDateKey();
  const yesterday = yesterdayKey();

  // ── Live data ─────────────────────────────────────────────────────────────
  const { data: students, loading: lStudents } = useFirestoreCollection<{ id: string; branchId: string }>(
    "students", currentBranch, { conditions: [{ field: "status", operator: "==", value: "Active" }] });
  const { data: attToday, loading: lAttToday } = useFirestoreCollection<AttendanceDoc>(
    "studentAttendance", currentBranch, { conditions: [{ field: "date", operator: "==", value: today }], orderByField: "date" });
  const { data: attYesterday, loading: lAttYest } = useFirestoreCollection<AttendanceDoc>(
    "studentAttendance", currentBranch, { conditions: [{ field: "date", operator: "==", value: yesterday }], orderByField: "date" });
  const { data: staff } = useFirestoreCollection<StaffDoc>("staff", currentBranch);
  const { data: workLogs, loading: lWork } = useFirestoreCollection<WorkLogDoc>(
    WORK_LOGS, currentBranch, { conditions: [{ field: "date", operator: "==", value: today }], orderByField: "date" });
  const { followUps, enquiries: allEnquiries, loading: lLeads } = useFollowUps(currentBranch);

  // Fee alerts come from a one-off query (as before).
  const [feeAlerts, setFeeAlerts] = useState<FeeAlert[] | null>(null);
  useEffect(() => {
    if (!currentBranch) return;
    setFeeAlerts(null);
    dashboardService.getFeeAlerts(currentBranch).then(setFeeAlerts);
  }, [currentBranch]);

  // ── Derived ───────────────────────────────────────────────────────────────
  // Real enquiries only — a discontinued student's lead is not a new enquiry.
  const enquiries = useMemo(() => allEnquiries.filter(e => !isDiscontinuedLead(e)), [allEnquiries]);

  const absentToday     = attToday.filter(a => a.status === "Absent");
  const absentYesterday = attYesterday.filter(a => a.status === "Absent");

  const monthPrefix = today.slice(0, 7);
  const monthEnquiries = useMemo(
    () => enquiries.filter(e => { const ms = toMillis(e.createdAt); return ms !== null && localDateKey(new Date(ms)).startsWith(monthPrefix); }).length,
    [enquiries, monthPrefix],
  );

  // ── Lead tiles (live: they update as leads and follow-ups change) ─────────
  // A lead's date is the enquiry date entered, else the day it was added (as on Leads).
  const leadDate = (e: { enquiryDate?: unknown; createdAt?: unknown }) => anyDateKey(e.enquiryDate) || anyDateKey(e.createdAt);
  const leadStats = useMemo(() => {
    const isOpen = (st?: string) => !["Admitted", "Not Interested"].includes(st ?? "");
    return {
      today: enquiries.filter(e => leadDate(e as never) === today).length,
      // Lead follow-ups due today and not done (fee reminders are not leads).
      followUpsToday: followUps.filter(f => f.kind !== "fee" && f.dueDate === today && stateOf(f) !== "completed").length,
      // Came in yesterday and still "New" — nobody has worked on them yet.
      untouchedYesterday: enquiries.filter(e => leadDate(e as never) === yesterday && (e.status || "New") === "New").length,
      total: enquiries.length,
      open: enquiries.filter(e => isOpen(e.status)).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enquiries, followUps, today, yesterday]);
  const leadTiles = [
    { label: "Today Leads", value: leadStats.today, sub: "New enquiries today", icon: UserRoundPlus,
      tone: "border-[#0D7C8F]", iconTone: "text-[#0D7C8F]", href: `/admin/leads?from=${today}&to=${today}` },
    { label: "Today Follow-ups", value: leadStats.followUpsToday, sub: "Calls due today", icon: PhoneForwarded,
      tone: "border-amber-500", iconTone: "text-amber-500", href: "/admin/leads/reminders" },
    { label: "Yesterday Untouched", value: leadStats.untouchedYesterday, sub: "Yesterday's leads still New", icon: Hourglass,
      tone: leadStats.untouchedYesterday ? "border-red-500" : "border-slate-300", iconTone: leadStats.untouchedYesterday ? "text-red-500" : "text-slate-400",
      href: `/admin/leads?from=${yesterday}&to=${yesterday}&status=New` },
    { label: "Total Leads", value: leadStats.total, sub: `${leadStats.open} open`, icon: Contact,
      tone: "border-[#1E2A4A]", iconTone: "text-[#1E2A4A]", href: "/admin/leads" },
  ];

  // Staff work done: active teachers who have logged work today.
  const teachers = useMemo(() => staff.filter(s => (s.status ?? "Active") === "Active" && s.role === "Teacher"), [staff]);
  const teachersDone = useMemo(() => {
    const logged = new Set(workLogs.map(l => l.staffId));
    return teachers.filter(t => logged.has(t.id));
  }, [teachers, workLogs]);
  const workPct = teachers.length ? Math.round((teachersDone.length / teachers.length) * 100) : 0;

  // Lead follow-ups due this week, plus any overdue ones still open.
  const week = weekRange();
  const weekReminders = useMemo(
    () => followUps.filter(f =>
      f.kind !== "fee" && !!f.enquiryId && f.status !== "completed" && f.dueDate <= week.end,
    ),
    [followUps, week.end],
  );

  // Lead count per month, oldest first.
  const leadChart = useMemo(() => {
    const now = new Date();
    const buckets = Array.from({ length: MONTHS }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1 - i), 1);
      return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, month: d.toLocaleString("en-IN", { month: "short" }), leads: 0 };
    });
    enquiries.forEach(e => {
      const ms = toMillis(e.createdAt);
      if (ms === null) return;
      const b = buckets.find(x => x.key === localDateKey(new Date(ms)).slice(0, 7));
      if (b) b.leads++;
    });
    return buckets;
  }, [enquiries]);

  const recentEnquiries = useMemo(
    () => [...enquiries].sort((a, b) => (toMillis(b.createdAt) ?? 0) - (toMillis(a.createdAt) ?? 0)).slice(0, 5),
    [enquiries],
  );

  const att = useMemo(() => {
    const count = (s: string) => attToday.filter(a => a.status === s).length;
    const present = count("Present"), absent = count("Absent"), halfDay = count("Half-Day"), leave = count("Leave");
    const total = attToday.length;
    return { present, absent, halfDay, leave, total, pct: total ? Math.round(((present + halfDay) / total) * 100) : 0 };
  }, [attToday]);

  // ── KPI tiles ─────────────────────────────────────────────────────────────
  const kpis = [
    { label: "Total Students", value: students.length, sub: "Active", icon: Users, tone: "border-[#0D7C8F]", iconTone: "text-[#0D7C8F]", href: "/admin/students", loading: lStudents },
    { label: "Absentees Yesterday", value: absentYesterday.length, sub: attYesterday.length ? `of ${attYesterday.length} marked` : "Not marked", icon: CalendarX, tone: "border-amber-500", iconTone: "text-amber-500", href: "/admin/attendance/reports", loading: lAttYest },
    { label: "Absentees Today", value: absentToday.length, sub: attToday.length ? `of ${attToday.length} marked` : "Not marked yet", icon: UserX, tone: "border-red-500", iconTone: "text-red-500", href: "/admin/attendance/students", loading: lAttToday },
    { label: "This Month Leads", value: monthEnquiries, sub: new Date().toLocaleString("en-IN", { month: "long", year: "numeric" }), icon: PhoneCall, tone: "border-[#1E2A4A]", iconTone: "text-[#1E2A4A]", href: "/admin/leads", loading: lLeads },
  ];

  const quickActions = [
    { label: "New Lead",       icon: Plus,           href: "/admin/leads/add" },
    { label: "Fee Collection", icon: CreditCard,     href: "/admin/fees/collect" },
    { label: "Add Student",    icon: UserPlus,       href: "/admin/students/add" },
    { label: "Exam Schedule",  icon: CalendarDays,   href: "/admin/examination" },
    { label: "Attendance",     icon: ClipboardCheck, href: "/admin/attendance" },
    { label: "Report",         icon: BarChart3,      href: "/admin/reports" },
  ];

  const sectionTitle = "text-lg font-bold text-[#1E2A4A] flex items-center gap-2";

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Dashboard" />

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
        {/* The branch name only matters once there is more than one branch. */}
        {branches.length > 1 && (
          <div className="flex items-center gap-3 bg-[#0D7C8F]/10 border border-[#0D7C8F]/20 p-4 rounded-xl">
            <MapPin className="text-[#0D7C8F] h-5 w-5" />
            <p className="text-sm font-medium text-[#1E2A4A]">
              Viewing: <span className="font-bold">{branches.find(b => b.id === currentBranch)?.name ?? currentBranch} Branch</span>
            </p>
          </div>
        )}

        {/* Class 12 → Alumni in the coming week */}
        <AlumniReminder />

        {/* ── 1. KPI tiles ─────────────────────────────────────────────────── */}
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {kpis.map(k => (
            <Link key={k.label} href={k.href}>
              <Card className={cn("border-none border-l-4 shadow-sm hover:shadow-md transition-all h-full", k.tone)}>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">{k.label}</CardTitle>
                  <k.icon className={cn("h-5 w-5", k.iconTone)} />
                </CardHeader>
                <CardContent>
                  {k.loading ? <Skeleton className="h-8 w-16" /> : <div className="text-2xl font-bold text-[#1E2A4A]">{k.value}</div>}
                  <p className="text-xs text-muted-foreground mt-1">{k.sub}</p>
                </CardContent>
              </Card>
            </Link>
          ))}

          {/* Staff work done — how many teachers have logged today's work */}
          <Link href="/admin/teaching-plans/work-done">
            <Card className="border-none border-l-4 border-green-600 shadow-sm hover:shadow-md transition-all h-full">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Staff Work Done</CardTitle>
                <ClipboardList className="h-5 w-5 text-green-600" />
              </CardHeader>
              <CardContent>
                {lWork ? <Skeleton className="h-8 w-16" /> : (
                  <div className="text-2xl font-bold text-[#1E2A4A]">
                    {teachersDone.length}<span className="text-base text-muted-foreground font-semibold"> / {teachers.length}</span>
                  </div>
                )}
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden mt-2">
                  <div className="h-full rounded-full bg-green-600 transition-all" style={{ width: `${workPct}%` }} />
                </div>
                <p className="text-xs text-muted-foreground mt-1">{workPct}% teachers completed today</p>
              </CardContent>
            </Card>
          </Link>
        </div>

        {/* ── Lead tiles ───────────────────────────────────────────────────── */}
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          {leadTiles.map(k => (
            <Link key={k.label} href={k.href}>
              <Card className={cn("border-none border-l-4 shadow-sm hover:shadow-md transition-all h-full", k.tone)}>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">{k.label}</CardTitle>
                  <k.icon className={cn("h-5 w-5", k.iconTone)} />
                </CardHeader>
                <CardContent>
                  {lLeads ? <Skeleton className="h-8 w-16" /> : <div className="text-2xl font-bold text-[#1E2A4A]">{k.value}</div>}
                  <p className="text-xs text-muted-foreground mt-1">{k.sub}</p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>

        {/* ── 2. Leads reminder | Fee dues ─────────────────────────────────── */}
        <div className="grid gap-6 md:grid-cols-2">
          {isAdmin && (
            <Card className="border-none shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className={sectionTitle}><BellRing className="h-5 w-5 text-[#0D7C8F]" /> This Week Leads Reminder</CardTitle>
                <Badge variant="outline">{weekReminders.length}</Badge>
              </CardHeader>
              <CardContent>
                {lLeads ? (
                  <div className="space-y-3">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
                ) : weekReminders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No lead follow-ups due this week.</p>
                ) : (
                  <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                    {weekReminders.map(f => {
                      const overdue = stateOf(f) === "overdue";
                      return (
                        <Link key={f.id} href={`/admin/leads/${f.enquiryId}`}
                          className={cn("flex items-center justify-between p-3 rounded-lg border-l-4 hover:bg-slate-50",
                            overdue ? "border-red-500 bg-red-50/50" : f.dueDate === today ? "border-amber-500 bg-amber-50/50" : "border-[#0D7C8F] bg-slate-50/50")}>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#1E2A4A] truncate">{f.enquiryName}</p>
                            {f.note && <p className="text-xs text-muted-foreground truncate">{f.note}</p>}
                          </div>
                          <span className={cn("text-xs font-semibold whitespace-nowrap ml-3", overdue ? "text-red-600" : "text-muted-foreground")}>
                            {overdue ? "Overdue · " : ""}{formatDue(f)}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
                <Button asChild variant="link" className="w-full text-xs text-[#0D7C8F] mt-2">
                  <Link href="/admin/leads/reminders">View All Reminders <ArrowRight className="ml-1 h-3 w-3" /></Link>
                </Button>
              </CardContent>
            </Card>
          )}

          <Card className={cn("border-none shadow-sm", !isAdmin && "md:col-span-2")}>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className={sectionTitle}><AlertCircle className="h-5 w-5 text-amber-500" /> Fees Dues Alerts</CardTitle>
            </CardHeader>
            <CardContent>
              {feeAlerts === null ? (
                <div className="space-y-3">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
              ) : feeAlerts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No pending fee dues.</p>
              ) : (
                <div className="space-y-2">
                  {feeAlerts.map(a => (
                    <div key={a.id} className={cn("flex items-center justify-between p-3 rounded-lg border-l-4",
                      a.overdue ? "border-red-500 bg-red-50/50" : "border-amber-500 bg-amber-50/50")}>
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-sm font-bold text-[#1E2A4A] truncate">{a.name}</p>
                        <p className="text-xs text-muted-foreground">
                          Class {a.class} • {a.overdue ? "Overdue since" : "Due"} {a.dueDate.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-red-600 whitespace-nowrap ml-3">₹{a.amount.toLocaleString("en-IN")}</span>
                    </div>
                  ))}
                </div>
              )}
              <Button asChild variant="link" className="w-full text-xs text-[#0D7C8F] mt-2">
                <Link href="/admin/fees/collect">View All Dues <ArrowRight className="ml-1 h-3 w-3" /></Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* ── 3. Lead count chart | Recent enquiries ───────────────────────── */}
        <div className="grid gap-6 md:grid-cols-2">
          <Card className="border-none shadow-sm">
            <CardHeader>
              <CardTitle className={sectionTitle}><BarChart3 className="h-5 w-5 text-[#0D7C8F]" /> Lead Count — Last 6 Months</CardTitle>
            </CardHeader>
            <CardContent className="h-[280px]">
              {lLeads ? <Skeleton className="h-full w-full" /> : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={leadChart} margin={{ top: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "#6B7280" }} />
                    <YAxis hide allowDecimals={false} />
                    <Tooltip cursor={{ fill: "#F1F5F9" }}
                      contentStyle={{ borderRadius: "8px", border: "none", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)" }}
                      formatter={(v: number) => [v, "Leads"]} />
                    <Bar dataKey="leads" fill="#0D7C8F" radius={[4, 4, 0, 0]} barSize={36}>
                      <LabelList dataKey="leads" position="top" style={{ fontSize: 11, fill: "#1E2A4A", fontWeight: 600 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader>
              <CardTitle className={sectionTitle}><PhoneCall className="h-5 w-5 text-[#0D7C8F]" /> Recent Leads</CardTitle>
            </CardHeader>
            <CardContent>
              {lLeads ? (
                <div className="space-y-3">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
              ) : recentEnquiries.length === 0 ? (
                <p className="text-sm text-muted-foreground">No leads yet.</p>
              ) : (
                <div className="space-y-3">
                  {recentEnquiries.map(e => {
                    const ms = toMillis(e.createdAt);
                    return (
                      <Link key={e.id} href={`/admin/leads/${e.id}`} className="flex items-center justify-between pb-3 border-b last:border-0 last:pb-0 hover:opacity-80">
                        <div className="flex gap-3 items-center min-w-0">
                          <div className="h-9 w-9 rounded-full bg-slate-100 flex items-center justify-center font-bold text-[#1E2A4A] shrink-0">
                            {e.name?.charAt(0) ?? "?"}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold truncate">{e.name}</p>
                            <div className="flex gap-2 items-center">
                              {e.source && (
                                <Badge variant="outline" className="text-[10px] py-0 px-1.5 h-4 bg-blue-50 text-blue-700 border-blue-200">{sourceLabel(e.source)}</Badge>
                              )}
                              {e.classInterested && <span className="text-[11px] text-muted-foreground">Class {e.classInterested}</span>}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0 ml-3">
                          <Badge className="text-[10px] bg-teal-600 hover:bg-teal-600">{e.status ?? "New"}</Badge>
                          {ms !== null && <p className="text-[10px] text-muted-foreground mt-1">{new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</p>}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
              <Button asChild variant="link" className="w-full text-xs text-[#0D7C8F] mt-2">
                <Link href="/admin/leads">View All Leads <ArrowRight className="ml-1 h-3 w-3" /></Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* ── 4. Today's attendance | Quick actions ────────────────────────── */}
        <div className="grid gap-6 md:grid-cols-2">
          <Card className="border-none shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className={sectionTitle}><ClipboardCheck className="h-5 w-5 text-[#0D7C8F]" /> Today&apos;s Attendance</CardTitle>
              {att.total > 0 && <span className="text-sm text-muted-foreground">{att.total} students marked</span>}
            </CardHeader>
            <CardContent>
              {lAttToday ? <Skeleton className="h-24 w-full" /> : att.total === 0 ? (
                <div className="text-sm text-muted-foreground space-y-2">
                  <p>No attendance marked for today yet.</p>
                  <Button asChild size="sm" variant="outline"><Link href="/admin/attendance/students">Mark Attendance</Link></Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-end justify-between">
                    <span className="text-3xl font-bold text-[#0D7C8F]">{att.pct}%</span>
                    <span className="text-xs text-muted-foreground">present</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-[#0D7C8F] transition-all" style={{ width: `${att.pct}%` }} />
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      { label: "Present",  value: att.present, tone: "text-green-600" },
                      { label: "Absent",   value: att.absent,  tone: "text-red-500" },
                      { label: "Half Day", value: att.halfDay, tone: "text-amber-500" },
                      { label: "Leave",    value: att.leave,   tone: "text-slate-500" },
                    ].map(s => (
                      <div key={s.label}>
                        <p className={cn("text-lg font-bold", s.tone)}>{s.value}</p>
                        <p className="text-xs text-muted-foreground">{s.label}</p>
                      </div>
                    ))}
                  </div>
                  {absentToday.length > 0 && (
                    <div className="border-t pt-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase mb-2">Absent today</p>
                      <div className="flex flex-wrap gap-1.5 max-h-[96px] overflow-y-auto">
                        {absentToday.map(a => (
                          <Link key={a.id} href={`/admin/students/${a.studentId}`}>
                            <Badge variant="outline" className="text-[11px] text-red-600 border-red-200 bg-red-50 hover:bg-red-100">
                              {a.studentName ?? "Student"}{a.className ? ` · ${a.className}` : ""}
                            </Badge>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader>
              <CardTitle className={sectionTitle}>Quick Actions</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 gap-4">
                {quickActions.map(a => (
                  <Link key={a.label} href={a.href}
                    className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl hover:bg-white hover:shadow-md border border-transparent hover:border-[#0D7C8F]/20 transition-all group">
                    <div className="h-10 w-10 rounded-lg bg-[#1E2A4A]/5 flex items-center justify-center text-[#1E2A4A] group-hover:bg-[#0D7C8F] group-hover:text-white transition-all">
                      <a.icon className="h-5 w-5" />
                    </div>
                    <span className="text-[11px] font-semibold text-center text-muted-foreground group-hover:text-[#1E2A4A]">{a.label}</span>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* A teacher still gets their own work log for today. */}
        {isTeacher && <TeacherSetupNotice />}
        {isTeacher && <TodayWorkCard />}
      </main>
    </div>
  );
}
