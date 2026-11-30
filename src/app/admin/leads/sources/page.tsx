"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Users, TrendingUp, ArrowRight, Filter, X } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { sourceLabel } from "@/lib/leadSource";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LEAD_STATUSES, LeadSource, SOURCE_COLORS } from "@/data/leadsData";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { toDateKey, localDateKey } from "@/lib/followUps";
import { BOARDS } from "@/config/boards";
import { CLASSES, MODES, classLabel, classNumberOf } from "@/config/academics";
import { ACADEMIC_YEAR_START_MONTH } from "@/config/academicYear";

interface LeadDoc {
  id: string;
  source?: string;
  status?: string;
  classInterested?: string;
  board?: string;
  mode?: string;
  assignedTo?: string;
  enquiryDate?: string;
  createdAt?: unknown;
}

const ALL = "All";
const PERIODS = [
  { value: "all",          label: "All time" },
  { value: "this-month",   label: "This month" },
  { value: "last-month",   label: "Last month" },
  { value: "last-3",       label: "Last 3 months" },
  { value: "academic",     label: "This academic year" },
  { value: "this-year",    label: "This calendar year" },
  { value: "custom",       label: "Custom dates" },
] as const;
type Period = typeof PERIODS[number]["value"];

/** [from, to] date keys (inclusive) for a period; empty strings mean open-ended. */
function periodRange(period: Period, from: string, to: string): [string, string] {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const key = (d: Date) => localDateKey(d);
  switch (period) {
    case "this-month": return [key(new Date(y, m, 1)), key(now)];
    case "last-month": return [key(new Date(y, m - 1, 1)), key(new Date(y, m, 0))];
    case "last-3":     return [key(new Date(y, m - 2, 1)), key(now)];
    case "academic": {
      const startYear = m + 1 >= ACADEMIC_YEAR_START_MONTH ? y : y - 1;
      return [key(new Date(startYear, ACADEMIC_YEAR_START_MONTH - 1, 1)), key(now)];
    }
    case "this-year":  return [key(new Date(y, 0, 1)), key(now)];
    case "custom":     return [from, to];
    default:           return ["", ""];
  }
}

const CLOSED = ["Admitted", "Not Interested", "Discontinued"];
/** Status filter value for every lead still being worked on. */
const OPEN = "__open__";

// slug <-> source mapping (single source of truth)
export const SOURCE_SLUGS: Record<string, LeadSource> = {
  "walk-in": "Walk-in",
  "phone-call": "Phone Call",
  "whatsapp": "WhatsApp Enquiry",
  "social-media": "Social Media",
  "student-referral": "Student Referral",
  "school-reference": "School Reference",
  "banner-sunpack": "Banner / Sunpack",
  "pamphlet": "Pamphlet",
  "google-seo": "Google (SEO)",
  "website": "Website",
  "old-students": "Old Students",
  "meta-ads": "Meta Ads",
};

const SOURCE_ICONS: Record<string, string> = {
  "Walk-in": "🚶",
  "Phone Call": "📞",
  "WhatsApp Enquiry": "💬",
  "Social Media": "📱",
  "Student Referral": "👥",
  "School Reference": "🏫",
  "Banner / Sunpack": "🪧",
  "Pamphlet": "📄",
  "Google (SEO)": "🔍",
  "Website": "🌐",
  "Old Students": "🎓",
  "Meta Ads": "📣",
};

