
"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { admittedLeadIds, effectiveLeadStatus, followUpStatusOf, FOLLOW_UP_STATUSES, FOLLOW_UP_STATUS_TONE, type StatusStudent } from "@/lib/leadStatus";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  Plus, 
  Search, 
  ChevronRight, 
  LayoutGrid, 
  List, 
  Filter, 
  MoreVertical, 
  PhoneCall, 
  Calendar,
  User,
  MessageSquare,
  ArrowRight
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { sourceLabel } from "@/lib/leadSource";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  LEAD_STATUSES,
  SOURCE_COLORS,
  LeadStatus
} from "@/data/leadsData";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { cn } from "@/lib/utils";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { updateDocument, deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Eye, Edit, Trash2, ChevronLeft, ArrowUp } from "lucide-react";
import { callAndLog } from "@/lib/callLogs";
import { isDiscontinuedLead, needsDiscontinuedMove } from "@/lib/discontinuedLeads";
import { toDateKey } from "@/lib/followUps";
import { localDateKey } from "@/lib/workLogs";
import { CLASSES, MODES, classNumberOf } from "@/config/academics";
import { BOARDS } from "@/config/boards";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface Lead {
  id: string;
  enquiryNo?: string;
  name: string;
  age?: number;
  classInterested?: string;
  board?: string;
  parentName?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  source: string;
  subjects?: string[];
  mode?: string;
  status: LeadStatus;
  assignedTo?: string;
  followUpDate?: string;
  notes?: string;
  school?: string;
  enquiryDate?: string;
  followUpStatus?: string;
  createdAt?: unknown;
  branchId: string;
  // Set on leads made from a discontinued student
  studentId?: string;
  discontinued?: boolean;
  discontinuedDate?: string;
  academicYear?: string;
}

const DISCONTINUED_BADGE = "bg-red-600 text-white border-red-600 hover:bg-red-600";

