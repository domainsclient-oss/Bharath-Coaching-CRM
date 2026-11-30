"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import {
  ChevronRight, History, Download, Search,
  LogIn, LogOut, Users, Clock, Wifi, List as ListIcon,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { BackToReports } from "@/components/reports/back-to-reports";
import { PeriodFilter, usePeriod } from "@/components/reports/period-filter";
import { BulkDeleteBar, ConfirmLogDelete, RowBox, RowDeleteButton, SelectAllBox, useLogDelete } from "@/components/reports/log-delete";

interface AuditLog {
  id: string;
  timestamp: string;
  user: string;
  role: string;
  action: string;
  module: string;
  details: string;
  severity: string;
  branchId: string;
}

const ROLE_FALLBACK_COLOR = "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-800";

const ROLE_COLOR: Record<string, string> = {
  super_admin: "bg-purple-100 text-purple-700 hover:bg-purple-200 hover:text-purple-800",
  admin:       "bg-blue-100 text-blue-700 hover:bg-blue-200 hover:text-blue-800",
  teacher:     "bg-teal-100 text-teal-700 hover:bg-teal-200 hover:text-teal-800",
  student:     "bg-green-100 text-green-700 hover:bg-green-200 hover:text-green-800",
};

function formatDuration(ms: number): string {
  if (ms < 0) return "—";
  const m = Math.floor(ms / 60000);
  if (m < 1)  return "< 1 min";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

function localDateStr(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function UserLogPage() {
  const { currentBranch } = useBranch();

  const { data: allLogs, loading } = useFirestoreCollection<AuditLog>(
    "auditLogs",
    null,
    { filterByBranch: false, orderByField: "createdAt", orderByDir: "desc" }
  );

  const today     = localDateStr(new Date());
  const weekStart = localDateStr(new Date(Date.now() - 6 * 86400000));

  const [search,   setSearch]   = useState("");
  const [roleF,    setRoleF]    = useState("All");
  const [actionF,  setActionF]  = useState("All");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo,   setDateTo]   = useState("");
  const [rangePreset, setRangePreset] = useState("all");

  // Apply preset
  const effectiveFrom = rangePreset === "today" ? today
    : rangePreset === "week"  ? weekStart
    : rangePreset === "custom" ? dateFrom
    : "";
  const effectiveTo = rangePreset === "custom" ? dateTo : "";

  /**
   * Only sign-in and sign-out events, and only one row per event.
   *
   * Every sign-in used to be written twice: once by the auth service under the
   * account's real name and role, and once by the auth context under its email
   * address with the role left as "unknown". That doubled every count here and
   * split each person into two users. The second write is gone, but the rows it
   * already left behind are not, and they are the only sign-in events that ever
   * carried an unknown role, so dropping those reads the history straight.
   */
  const loginLogs = useMemo(() =>
    allLogs.filter(l =>
      (l.action === "Login" || l.action === "Logout") && l.role !== "unknown"
    ),
    [allLogs]
  );

  const roles = useMemo(() =>
    ["All", ...Array.from(new Set(loginLogs.map(l => l.role).filter(Boolean))).sort()],
    [loginLogs]
  );

  // Year + Month filter (on the event / login time), combined with the date range above.
  const logDates = useMemo(() => loginLogs.map(l => l.timestamp), [loginLogs]);
  const period = usePeriod(logDates);

  // Local (IST) date of an event — slicing the ISO string gave the UTC date, so
  // logins before 5:30 am landed on the previous day.
  const localDay = (iso?: string) => {
    const d = iso ? new Date(iso) : null;
    return d && !isNaN(d.getTime())
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
  };

  const filtered = useMemo(() =>
    loginLogs.filter(l => {
      const ts = localDay(l.timestamp);
      return (
        (roleF   === "All" || l.role   === roleF)   &&
        (actionF === "All" || l.action === actionF) &&
        (!effectiveFrom || ts >= effectiveFrom) &&
        (!effectiveTo   || ts <= effectiveTo)   &&
        period.match(l.timestamp) &&
        (!search || l.user?.toLowerCase().includes(search.toLowerCase()))
      );
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loginLogs, roleF, actionF, effectiveFrom, effectiveTo, search, period.year, period.month]
  );

  // Session pairing: for each Login find the next Logout by same user
  const sessions = useMemo(() => {
    const byUser: Record<string, AuditLog[]> = {};
    loginLogs.forEach(l => {
      if (!byUser[l.user]) byUser[l.user] = [];
      byUser[l.user].push(l);
    });

    const result: Array<{
      user: string; role: string;
      loginAt: string; logoutAt: string | null; duration: number;
      loginId: string; logoutId: string | null;
    }> = [];

    Object.entries(byUser).forEach(([user, events]) => {
      const sorted = [...events].sort((a, b) => a.timestamp?.localeCompare(b.timestamp ?? "") ?? 0);
      for (let i = 0; i < sorted.length; i++) {
        if (sorted[i].action !== "Login") continue;
        const loginTime = sorted[i].timestamp;
        // Only a logout before this user's next login ends this session.
        const next = sorted[i + 1];
        const nextLogout = next && next.action === "Logout" ? next : undefined;
        const logoutTime = nextLogout?.timestamp ?? null;
        const duration = logoutTime
          ? new Date(logoutTime).getTime() - new Date(loginTime).getTime()
          : -1;
        result.push({ user, role: sorted[i].role, loginAt: loginTime, logoutAt: logoutTime, duration, loginId: sorted[i].id, logoutId: nextLogout?.id ?? null });
      }
    });

    return result.sort((a, b) => b.loginAt?.localeCompare(a.loginAt) ?? 0);
  }, [loginLogs]);

  /**
   * The four historical counts follow whatever the filters are showing, so
   * narrowing to today or to one role moves them together with the table below.
   * Signing in is a present-tense fact, so that one deliberately ignores the
   * filters and always reads the whole log.
   */
  const kpi = useMemo(() => {
    const uniqueUsers = new Set(filtered.map(l => l.user)).size;
    const logins      = filtered.filter(l => l.action === "Login").length;
    const logouts     = filtered.filter(l => l.action === "Logout").length;

    // Someone is signed in when the most recent thing they did was log in.
    // Subtracting logouts from logins counted every session ever left open, so
    // it climbed forever and could report more people than the academy has:
    // closing a tab ends a session without writing a Logout. Counting each
    // user once can never exceed the number of people on the system.
    const latestByUser = new Map<string, AuditLog>();
    loginLogs.forEach(l => {
      const seen = latestByUser.get(l.user);
      if (!seen || String(l.timestamp ?? "") > String(seen.timestamp ?? "")) {
        latestByUser.set(l.user, l);
      }
    });
    const activeNow = Array.from(latestByUser.values())
      .filter(l => l.action === "Login").length;

    return { total: filtered.length, uniqueUsers, logins, logouts, activeNow };
  }, [filtered, loginLogs]);

  // Long lists are paged; Export still downloads every filtered row.
  // Session History follows the role, search and date filters too (by login date).
  const shownSessions = useMemo(() => sessions.filter(x => {
    const day = localDay(x.loginAt);
    return (roleF === "All" || x.role === roleF) &&
      (!effectiveFrom || day >= effectiveFrom) && (!effectiveTo || day <= effectiveTo) &&
      period.match(x.loginAt) &&
      (!search || x.user?.toLowerCase().includes(search.toLowerCase()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [sessions, roleF, effectiveFrom, effectiveTo, search, period.year, period.month]);
  const sessionPage = usePaged(shownSessions);
  const eventPage = usePaged(filtered);

  // Delete (super admin only). A session row deletes its login and logout entries.
  const delSessions = useLogDelete("User Log — Session History");
  const delEvents = useLogDelete("User Log — Raw Events");
  type Session = (typeof sessions)[number];
  const sessionRow = (x: Session) => ({ key: x.loginId, ids: [x.loginId, ...(x.logoutId ? [x.logoutId] : [])] });
  const eventRow = (l: AuditLog) => ({ key: l.id, ids: [l.id] });
  const allSessionRows = useMemo(() => shownSessions.map(sessionRow), [shownSessions]);
  const allEventRows = useMemo(() => filtered.map(eventRow), [filtered]);

  // Which list the card shows. Ticked rows of the other list are cleared on switch.
  const [view, setView] = useState<"sessions" | "events">("sessions");
  const switchView = (v: "sessions" | "events") => {
    if (v === view) return;
    delSessions.clear(); delEvents.clear();
    setView(v);
  };

  const handleSessionExport = () => {
    const fmt = (t: string | null) => t ? new Date(t).toLocaleString("en-IN") : "—";
    const headers = ["#", "User", "Role", "Login Time", "Logout Time", "Duration", "Status"];
    const rows = shownSessions.map((x, i) => [
      i + 1, `"${x.user}"`, x.role, `"${fmt(x.loginAt)}"`, `"${fmt(x.logoutAt)}"`,
      x.duration >= 0 ? `"${formatDuration(x.duration)}"` : "—", x.logoutAt ? "Ended" : "Active",
    ]);
    const csv = [headers, ...rows].map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url; a.download = `user-log-sessions-${period.fileTag}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Sessions Exported", description: `${shownSessions.length} session${shownSessions.length !== 1 ? "s" : ""} exported.` });
  };

  const handleExport = () => {
    const headers = ["#", "Timestamp", "User", "Role", "Action", "Details"];
    const rows = filtered.map((l, i) => [
      i + 1,
      l.timestamp ? `"${new Date(l.timestamp).toLocaleString("en-IN")}"` : "—",
      `"${l.user}"`, l.role, l.action, `"${l.details ?? ""}"`,
    ]);
    const csv = [headers, ...rows].map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url; a.download = `user-log-events-${period.fileTag}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast({ title: "User Log Exported", description: `${filtered.length} events exported.` });
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="User Log" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">
        <BackToReports />

        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/reports" className="hover:text-[#0D7C8F]">Reports</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">User Log</span>
        </div>

        <h2 className="text-2xl font-bold text-[#1E2A4A]">User Activity Log</h2>

        {/* KPI cards */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { label: "Total Events",  value: kpi.total,       color: "text-[#1E2A4A]",  bg: "bg-blue-100",   icon: History  },
            { label: "Users",         value: kpi.uniqueUsers, color: "text-purple-600", bg: "bg-purple-100", icon: Users    },
            { label: "Logins",        value: kpi.logins,      color: "text-green-600",  bg: "bg-green-100",  icon: LogIn    },
            { label: "Logouts",       value: kpi.logouts,     color: "text-slate-600",  bg: "bg-slate-100",  icon: LogOut   },
            { label: "Active Now",    value: kpi.activeNow,   color: "text-teal-600",   bg: "bg-teal-100",   icon: Wifi     },
          ].map(c => {
            const Icon = c.icon;
            return (
              <Card key={c.label} className="border-none shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`h-10 w-10 rounded-full ${c.bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon className={`h-5 w-5 ${c.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    {loading
                      ? <Skeleton className="h-7 w-10 mt-0.5" />
                      : <p className={`text-2xl font-bold ${c.color}`}>{c.value}</p>
                    }
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Filters */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap gap-3 items-end">
              {/* Search */}
              <div className="relative min-w-[180px]">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  autoCapitalize="off"
                  placeholder="Search user..."
                  className="pl-8 h-9 text-sm"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>

              {/* Role */}
              <Select value={roleF} onValueChange={setRoleF}>
                <SelectTrigger className="w-36 h-9 text-sm"><SelectValue placeholder="All Roles" /></SelectTrigger>
                <SelectContent>
                  {roles.map(r => <SelectItem key={r} value={r}>{r === "All" ? "All Roles" : r}</SelectItem>)}
                </SelectContent>
              </Select>

              {/* Action */}
              <Select value={actionF} onValueChange={setActionF}>
                <SelectTrigger className="w-32 h-9 text-sm"><SelectValue placeholder="All Actions" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Actions</SelectItem>
                  <SelectItem value="Login">Login</SelectItem>
                  <SelectItem value="Logout">Logout</SelectItem>
                </SelectContent>
              </Select>

              {/* Date range preset */}
              <Select value={rangePreset} onValueChange={setRangePreset}>
                <SelectTrigger className="w-36 h-9 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="today">Today</SelectItem>
                  <SelectItem value="week">Last 7 Days</SelectItem>
                  <SelectItem value="custom">Custom Range</SelectItem>
                </SelectContent>
              </Select>

              {rangePreset === "custom" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">From</Label>
                    <Input type="date" className="h-9 text-sm w-36" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">To</Label>
                    <Input type="date" className="h-9 text-sm w-36" value={dateTo} onChange={e => setDateTo(e.target.value)} max={today} />
                  </div>
                </>
              )}

              {/* Year + Month */}
              <PeriodFilter period={period} className="h-9 text-sm" />
            </div>
          </CardContent>
        </Card>

        {/* Sessions / All Events — one card, two tabs */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b py-3 px-6 flex flex-row items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-lg bg-white p-1 shadow-sm border" role="tablist">
              {([
                { key: "sessions", label: "Sessions",   count: shownSessions.length, icon: Clock },
                { key: "events",   label: "All Events", count: filtered.length,      icon: ListIcon },
              ] as const).map(t => {
                const Icon = t.icon;
                const on = view === t.key;
                return (
                  <button key={t.key} type="button" role="tab" aria-selected={on}
                    onClick={() => switchView(t.key)}
                    className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                      on ? "bg-[#1E2A4A] text-white" : "text-[#1E2A4A] hover:bg-[#0D7C8F]/10")}>
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                    <span className={cn("rounded-full px-1.5 text-[10px]", on ? "bg-white/20" : "bg-slate-100 text-muted-foreground")}>{t.count}</span>
                  </button>
                );
              })}
            </div>
            <Button
              size="sm" className="h-8 bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-1.5"
              onClick={view === "sessions" ? handleSessionExport : handleExport}
              disabled={loading || (view === "sessions" ? shownSessions.length === 0 : filtered.length === 0)}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
          </CardHeader>
          {view === "sessions" ? (
            <>
              <BulkDeleteBar ctl={delSessions} filteredRows={allSessionRows} noun="session" />
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    {delSessions.allowed && <TableHead className="w-8"><SelectAllBox ctl={delSessions} rows={sessionPage.items.map(sessionRow)} /></TableHead>}
                    <TableHead>#</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Login Time</TableHead>
                    <TableHead>Logout Time</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Status</TableHead>
                    {delSessions.allowed && <TableHead className="w-10" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    [...Array(4)].map((_, i) => (
                      <TableRow key={i}>
                        {[...Array(delSessions.allowed ? 9 : 7)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                      </TableRow>
                    ))
                  ) : shownSessions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={delSessions.allowed ? 9 : 7} className="h-24 text-center text-muted-foreground text-sm">
                        No sessions recorded yet. Events are logged automatically on login and logout.
                      </TableCell>
                    </TableRow>
                  ) : sessionPage.items.map((s, i) => (
                    <TableRow key={s.loginId || sessionPage.start + i} className="hover:bg-slate-50/50">
                      {delSessions.allowed && <TableCell><RowBox ctl={delSessions} row={sessionRow(s)} /></TableCell>}
                      <TableCell className="text-xs text-muted-foreground">{sessionPage.start + i + 1}</TableCell>
                      <TableCell className="font-semibold text-sm text-[#1E2A4A]">{s.user}</TableCell>
                      <TableCell>
                        <Badge className={cn("text-[10px]", ROLE_COLOR[s.role] ?? ROLE_FALLBACK_COLOR)}>{s.role}</Badge>
                      </TableCell>
                      <TableCell className="text-xs font-mono whitespace-nowrap">
                        {s.loginAt ? new Date(s.loginAt).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "medium" }) : "—"}
                      </TableCell>
                      <TableCell className="text-xs font-mono whitespace-nowrap text-muted-foreground">
                        {s.logoutAt ? new Date(s.logoutAt).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "medium" }) : "—"}
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        {s.duration >= 0 ? formatDuration(s.duration) : "—"}
                      </TableCell>
                      <TableCell>
                        {s.logoutAt
                          ? <Badge className="bg-slate-100 text-slate-600 text-[10px] hover:bg-slate-100">Ended</Badge>
                          : <Badge className="bg-green-100 text-green-700 text-[10px] hover:bg-green-100">Active</Badge>
                        }
                      </TableCell>
                      {delSessions.allowed && <TableCell className="text-right"><RowDeleteButton ctl={delSessions} row={sessionRow(s)} label="this session (its login and logout entries)" /></TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
              <TablePager pager={sessionPage} label="sessions" />
            </>
          ) : (
            <>
              <BulkDeleteBar ctl={delEvents} filteredRows={allEventRows} noun="entry" />
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    {delEvents.allowed && <TableHead className="w-8"><SelectAllBox ctl={delEvents} rows={eventPage.items.map(eventRow)} /></TableHead>}
                    <TableHead>#</TableHead>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Details</TableHead>
                    {delEvents.allowed && <TableHead className="w-10" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    [...Array(5)].map((_, i) => (
                      <TableRow key={i}>
                        {[...Array(delEvents.allowed ? 8 : 6)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                      </TableRow>
                    ))
                  ) : filtered.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={delEvents.allowed ? 8 : 6} className="h-24 text-center text-muted-foreground text-sm">
                        No events match the current filters.
                      </TableCell>
                    </TableRow>
                  ) : eventPage.items.map((l, i) => (
                    <TableRow key={l.id} className="hover:bg-slate-50/50">
                      {delEvents.allowed && <TableCell><RowBox ctl={delEvents} row={eventRow(l)} /></TableCell>}
                      <TableCell className="text-xs text-muted-foreground">{eventPage.start + i + 1}</TableCell>
                      <TableCell className="text-xs font-mono whitespace-nowrap">
                        {l.timestamp ? new Date(l.timestamp).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "medium" }) : "—"}
                      </TableCell>
                      <TableCell className="font-semibold text-sm text-[#1E2A4A]">{l.user}</TableCell>
                      <TableCell>
                        <Badge className={cn("text-[10px]", ROLE_COLOR[l.role] ?? ROLE_FALLBACK_COLOR)}>{l.role}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge className={cn("text-[10px]", l.action === "Login"
                          ? "bg-green-100 text-green-700 hover:bg-green-200 hover:text-green-800"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-800")}>
                          {l.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{l.details ?? "—"}</TableCell>
                      {delEvents.allowed && <TableCell className="text-right"><RowDeleteButton ctl={delEvents} row={eventRow(l)} label="this entry" /></TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
              <TablePager pager={eventPage} label="events" />
            </>
          )}
        </Card>

      </main>
      <ConfirmLogDelete ctl={delSessions} />
      <ConfirmLogDelete ctl={delEvents} />
    </div>
  );
}
