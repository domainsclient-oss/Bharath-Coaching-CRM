"use client";

/**
 * Website Leads — leads from the website and other online channels. Merges
 * the former "Lead Report" (/admin/website/enquiries, now redirecting here):
 * Export CSV, Source filter, Message, Date and quick status change were added
 * to this page's cards, status pills, filters, table and Call / WhatsApp / View.
 */

import { BOARD_FILTER_OPTIONS } from "@/config/boards";
import { useState, useMemo } from "react";
import Link from "next/link";
import {
  ChevronRight, Search, PhoneCall, MessageSquare, Globe, Mail, User, PlusCircle, Filter, Download,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { LEAD_STATUSES } from "@/data/leadsData";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { updateDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { sourceLabel } from "@/lib/leadSource";
import { cn } from "@/lib/utils";
import { callAndLog } from "@/lib/callLogs";
import { useAuth } from "@/lib/auth-context";

interface LeadDoc {
  id: string;
  enquiryNo?: string;
  name: string;
  parentName?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  classInterested?: string;
  /** Older website-form records */
  class?: string;
  subject?: string;
  board?: string;
  subjects?: string[];
  mode?: string;
  source?: string;
  message?: string;
  status: string;
  followUpDate?: string;
  createdAt?: unknown;
  branchId: string;
}

/** Leads that came from the website / online channels. */
const WEBSITE_SOURCES = ["Website", "Google (SEO)", "WhatsApp Button", "Chat Widget", "Website Form"];

const STATUS_COLORS: Record<string, string> = {
  "New":            "bg-slate-100 text-slate-700 hover:bg-slate-100",
  "Contacted":      "bg-blue-100 text-blue-700 hover:bg-blue-100",
  "Interested":     "bg-amber-100 text-amber-700 hover:bg-amber-100",
  "Demo Scheduled": "bg-purple-100 text-purple-700 hover:bg-purple-100",
  "Admitted":       "bg-green-100 text-green-700 hover:bg-green-100",
  "Not Interested": "bg-red-100 text-red-700 hover:bg-red-100",
  // Older statuses set from the former Lead Report page
  "Converted":      "bg-green-100 text-green-700 hover:bg-green-100",
  "Closed":         "bg-slate-100 text-slate-500 hover:bg-slate-100",
};

const SOURCE_STYLE: Record<string, string> = {
  "Website":         "bg-cyan-100 text-cyan-700",
  "Website Form":    "bg-purple-100 text-purple-700",
  "Chat Widget":     "bg-teal-100 text-teal-700",
  "WhatsApp Button": "bg-green-100 text-green-700",
  "Google (SEO)":    "bg-blue-100 text-blue-700",
};

function dateOf(raw: unknown): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw.slice(0, 10);
  if (typeof (raw as { toDate?: () => Date }).toDate === "function") {
    const d = (raw as { toDate: () => Date }).toDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return "";
}

export default function WebsiteEnquiryPage() {
  const { currentBranch } = useBranch();
  const { user } = useAuth();
  const callStaff = user?.name ?? user?.email ?? "";
  const [search, setSearch]             = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [classFilter, setClassFilter]   = useState("All");
  const [boardFilter, setBoardFilter]   = useState("All");
  const [sourceFilter, setSourceFilter] = useState("All");
  const { data: allData, loading } = useFirestoreCollection<LeadDoc>("enquiries", currentBranch);
  const allLeads = useMemo(() => allData.filter(l => WEBSITE_SOURCES.includes(l.source ?? "")), [allData]);

  const classOf = (l: LeadDoc) => l.classInterested || l.class || "";

  // Dynamic class options from data
  const classOptions = useMemo(() =>
    ["All", ...Array.from(new Set(allLeads.map(classOf).filter(Boolean))).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))],
    [allLeads]);

  // Statuses: the pipeline's, plus any older ones still on records.
  const statuses = useMemo(() => {
    const extra = [...new Set(allLeads.map(l => l.status).filter(s => s && !(LEAD_STATUSES as string[]).includes(s)))];
    return [...LEAD_STATUSES, ...extra];
  }, [allLeads]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return allLeads.filter(l =>
      (statusFilter === "All" || l.status === statusFilter) &&
      (classFilter === "All" || classOf(l) === classFilter) &&
      (boardFilter === "All" || l.board === boardFilter) &&
      (sourceFilter === "All" || l.source === sourceFilter) &&
      (!q || [l.name, l.enquiryNo, l.email, l.phone, l.parentName].some(f => (f ?? "").toLowerCase().includes(q)))
    ).sort((a, b) => dateOf(b.createdAt).localeCompare(dateOf(a.createdAt)));
  }, [allLeads, statusFilter, classFilter, boardFilter, sourceFilter, search]);
  const page = usePaged(filtered);

  const statusCounts = useMemo(() => {
    const map: Record<string, number> = {};
    allLeads.forEach(l => { map[l.status] = (map[l.status] || 0) + 1; });
    return map;
  }, [allLeads]);

  const admitted = allLeads.filter(l => l.status === "Admitted" || l.status === "Converted").length;
  const conversionRate = allLeads.length ? Math.round((admitted / allLeads.length) * 100) : 0;

  const updateStatus = async (id: string, status: string) => {
    try {
      await updateDocument("enquiries", id, { status });
      toast({ title: "Status Updated", description: `Marked as ${status}.` });
    } catch {
      toast({ title: "Error", description: "Failed to update status.", variant: "destructive" });
    }
  };

  const handleExport = () => {
    const esc = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const headers = ["Lead No", "Name", "Parent", "Phone", "WhatsApp", "Email", "Class", "Board", "Subjects", "Mode", "Source", "Message", "Status", "Follow Up", "Date"];
    const rows = filtered.map(l => [
      l.enquiryNo, l.name, l.parentName, l.phone, l.whatsapp, l.email, classOf(l), l.board,
      (l.subjects?.length ? l.subjects : l.subject ? [l.subject] : []).join("; "), l.mode, sourceLabel(l.source),
      l.message, l.status, l.followUpDate, dateOf(l.createdAt),
    ].map(esc).join(","));
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "website-leads.csv"; a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Exported", description: `${filtered.length} leads exported as CSV.` });
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Website Leads" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/leads" className="hover:text-[#0D7C8F]">Leads</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Website Leads</span>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-cyan-100 flex items-center justify-center">
              <Globe className="h-5 w-5 text-cyan-600" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-[#1E2A4A]">Website Leads</h2>
              <p className="text-xs text-muted-foreground">Leads from the website, chat widget, WhatsApp button and Google</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="gap-2" onClick={handleExport} disabled={loading || filtered.length === 0}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Link href="/admin/leads/add">
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2">
                <PlusCircle className="h-4 w-4" /> Add Lead
              </Button>
            </Link>
          </div>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total Leads",     value: allLeads.length, color: "text-[#1E2A4A]" },
            { label: "New / Pending",   value: (statusCounts["New"] ?? 0) + (statusCounts["Contacted"] ?? 0), color: "text-amber-600" },
            { label: "Admitted",        value: admitted, color: "text-green-600" },
            { label: "Conversion Rate", value: `${conversionRate}%`, color: "text-[#0D7C8F]" },
          ].map(c => (
            <Card key={c.label} className="border-none shadow-sm">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">{c.label}</p>
                {loading ? <Skeleton className="h-7 w-12 mt-1" /> : <p className={`text-2xl font-bold ${c.color}`}>{c.value}</p>}
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Status pills */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setStatusFilter("All")}
            className={cn("rounded-full px-3 py-1 text-xs font-semibold border transition-colors",
              statusFilter === "All" ? "bg-[#1E2A4A] text-white border-[#1E2A4A]" : "bg-white text-slate-600 border-slate-200 hover:border-[#0D7C8F]")}
          >
            All ({allLeads.length})
          </button>
          {statuses.map(s => (
            <button
              key={s}
              onClick={() => setStatusFilter(statusFilter === s ? "All" : s)}
              className={cn("rounded-full px-3 py-1 text-xs font-semibold border transition-colors",
                statusFilter === s ? "bg-[#0D7C8F] text-white border-[#0D7C8F]" : "bg-white text-slate-600 border-slate-200 hover:border-[#0D7C8F]")}
            >
              {s} ({statusCounts[s] ?? 0})
            </button>
          ))}
        </div>

        {/* Filters */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="flex flex-wrap gap-3 items-center">
              <Filter className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              <div className="relative flex-1 min-w-48">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input autoCapitalize="off" className="pl-10" placeholder="Name, lead no, phone, email..."
                  value={search} onChange={e => setSearch(e.target.value)} />
              </div>
              <Select value={classFilter} onValueChange={setClassFilter}>
                <SelectTrigger className="w-36"><SelectValue placeholder="All Classes" /></SelectTrigger>
                <SelectContent>
                  {classOptions.map(c => <SelectItem key={c} value={c}>{c === "All" ? "All Classes" : `Class ${c}`}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={boardFilter} onValueChange={setBoardFilter}>
                <SelectTrigger className="w-36"><SelectValue placeholder="All Boards" /></SelectTrigger>
                <SelectContent>
                  {BOARD_FILTER_OPTIONS.map(b => <SelectItem key={b} value={b}>{b === "All" ? "All Boards" : b}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={sourceFilter} onValueChange={setSourceFilter}>
                <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Sources</SelectItem>
                  {WEBSITE_SOURCES.map(s => <SelectItem key={s} value={s}>{sourceLabel(s)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Table */}
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50 border-b py-3 px-6">
            <CardTitle className="text-base">
              {filtered.length} Lead{filtered.length !== 1 ? "s" : ""}
              {statusFilter !== "All" && <span className="text-muted-foreground font-normal"> · {statusFilter}</span>}
            </CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Lead No</TableHead>
                  <TableHead>Student / Parent</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Class / Board</TableHead>
                  <TableHead>Subjects</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Follow Up</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  [...Array(4)].map((_, i) => (
                    <TableRow key={i}>{[...Array(12)].map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
                  ))
                ) : filtered.length > 0 ? page.items.map(lead => {
                  const subjects = lead.subjects?.length ? lead.subjects : lead.subject ? [lead.subject] : [];
                  return (
                    <TableRow key={lead.id} className="hover:bg-slate-50/50">
                      <TableCell className="font-mono text-xs text-muted-foreground">{lead.enquiryNo || "—"}</TableCell>
                      <TableCell>
                        <p className="font-semibold text-sm text-[#1E2A4A]">{lead.name}</p>
                        {lead.parentName && <p className="text-xs text-muted-foreground">P: {lead.parentName}</p>}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {lead.phone && <div className="flex items-center gap-1 whitespace-nowrap"><PhoneCall className="h-3 w-3" /> {lead.phone}</div>}
                        {lead.email && <div className="flex items-center gap-1"><Mail className="h-3 w-3" /><span className="truncate max-w-[140px]">{lead.email}</span></div>}
                        {!lead.phone && !lead.email && "—"}
                      </TableCell>
                      <TableCell>
                        <p className="text-sm whitespace-nowrap">{classOf(lead) ? `Class ${classOf(lead)}` : "—"}</p>
                        {lead.board && <Badge variant="outline" className="text-xs mt-0.5">{lead.board}</Badge>}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1 max-w-[130px]">
                          {subjects.map(s => <Badge key={s} variant="secondary" className="text-xs py-0">{s}</Badge>)}
                          {!subjects.length && <span className="text-xs text-muted-foreground">—</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        {lead.mode ? <Badge variant="outline" className="text-xs">{lead.mode}</Badge> : <span className="text-xs text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell>
                        <Badge className={cn("text-xs whitespace-nowrap", SOURCE_STYLE[lead.source ?? ""] ?? "bg-slate-100 text-slate-600")}>{sourceLabel(lead.source)}</Badge>
                      </TableCell>
                      <TableCell>
                        {lead.message
                          ? <span className="text-xs text-muted-foreground line-clamp-2 max-w-[180px]" title={lead.message}>{lead.message}</span>
                          : <span className="text-xs text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{dateOf(lead.createdAt) || "—"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{lead.followUpDate || "—"}</TableCell>
                      <TableCell>
                        {/* Quick status change (from the former Lead Report) */}
                        <Select value={lead.status} onValueChange={v => updateStatus(lead.id, v)}>
                          <SelectTrigger className={cn("h-7 w-36 text-xs border-0", STATUS_COLORS[lead.status] ?? "bg-slate-100 text-slate-700")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {LEAD_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                            {!(LEAD_STATUSES as string[]).includes(lead.status) && lead.status && (
                              <SelectItem value={lead.status} disabled>{lead.status} (old)</SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-blue-600 hover:bg-blue-50 hover:text-blue-700" title="Call"
                            disabled={!lead.phone}
                            onClick={() => lead.phone && callAndLog({ target: { enquiryId: lead.id, name: lead.name }, number: lead.phone, staffName: callStaff, branchId: currentBranch })}>
                            <PhoneCall className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-green-600 hover:bg-green-50 hover:text-green-700" title="WhatsApp"
                            disabled={!lead.whatsapp && !lead.phone}
                            onClick={() => {
                              const num = (lead.whatsapp || lead.phone || "").replace(/\D/g, "");
                              window.open(`https://wa.me/${num}`, "_blank");
                            }}>
                            <MessageSquare className="h-3.5 w-3.5" />
                          </Button>
                          <Link href={`/admin/leads/${lead.id}`}>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-500 hover:bg-slate-100 hover:text-slate-700" title="View">
                              <User className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                }) : (
                  <TableRow>
                    <TableCell colSpan={12} className="h-32 text-center text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <Globe className="h-8 w-8 opacity-20" />
                        <p>No website leads found{statusFilter !== "All" ? ` with status "${statusFilter}"` : ""}.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <TablePager pager={page} label="leads" />
        </Card>
      </main>
    </div>
  );
}