export default function EnquiryPipelinePage() {
  const { user } = useAuth();
  const router = useRouter();
  const callStaff = user?.name ?? user?.email ?? "";
  const { currentBranch } = useBranch();
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedClass, setSelectedClass] = useState("All");
  const [selectedSource, setSelectedSource] = useState("All");

  // ── More Filters ─────────────────────────────────────────────────────────
  const NO_MORE = { board: "All", mode: "All", followUpStatus: "All", due: "All", from: "", to: "" };
  const [more, setMore] = useState(NO_MORE);
  const setMoreField = (k: keyof typeof NO_MORE, v: string) => setMore(m => ({ ...m, [k]: v }));
  const moreCount = (Object.keys(NO_MORE) as (keyof typeof NO_MORE)[]).filter(k => more[k] !== NO_MORE[k]).length;
  // Only leads still in "New" (nobody has worked on them) — set from the dashboard's "Yesterday Untouched".
  const [onlyNew, setOnlyNew] = useState(false);
  // Dashboard cards open this page already filtered: ?from=&to= (enquiry date), ?due=today, ?status=New
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const from = p.get("from") ?? "", to = p.get("to") ?? "", due = p.get("due") ?? "";
    if (from || to || due) setMore(m => ({ ...m, from, to, due: due || m.due }));
    if (p.get("status") === "New") setOnlyNew(true);
  }, []);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await deleteDocument("enquiries", deleteId);
      toast({ title: "Lead deleted", variant: "destructive" });
    } catch {
      toast({ title: "Error", description: "Could not delete lead.", variant: "destructive" });
    } finally {
      setDeleteId(null);
    }
  };

  // ── Real-time Firestore subscription ─────────────────────────────────────
  const { data: rawLeads } = useFirestoreCollection<Lead>("enquiries", currentBranch);
  const { data: students, loading: studentsLoading } = useFirestoreCollection<StatusStudent>("students", currentBranch);

  // Each lead's real status (lib/leadStatus): the latest follow-up note's status,
  // or Admitted once they became a student — not just the status saved when added.
  const admitted = useMemo(() => admittedLeadIds(rawLeads, students), [rawLeads, students]);
  const allLeads = useMemo(
    () => rawLeads.map(l => ({ ...l, status: effectiveLeadStatus(l, admitted) as LeadStatus })),
    [rawLeads, admitted]);

  // Save it on the lead too, so the report, reminders and every other page agree.
  const statusSynced = useRef(new Set<string>());
  useEffect(() => {
    if (studentsLoading) return;
    allLeads.forEach(l => {
      const saved = rawLeads.find(r => r.id === l.id)?.status;
      const key = `${l.id}:${l.status}`;
      if (saved === l.status || statusSynced.current.has(key)) return;
      statusSynced.current.add(key);
      updateDocument("enquiries", l.id, { status: l.status })
        .catch(err => { statusSynced.current.delete(key); console.error("[lead status sync]", err); });
    });
  }, [allLeads, rawLeads, studentsLoading]);

  const leads = useMemo(() => {
    const today = localDateKey();
    const weekEnd = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return localDateKey(d); })();
    return allLeads.filter(l => {
      const matchesSearch = l.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                            (l.enquiryNo ?? "").toLowerCase().includes(searchTerm.toLowerCase());
      const matchesClass  = selectedClass  === "All" || classNumberOf(l.classInterested) === selectedClass;
      const matchesSource = selectedSource === "All" || l.source           === selectedSource;
      if (!(matchesSearch && matchesClass && matchesSource)) return false;

      // More Filters
      if (more.board !== "All" && (l.board ?? "") !== more.board) return false;
      if (more.mode !== "All" && (l.mode ?? "") !== more.mode) return false;
      if (more.followUpStatus !== "All" && followUpStatusOf(l, today) !== more.followUpStatus) return false;
      const fu = toDateKey(l.followUpDate);
      if (more.due === "overdue" && !(fu && fu < today)) return false;
      if (more.due === "today" && fu !== today) return false;
      if (more.due === "week" && !(fu && fu >= today && fu <= weekEnd)) return false;
      if (more.due === "none" && fu) return false;
      const enq = l.enquiryDate || toDateKey(l.createdAt);
      if (more.from && !(enq && enq >= more.from)) return false;
      if (more.to && !(enq && enq <= more.to)) return false;
      if (onlyNew && (l.status || "New") !== "New") return false;
      return true;
    });
  }, [allLeads, searchTerm, selectedClass, selectedSource, more, onlyNew]);

  // Discontinued students' leads filed as "New" before the Discontinued column existed.
  const olderDiscontinued = useMemo(() => allLeads.filter(needsDiscontinuedMove), [allLeads]);
  const [confirmMove, setConfirmMove] = useState(false);
  const [moving, setMoving] = useState(false);
  const moveOlderDiscontinued = async () => {
    setMoving(true);
    try {
      await Promise.all(olderDiscontinued.map(l =>
        updateDocument("enquiries", l.id, { status: "Discontinued", discontinued: true })));
      toast({ title: `${olderDiscontinued.length} lead(s) moved to Discontinued` });
      setConfirmMove(false);
    } catch {
      toast({ title: "Error", description: "Could not move the leads.", variant: "destructive" });
    } finally {
      setMoving(false);
    }
  };

  // Kanban columns are paged: KANBAN_PAGE cards a page, with ‹ Page x of y › under each column.
  const KANBAN_PAGE = 10;
  const [pagePerColumn, setPagePerColumn] = useState<Record<string, number>>({});
  const pageOf = (status: string, total: number) =>
    Math.min(pagePerColumn[status] ?? 1, Math.max(1, Math.ceil(total / KANBAN_PAGE)));
  const setPage = (status: string, page: number) => setPagePerColumn(m => ({ ...m, [status]: page }));

  // Jump bar above the board: scroll left / right, or straight to a status column.
  const boardRef = useRef<HTMLDivElement>(null);
  const kanbanTopRef = useRef<HTMLDivElement>(null);
  // Back to the top of the page (works whichever element is scrolling).
  const backToTop = () => {
    kanbanTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const scrollBoard = (dir: -1 | 1) => boardRef.current?.scrollBy({ left: dir * 336, behavior: "smooth" });
  const jumpTo = (status: string) => {
    const board = boardRef.current;
    const col = board?.querySelector<HTMLElement>(`[data-status="${status}"]`);
    if (board && col) board.scrollTo({ left: col.offsetLeft - 16, behavior: "smooth" });
  };
  // Back to the first 10 whenever the search or filters change.
  useEffect(() => { setPagePerColumn({}); }, [searchTerm, selectedClass, selectedSource, more]);

  const leadsByStatus = useMemo(() => {
    const map: Record<LeadStatus, Lead[]> = {
      "Discontinued": [],
      "New": [],
      "Contacted": [],
      "Interested": [],
      "Demo Scheduled": [],
      "Admitted": [],
      "Not Interested": []
    };
    leads.forEach(l => {
      (map[l.status] ?? map["New"]).push(l);
    });
    return map;
  }, [leads]);

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Lead Management" />
      
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">
        {/* Header & Breadcrumbs */}
        <div className="flex flex-col gap-1 mb-2">
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">Lead Pipeline</span>
          </div>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h2 className="text-2xl font-bold text-[#1E2A4A]">Lead Pipeline</h2>
            
            <div className="flex items-center gap-2">
              <div className="bg-white border rounded-lg p-1 flex">
                <Button
                  variant={viewMode === "kanban" ? "secondary" : "ghost"}
                  size="sm"
                  className={cn("h-8 gap-2", viewMode === "kanban" ? "bg-slate-100 text-[#1E2A4A]" : "text-slate-600 hover:text-[#1E2A4A]")}
                  onClick={() => setViewMode("kanban")}
                >
                  <LayoutGrid className="h-4 w-4" /> Kanban
                </Button>
                <Button
                  variant={viewMode === "list" ? "secondary" : "ghost"}
                  size="sm"
                  className={cn("h-8 gap-2", viewMode === "list" ? "bg-slate-100 text-[#1E2A4A]" : "text-slate-600 hover:text-[#1E2A4A]")}
                  onClick={() => setViewMode("list")}
                >
                  <List className="h-4 w-4" /> List View
                </Button>
              </div>
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" asChild>
                <Link href="/admin/leads/add"><Plus className="h-4 w-4" /> New Lead</Link>
              </Button>
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <Card className="border-none shadow-sm">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="relative">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input autoCapitalize="off" 
                  placeholder="Search name or ENQ no..." 
                  className="pl-10 h-10" 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <Select value={selectedClass} onValueChange={setSelectedClass}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Interested Class" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Classes</SelectItem>
                  {CLASSES.map(c => (
                    <SelectItem key={c} value={c}>Class {c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={selectedSource} onValueChange={setSelectedSource}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Lead Source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Sources</SelectItem>
                  {Object.keys(SOURCE_COLORS).map(s => (
                    <SelectItem key={s} value={s}>{sourceLabel(s)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className={cn("h-10 gap-2", moreCount > 0 && "border-[#0D7C8F] text-[#0D7C8F]")}>
                    <Filter className="h-4 w-4" /> More Filters
                    {moreCount > 0 && <Badge className="h-5 px-1.5 bg-[#0D7C8F] hover:bg-[#0D7C8F]">{moreCount}</Badge>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 space-y-3">
                  <p className="text-sm font-bold text-[#1E2A4A]">More Filters</p>
                  {([
                    ["board", "Board", ["All", ...BOARDS]],
                    ["mode", "Preferred Mode", ["All", ...MODES]],
                    ["followUpStatus", "Follow-up Status", ["All", ...FOLLOW_UP_STATUSES]],
                  ] as const).map(([key, label, options]) => (
                    <div key={key} className="space-y-1">
                      <Label className="text-xs text-muted-foreground">{label}</Label>
                      <Select value={more[key]} onValueChange={v => setMoreField(key, v)}>
                        <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Next Follow-up</Label>
                    <Select value={more.due} onValueChange={v => setMoreField("due", v)}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="All">Any</SelectItem>
                        <SelectItem value="overdue">Overdue</SelectItem>
                        <SelectItem value="today">Due today</SelectItem>
                        <SelectItem value="week">Next 7 days</SelectItem>
                        <SelectItem value="none">No follow-up set</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Lead Date</Label>
                    {/* One per line: side by side the boxes were too narrow and hid the calendar icon */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="w-10 text-xs text-muted-foreground">From</span>
                        <Input type="date" className="h-9 flex-1" value={more.from} max={more.to || undefined}
                          onChange={e => setMoreField("from", e.target.value)} aria-label="Lead date from" />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-10 text-xs text-muted-foreground">To</span>
                        <Input type="date" className="h-9 flex-1" value={more.to} min={more.from || undefined}
                          onChange={e => setMoreField("to", e.target.value)} aria-label="Lead date to" />
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-between items-center pt-1">
                    <span className="text-xs text-muted-foreground">{leads.length} lead{leads.length === 1 ? "" : "s"} match</span>
                    <Button variant="ghost" size="sm" disabled={moreCount === 0 && !onlyNew} onClick={() => { setMore(NO_MORE); setOnlyNew(false); }}>Clear filters</Button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </CardContent>
        </Card>

        {/* Opened from a dashboard card: say which filter is on, with a way out. */}
        {(onlyNew || more.due === "today" || (more.from && more.from === more.to)) && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#0D7C8F]/30 bg-[#0D7C8F]/5 px-4 py-2 text-sm text-[#1E2A4A]">
            <span className="font-medium">Showing:</span>
            {more.from && more.from === more.to && <Badge variant="secondary">Lead date {more.from}</Badge>}
            {more.due === "today" && <Badge variant="secondary">Follow-up due today</Badge>}
            {onlyNew && <Badge variant="secondary">Not worked on yet (New)</Badge>}
            <span className="text-muted-foreground">· {leads.length} lead{leads.length === 1 ? "" : "s"}</span>
            <Button variant="ghost" size="sm" className="ml-auto h-7" onClick={() => { setMore(NO_MORE); setOnlyNew(false); }}>Show all leads</Button>
          </div>
        )}

        {olderDiscontinued.length > 0 && (
          <Card className="border-red-300 bg-red-50">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-red-900">
                <span className="font-semibold">{olderDiscontinued.length} discontinued student lead(s)</span> are still in &quot;New&quot;
                ({olderDiscontinued.slice(0, 3).map(l => l.name).join(", ")}{olderDiscontinued.length > 3 ? ", …" : ""}).
              </p>
              <Button size="sm" onClick={() => setConfirmMove(true)} className="bg-red-600 hover:bg-red-700">
                Move to Discontinued
              </Button>
            </CardContent>
          </Card>
        )}

        {viewMode === "kanban" ? (
          /* Kanban View */
          <div ref={kanbanTopRef} className="space-y-3 scroll-mt-24">
          {/* Jump bar: go to any status without scrolling the whole board */}
          <div className="sticky top-0 z-10 flex items-center gap-2 rounded-lg border bg-white/95 backdrop-blur px-2 py-1.5 shadow-sm">
            <Button variant="ghost" size="icon" className="h-8 w-8 flex-shrink-0" title="Scroll left" onClick={() => scrollBoard(-1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="flex flex-1 gap-1.5 overflow-x-auto">
              {LEAD_STATUSES.map(status => (
                <button key={status} type="button" onClick={() => jumpTo(status)}
                  className={cn("flex-shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors hover:border-[#0D7C8F] hover:text-[#0D7C8F]",
                    status === "Discontinued" ? "text-red-600 border-red-200" : "text-[#1E2A4A] border-slate-200")}>
                  {status} <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[10px] text-slate-600">{leadsByStatus[status].length}</span>
                </button>
              ))}
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8 flex-shrink-0" title="Scroll right" onClick={() => scrollBoard(1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <div ref={boardRef} className="relative flex gap-4 overflow-x-auto pb-4 min-h-[600px] -mx-4 px-4 md:mx-0 md:px-0 scroll-smooth">
            {LEAD_STATUSES.map(status => { const total = leadsByStatus[status].length; const page = pageOf(status, total); const pages = Math.max(1, Math.ceil(total / KANBAN_PAGE)); return (
              <div key={status} data-status={status} className="flex-shrink-0 w-80 space-y-4">
                <div className="flex items-center justify-between px-2">
                  <div className="flex items-center gap-2">
                    <h3 className={cn("font-bold text-sm uppercase tracking-wider", status === "Discontinued" ? "text-red-600" : "text-[#1E2A4A]")}>{status}</h3>
                    <Badge variant="secondary" className={cn("border-none font-bold text-[10px]", status === "Discontinued" ? "bg-red-100 text-red-700" : "bg-slate-200 text-slate-700")}>
                      {leadsByStatus[status].length}
                    </Badge>
                  </div>
                  {status === "New" && (
                    <Button variant="ghost" size="icon" className="h-6 w-6" asChild>
                      <Link href="/admin/leads/add"><Plus className="h-4 w-4" /></Link>
                    </Button>
                  )}
                </div>

                <div className="space-y-3">
                  {leadsByStatus[status].slice((page - 1) * KANBAN_PAGE, page * KANBAN_PAGE).map(lead => {
                    const disc = isDiscontinuedLead(lead);
                    return (
                    <Card key={lead.id}
                      // The whole card opens the lead; its buttons and menu stop the click from reaching here.
                      role="link" tabIndex={0}
                      onClick={() => router.push(`/admin/leads/${lead.id}`)}
                      onKeyDown={e => { if (e.key === "Enter") router.push(`/admin/leads/${lead.id}`); }}
                      className={cn(
                      "border-none shadow-sm hover:shadow-md hover:ring-1 hover:ring-[#0D7C8F]/30 transition-shadow group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D7C8F]",
                      disc && "bg-red-50 border-l-4 border-l-red-500",
                    )}>
                      <CardContent className="p-4 space-y-3">
                        <div className="flex justify-between items-start">
                          <Link href={`/admin/leads/${lead.id}`} onClick={e => e.stopPropagation()} className={cn(
                            "font-bold transition-colors line-clamp-1",
                            disc ? "text-red-700 hover:text-red-800" : "text-[#1E2A4A] hover:text-[#0D7C8F]",
                          )}>
                            {lead.name}
                          </Link>
                          <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity">
                                <MoreVertical className="h-3.5 w-3.5" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem asChild>
                                <Link href={`/admin/leads/${lead.id}`} className="flex items-center gap-2">
                                  <Eye className="h-3.5 w-3.5" /> View Profile
                                </Link>
                              </DropdownMenuItem>
                              <DropdownMenuItem asChild>
                                <Link href={`/admin/leads/add?edit=${lead.id}`} className="flex items-center gap-2">
                                  <Edit className="h-3.5 w-3.5" /> Edit Lead
                                </Link>
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-red-600 focus:text-red-600 flex items-center gap-2"
                                onClick={() => setDeleteId(lead.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          </div>
                        </div>
                        
                        <div className="flex flex-wrap gap-1.5">
                          {disc && (
                            <Badge className={cn("text-[9px] font-bold h-4 border", DISCONTINUED_BADGE)}>Discontinued</Badge>
                          )}
                          <Badge variant="secondary" className="text-[9px] font-bold h-4 bg-slate-100 text-slate-700">
                            Class {lead.classInterested}
                          </Badge>
                          {disc && lead.academicYear && (
                            <Badge variant="secondary" className="text-[9px] font-bold h-4 bg-white text-red-700 border border-red-200">
                              {lead.academicYear}
                            </Badge>
                          )}
                          <Badge className={cn("text-[9px] font-bold h-4 border", SOURCE_COLORS[lead.source as keyof typeof SOURCE_COLORS] ?? "bg-slate-100 text-slate-700 border-slate-200")}>
                            {sourceLabel(lead.source)}
                          </Badge>
                        </div>

                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                            <User className="h-3 w-3" />
                            <span>Assigned: {lead.assignedTo}</span>
                          </div>
                          <div className={cn(
                            "flex items-center gap-2 text-[10px] font-medium",
                            lead.followUpDate && new Date(lead.followUpDate) < new Date() ? "text-red-600" : "text-amber-600"
                          )}>
                            <Calendar className="h-3 w-3" />
                            <span>Follow-up: {lead.followUpDate}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t mt-2">
                          <span className="text-[9px] text-slate-400 font-medium">{lead.enquiryNo}</span>
                          <div className="flex gap-1" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                            <Button
                              variant="ghost" size="icon"
                              className="h-7 w-7 text-green-600 hover:bg-green-50 hover:text-green-700"
                              title="WhatsApp"
                              disabled={!lead.whatsapp && !lead.phone}
                              onClick={() => {
                                const num = (lead.whatsapp || lead.phone || "").replace(/\D/g, "");
                                window.open(`https://wa.me/${num}`, "_blank");
                              }}
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost" size="icon"
                              className="h-7 w-7 text-blue-600 hover:bg-blue-50 hover:text-blue-700"
                              title="Call"
                              disabled={!lead.phone}
                              onClick={() => lead.phone && callAndLog({ target: { enquiryId: lead.id, name: lead.name }, number: lead.phone, staffName: callStaff, branchId: currentBranch })}
                            >
                              <PhoneCall className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    );
                  })}

                  {/* Pagination under the column */}
                  {total > KANBAN_PAGE && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-white border px-2 py-1.5">
                      <Button variant="ghost" size="icon" className="h-7 w-7" disabled={page <= 1}
                        title="Previous page" onClick={() => setPage(status, page - 1)}>
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <span className="text-[11px] text-muted-foreground text-center">
                        Page <strong className="text-[#1E2A4A]">{page}</strong> of {pages}
                        <span className="block text-[10px]">{(page - 1) * KANBAN_PAGE + 1}–{Math.min(page * KANBAN_PAGE, total)} of {total}</span>
                      </span>
                      <Button variant="ghost" size="icon" className="h-7 w-7" disabled={page >= pages}
                        title="Next page" onClick={() => setPage(status, page + 1)}>
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  )}

                  {leadsByStatus[status].length === 0 && (
                    <div className="h-24 border-2 border-dashed border-slate-200 rounded-xl flex items-center justify-center">
                      <span className="text-xs text-slate-300 italic font-medium">No leads</span>
                    </div>
                  )}
                </div>
              </div>
            ); })}
          </div>
          {/* Back to top — after scrolling down a long column */}
          <div className="flex justify-center">
            <Button variant="outline" size="sm" className="gap-1.5 rounded-full shadow-sm" onClick={backToTop}>
              <ArrowUp className="h-4 w-4" /> Back to top
            </Button>
          </div>
          </div>
        ) : (
          /* List View */
          <Card className="border-none shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  {/* Same fields as the Add Lead form, then the pipeline stage */}
                  <TableHead className="min-w-[140px]">Name</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Board</TableHead>
                  <TableHead className="min-w-[140px]">School Name</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>WhatsApp</TableHead>
                  <TableHead className="min-w-[140px]">Subjects</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="whitespace-nowrap">Lead Date</TableHead>
                  <TableHead className="whitespace-nowrap">Next Follow-up</TableHead>
                  <TableHead className="whitespace-nowrap">Follow-up Status</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.length > 0 ? (
                  leads.map((lead) => {
                    const disc = isDiscontinuedLead(lead);
                    return (
                    <TableRow key={lead.id} className={cn(disc ? "bg-red-50 hover:bg-red-100/60" : "hover:bg-slate-50/50")}>
                      <TableCell className={cn("font-bold", disc ? "text-red-700 border-l-4 border-l-red-500" : "text-[#1E2A4A]")}>
                        <Link href={`/admin/leads/${lead.id}`} className="hover:underline">{lead.name}</Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{lead.classInterested ? `Class ${lead.classInterested}` : "—"}</TableCell>
                      <TableCell className="text-xs">{lead.board || "—"}</TableCell>
                      <TableCell className="text-xs">{lead.school || "—"}</TableCell>
                      <TableCell className="text-xs font-medium whitespace-nowrap">{lead.phone || "—"}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">{lead.whatsapp || "—"}</TableCell>
                      <TableCell className="text-xs">{(lead.subjects ?? []).length ? (lead.subjects ?? []).join(", ") : "—"}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">{lead.mode || "—"}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">{lead.enquiryDate || toDateKey(lead.createdAt) || "—"}</TableCell>
                      <TableCell>
                        <span className={cn(
                          "text-xs font-bold whitespace-nowrap",
                          lead.followUpDate && new Date(lead.followUpDate) < new Date() ? "text-red-600" : "text-amber-600"
                        )}>
                          {lead.followUpDate || "—"}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {(() => { const fs = followUpStatusOf(lead, localDateKey()); return (
                          <Badge variant="outline" className={`text-[10px] ${FOLLOW_UP_STATUS_TONE[fs]}`}>{fs}</Badge>
                        ); })()}
                      </TableCell>
                      <TableCell>
                        <Badge className={cn("text-[10px] font-bold border", SOURCE_COLORS[lead.source as keyof typeof SOURCE_COLORS] ?? "bg-slate-100 text-slate-700 border-slate-200")}>
                          {sourceLabel(lead.source)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {disc && lead.status !== "Discontinued" && (
                            <Badge className={cn("text-[10px] font-bold border", DISCONTINUED_BADGE)}>Discontinued</Badge>
                          )}
                          <Badge variant="outline" className={cn("text-[10px] font-bold capitalize", lead.status === "Discontinued" && DISCONTINUED_BADGE)}>
                            {lead.status}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost" size="icon"
                            className="h-8 w-8 text-green-600 hover:bg-green-50 hover:text-green-700"
                            title="WhatsApp"
                            disabled={!lead.whatsapp && !lead.phone}
                            onClick={() => {
                              const num = (lead.whatsapp || lead.phone || "").replace(/\D/g, "");
                              window.open(`https://wa.me/${num}`, "_blank");
                            }}
                          >
                            <MessageSquare className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost" size="icon"
                            className="h-8 w-8 text-blue-600 hover:bg-blue-50 hover:text-blue-700"
                            title="Call"
                            disabled={!lead.phone}
                            onClick={() => lead.phone && callAndLog({ target: { enquiryId: lead.id, name: lead.name }, number: lead.phone, staffName: callStaff, branchId: currentBranch })}
                          >
                            <PhoneCall className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-[#0D7C8F] hover:bg-teal-50 hover:text-[#0A6474]" title="View" asChild>
                            <Link href={`/admin/leads/${lead.id}`} aria-label={`View ${lead.name}`}><ChevronRight className="h-4 w-4" /></Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={14} className="h-32 text-center text-muted-foreground italic">
                      No lead records found matching your filters.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            </div>
          </Card>
        )}
      </main>

      <Dialog open={confirmMove} onOpenChange={v => { if (!moving) setConfirmMove(v); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Move to Discontinued</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Move {olderDiscontinued.length} discontinued student lead(s) from &quot;New&quot; to the Discontinued column? Their details and notes are kept.
          </p>
          <DialogFooter className="gap-2 mt-2">
            <Button variant="outline" onClick={() => setConfirmMove(false)} disabled={moving}>Cancel</Button>
            <Button className="bg-red-600 hover:bg-red-700" onClick={moveOlderDiscontinued} disabled={moving}>
              {moving ? "Moving..." : "Move"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete Lead?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">This will permanently remove the lead. This action cannot be undone.</p>
          <DialogFooter className="gap-2 mt-2">
            <Button variant="outline" onClick={() => setDeleteId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