export default function LeadSourcesOverviewPage() {
  const { currentBranch } = useBranch();

  const { data: allLeads, loading } = useFirestoreCollection<LeadDoc>("enquiries", currentBranch);

  const [period,   setPeriod]   = useState<Period>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate,   setToDate]   = useState("");
  const [classF,   setClassF]   = useState(ALL);
  const [boardF,   setBoardF]   = useState(ALL);
  const [modeF,    setModeF]    = useState(ALL);
  const [staffF,   setStaffF]   = useState(ALL);
  const [sourceF,  setSourceF]  = useState(ALL);   // a slug, or All
  const [statusF,  setStatusF]  = useState(ALL);   // a status, OPEN, or All

  const staffOptions = useMemo(
    () => Array.from(new Set(allLeads.map(l => l.assignedTo?.trim()).filter((v): v is string => !!v))).sort(),
    [allLeads]
  );

  const filtersOn = period !== "all" || classF !== ALL || boardF !== ALL || modeF !== ALL || staffF !== ALL
    || sourceF !== ALL || statusF !== ALL;
  const resetFilters = () => {
    setPeriod("all"); setFromDate(""); setToDate("");
    setClassF(ALL); setBoardF(ALL); setModeF(ALL); setStaffF(ALL);
    setSourceF(ALL); setStatusF(ALL);
  };

  const leads = useMemo(() => {
    const [from, to] = periodRange(period, fromDate, toDate);
    return allLeads.filter(l => {
      if (from || to) {
        const d = l.enquiryDate || toDateKey(l.createdAt);
        if (!d || (from && d < from) || (to && d > to)) return false;
      }
      if (classF !== ALL && classNumberOf(l.classInterested) !== classF) return false;
      if (boardF !== ALL && (l.board ?? "").toUpperCase() !== boardF.toUpperCase()) return false;
      if (modeF  !== ALL && (l.mode ?? "").toLowerCase() !== modeF.toLowerCase()) return false;
      if (staffF !== ALL && (l.assignedTo ?? "").trim() !== staffF) return false;
      if (sourceF !== ALL && l.source !== SOURCE_SLUGS[sourceF]) return false;
      if (statusF === OPEN && CLOSED.includes(l.status ?? "")) return false;
      if (statusF !== ALL && statusF !== OPEN && l.status !== statusF) return false;
      return true;
    });
  }, [allLeads, period, fromDate, toDate, classF, boardF, modeF, staffF, sourceF, statusF]);

  const sourceStats = useMemo(() => {
    return Object.entries(SOURCE_SLUGS)
      .filter(([slug]) => sourceF === ALL || slug === sourceF)
      .map(([slug, source]) => {
      const sourceLeads = leads.filter(l => l.source === source);
      const admitted = sourceLeads.filter(l => l.status === "Admitted").length;
      const active = sourceLeads.filter(l => !CLOSED.includes(l.status ?? "")).length;
      return {
        slug, source,
        total: sourceLeads.length,
        admitted,
        active,
        conversionRate: sourceLeads.length
          ? Math.round((admitted / sourceLeads.length) * 100)
          : 0,
      };
    }).sort((a, b) => b.total - a.total);
  }, [leads, sourceF]);

  const totalLeads = leads.length;
  const totalAdmitted = leads.filter(l => l.status === "Admitted").length;
  const topSource = sourceStats[0]?.total ? sourceStats[0] : undefined;

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Lead Sources" />

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        {/* Breadcrumb */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/leads" className="hover:text-[#0D7C8F]">Leads</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Lead Sources</span>
        </div>

        <h2 className="text-2xl font-bold text-[#1E2A4A]">Lead Sources Overview</h2>

        {/* Filters */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-[#1E2A4A] flex items-center gap-2">
                <Filter className="h-4 w-4 text-[#0D7C8F]" /> Filters
              </p>
              {filtersOn && (
                <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={resetFilters}>
                  <X className="h-3 w-3" /> Clear filters
                </Button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Lead Source</Label>
                <Select value={sourceF} onValueChange={setSourceF}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All Sources</SelectItem>
                    {Object.entries(SOURCE_SLUGS)
                      .sort(([, a], [, b]) => sourceLabel(a).localeCompare(sourceLabel(b)))
                      .map(([slug, src]) => (
                        <SelectItem key={slug} value={slug}>{SOURCE_ICONS[src]} {sourceLabel(src)}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Lead Status</Label>
                <Select value={statusF} onValueChange={setStatusF}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All Leads</SelectItem>
                    <SelectItem value={OPEN}>Active (still open)</SelectItem>
                    {LEAD_STATUSES.map(st => <SelectItem key={st} value={st}>{st}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Lead Date</Label>
                <Select value={period} onValueChange={v => setPeriod(v as Period)}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PERIODS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Class</Label>
                <Select value={classF} onValueChange={setClassF}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All Classes</SelectItem>
                    {CLASSES.map(c => <SelectItem key={c} value={c}>{classLabel(c)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Board</Label>
                <Select value={boardF} onValueChange={setBoardF}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All Boards</SelectItem>
                    {BOARDS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Mode</Label>
                <Select value={modeF} onValueChange={setModeF}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All Modes</SelectItem>
                    {MODES.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Assigned To</Label>
                <Select value={staffF} onValueChange={setStaffF}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Everyone</SelectItem>
                    {staffOptions.map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {period === "custom" && (
              <div className="grid grid-cols-2 sm:max-w-sm gap-3">
                <div className="grid gap-1.5">
                  <Label className="text-xs text-muted-foreground">From</Label>
                  <Input type="date" className="h-9" value={fromDate} max={toDate || undefined} onChange={e => setFromDate(e.target.value)} />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs text-muted-foreground">To</Label>
                  <Input type="date" className="h-9" value={toDate} min={fromDate || undefined} onChange={e => setToDate(e.target.value)} />
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="border-none shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0">
                <Users className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Leads</p>
                {loading ? <Skeleton className="h-8 w-12" /> : <p className="text-2xl font-bold text-[#1E2A4A]">{totalLeads}</p>}
              </div>
            </CardContent>
          </Card>
          <Card className="border-none shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                <TrendingUp className="h-5 w-5 text-green-600" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Admitted</p>
                {loading ? <Skeleton className="h-8 w-12" /> : <p className="text-2xl font-bold text-[#1E2A4A]">{totalAdmitted}</p>}
              </div>
            </CardContent>
          </Card>
          <Card className="border-none shadow-sm bg-gradient-to-br from-[#1E2A4A] to-[#0D7C8F] text-white">
            <CardContent className="p-4">
              <p className="text-xs text-white/60 font-bold uppercase">Top Source</p>
              {!topSource ? (
                <p className="text-sm text-white/70 mt-1">{loading ? "Loading…" : "No leads for these filters"}</p>
              ) : (
                <>
                  <p className="text-lg font-bold mt-1">
                    {SOURCE_ICONS[topSource.source]} {sourceLabel(topSource.source)}
                  </p>
                  <p className="text-xs text-white/60">{topSource.total} leads · {topSource.conversionRate}% conversion</p>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Source Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {sourceStats.map(({ slug, source, total, admitted, active, conversionRate }) => (
            <Link key={slug} href={`/admin/leads/sources/${slug}`}>
              <Card className="border-none shadow-sm hover:shadow-md transition-shadow cursor-pointer group h-full">
                <CardContent className="p-5 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-2xl">{SOURCE_ICONS[source]}</span>
                    <Badge className={`text-xs ${SOURCE_COLORS[source]}`}>{total} leads</Badge>
                  </div>
                  <div>
                    <p className="font-bold text-[#1E2A4A] text-sm leading-tight">{sourceLabel(source)}</p>
                    <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                      <span className="text-green-600 font-semibold">{admitted} admitted</span>
                      <span>·</span>
                      <span className="text-blue-600 font-semibold">{active} active</span>
                    </div>
                  </div>
                  {/* Conversion bar */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-muted-foreground">Conversion</span>
                      <span className="font-bold text-[#0D7C8F]">{conversionRate}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0D7C8F] transition-all"
                        style={{ width: `${conversionRate}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-[#0D7C8F] font-semibold group-hover:gap-2 transition-all">
                    View Details <ArrowRight className="h-3 w-3" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
