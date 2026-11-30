"use client";

import { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { Plus, Search, Edit, Trash2, CheckCircle2, Clock, AlertCircle, Check, X, Loader2, Download, ChevronDown } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MONTH_NAMES } from "@/components/reports/period-filter";
import { reportYears } from "@/lib/reportYears";
import { downloadBlob } from "@/lib/reportFiles";
import { deleteField } from "firebase/firestore";
import { useAuth } from "@/lib/auth-context";
import { SharedHeader } from "@/components/layout/shared-header";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument, deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { subjectNames, type SubjectDoc } from "@/lib/subjects";
import { localDateKey } from "@/lib/workLogs";
import { useHomeworkProgress, type HomeworkReview, type HomeworkStudent, type StudentHomeworkState } from "@/hooks/useHomeworkProgress";

interface ClassDoc { id: string; name: string; board?: string }
interface StaffDoc { id: string; name: string; status?: string }

interface Homework {
  id: string;
  title: string;
  subject: string;
  className: string;
  teacher: string;
  assignedDate: string;
  dueDate: string;
  description: string;
  branchId: string;
  /** Teacher's check per student — see useHomeworkProgress. */
  review?: Record<string, HomeworkReview>;
}

/** How each student's state shows in the check list (and the order they're listed in). */
const STATE_UI: Record<StudentHomeworkState, { label: string; cls: string; order: number }> = {
  toCheck:  { label: 'Ticked – to check', cls: 'bg-amber-100 text-amber-700', order: 0 },
  redo:     { label: 'Not done – redo',   cls: 'bg-red-100 text-red-700',     order: 1 },
  notDone:  { label: 'Not ticked',        cls: 'bg-slate-100 text-slate-600', order: 2 },
  verified: { label: 'Verified',          cls: 'bg-green-100 text-green-700', order: 3 },
};

const STATUS_ICONS: Record<string, React.ReactNode> = {
  Submitted: <CheckCircle2 className="h-4 w-4 text-green-600" />,
  Pending:   <Clock        className="h-4 w-4 text-yellow-600" />,
  Overdue:   <AlertCircle  className="h-4 w-4 text-red-600" />,
};
const STATUS_COLORS: Record<string, string> = {
  Submitted: 'bg-green-100 text-green-700',
  Pending:   'bg-yellow-100 text-yellow-700',
  Overdue:   'bg-red-100 text-red-700',
};

const EMPTY = {
  title: '', subject: '', className: '', teacher: '',
  assignedDate: '', dueDate: '', description: '',
};

function OptionSelect({ value, options, onChange, placeholder, empty }: {
  value: string; options: string[]; onChange: (v: string) => void; placeholder: string; empty: string;
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {options.length === 0
          ? <div className="px-2 py-1.5 text-sm text-muted-foreground">{empty}</div>
          : options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export default function HomeworkPage() {
  const { currentBranch } = useBranch();
  const { user } = useAuth();

  const { data: items, loading } = useFirestoreCollection<Homework>("homework", currentBranch);
  const { data: classDocs }   = useFirestoreCollection<ClassDoc>("classes", currentBranch);
  const { data: subjectDocs } = useFirestoreCollection<SubjectDoc>("subjects", currentBranch);
  const { data: staffDocs }   = useFirestoreCollection<StaffDoc>("staff", currentBranch);

  const [search,       setSearch]       = useState('');
  const [filterClass,  setFilterClass]  = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  // Period: by the date the homework was given (due date when that's missing).
  const [periodMode,   setPeriodMode]   = useState<'all' | 'today' | 'date' | 'month' | 'year'>('all');
  const [periodDay,    setPeriodDay]    = useState(() => localDateKey());
  const [periodMonth,  setPeriodMonth]  = useState(() => localDateKey().slice(5, 7));
  const [periodYear,   setPeriodYear]   = useState(() => localDateKey().slice(0, 4));
  const [showDialog,   setShowDialog]   = useState(false);
  const [editItem,     setEditItem]     = useState<Homework | null>(null);
  const [form,         setForm]         = useState(EMPTY);
  const [saving,       setSaving]       = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Homework | null>(null);
  const [deleting,     setDeleting]     = useState(false);

  const [viewItem,     setViewItem]     = useState<Homework | null>(null);
  const [reviewing,    setReviewing]    = useState(false);
  const [remarks,      setRemarks]      = useState<Record<string, string>>({});   // unsaved remark text, by student id

  // Total / submitted / status come from the class's students and their ticks.
  const { get: progressOf, progress, loading: progressLoading } = useHomeworkProgress(items, currentBranch);

  const classes = useMemo(() => Array.from(new Set(items.map(i => i.className).filter(Boolean))).sort(), [items]);

  const hwDate = (i: Homework) => i.assignedDate || i.dueDate || '';
  const years = useMemo(() => reportYears(items.map(i => hwDate(i).slice(0, 4))), [items]);
  const inPeriod = useMemo(() => {
    const today = localDateKey();
    return items.filter(i => {
      const d = hwDate(i);
      switch (periodMode) {
        case 'today': return d === today;
        case 'date':  return d === periodDay;
        case 'month': return d.slice(0, 7) === `${periodYear}-${periodMonth}`;
        case 'year':  return d.slice(0, 4) === periodYear;
        default:      return true;
      }
    });
  }, [items, periodMode, periodDay, periodMonth, periodYear]);
  const periodLabel = {
    all: 'All time',
    today: `Today (${localDateKey()})`,
    date: periodDay,
    month: `${MONTH_NAMES[Number(periodMonth) - 1]} ${periodYear}`,
    year: periodYear,
  }[periodMode];
  const periodTag = {
    all: 'all-time', today: localDateKey(), date: periodDay,
    month: `${periodYear}-${periodMonth}`, year: periodYear,
  }[periodMode];

  const filtered = useMemo(() => inPeriod.filter(i => {
    const q = search.toLowerCase();
    const matchSearch  = !q || (i.title ?? '').toLowerCase().includes(q) || (i.teacher ?? '').toLowerCase().includes(q);
    const matchClass   = filterClass  === 'all' || i.className === filterClass;
    const matchStatus  = filterStatus === 'all' || progressOf(i.id).status === filterStatus;
    return matchSearch && matchClass && matchStatus;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [inPeriod, search, filterClass, filterStatus, progress]);
  // Long lists are paged (downloads still include every row).
  const pager = usePaged(filtered, 25);

  const stats = useMemo(() => {
    const statuses = inPeriod.map(i => progressOf(i.id).status);
    return {
      total:     inPeriod.length,
      submitted: statuses.filter(s => s === 'Submitted').length,
      pending:   statuses.filter(s => s === 'Pending').length,
      overdue:   statuses.filter(s => s === 'Overdue').length,
      toCheck:   inPeriod.reduce((n, i) => n + progressOf(i.id).toCheck, 0),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inPeriod, progress]);
  const busy = loading || progressLoading;

  // Dialog dropdown options, from the master lists. A value saved earlier that
  // is no longer in the list is kept as an option so editing doesn't drop it.
  const withCurrent = (opts: string[], current: string) =>
    current && !opts.includes(current) ? [current, ...opts] : opts;
  const uniqueSorted = (names: (string | undefined)[]) =>
    Array.from(new Set(names.map(n => n?.trim()).filter((n): n is string => !!n))).sort((a, b) => a.localeCompare(b));

  const classOptions = useMemo(
    () => withCurrent(uniqueSorted(classDocs.map(c => c.name)), form.className),
    [classDocs, form.className]);
  const subjectOptions = useMemo(() => {
    // Subjects linked to the chosen class; all subjects if none are linked.
    const ids = new Set(classDocs.filter(c => c.name?.trim() === form.className).map(c => c.id));
    const forClass = subjectDocs.filter(s => s.classIds?.some(id => ids.has(id)));
    return withCurrent(subjectNames(forClass.length ? forClass : subjectDocs), form.subject);
  }, [classDocs, subjectDocs, form.className, form.subject]);
  const teacherOptions = useMemo(
    () => withCurrent(uniqueSorted(staffDocs.filter(st => !st.status || st.status === 'Active').map(st => st.name)), form.teacher),
    [staffDocs, form.teacher]);

  const set = (k: keyof typeof EMPTY, v: string) => setForm(prev => ({ ...prev, [k]: v }));

  const openNew = () => { setEditItem(null); setForm({ ...EMPTY, assignedDate: localDateKey() }); setShowDialog(true); };
  const openEdit = (hw: Homework) => {
    setEditItem(hw);
    setForm({ title: hw.title, subject: hw.subject, className: hw.className, teacher: hw.teacher, assignedDate: hw.assignedDate, dueDate: hw.dueDate, description: hw.description });
    setShowDialog(true);
  };

  const handleSave = async () => {
    if (!form.title.trim()) {
      toast({ title: "Title required", variant: "destructive" });
      return;
    }
    if (!form.className) {
      toast({ title: "Class required", description: "Pick the class this homework is for.", variant: "destructive" });
      return;
    }
    if (form.assignedDate && form.dueDate && form.dueDate < form.assignedDate) {
      toast({ title: "Check the dates", description: "Due date is before the assigned date.", variant: "destructive" });
      return;
    }
    const payload = {
      title:        form.title.trim(),
      subject:      form.subject.trim(),
      className:    form.className.trim(),
      teacher:      form.teacher.trim(),
      assignedDate: form.assignedDate,
      dueDate:      form.dueDate,
      description:  form.description.trim(),
    };
    setSaving(true);
    try {
      if (editItem) {
        await updateDocument("homework", editItem.id, payload);
        toast({ title: "Updated", description: payload.title });
      } else {
        await addDocument("homework", { ...payload, branchId: currentBranch });
        toast({ title: "Homework Assigned", description: payload.title });
      }
      setShowDialog(false);
    } catch {
      toast({ title: "Error", description: "Failed to save.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDocument("homework", deleteTarget.id);
      toast({ title: "Deleted", description: `"${deleteTarget.title}" removed.` });
      setDeleteTarget(null);
    } catch {
      toast({ title: "Error", description: "Failed to delete.", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  /** CSV that opens cleanly in Excel (UTF-8 BOM, every cell quoted). */
  const saveCsv = (rows: (string | number)[][], name: string) => {
    const csv = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), name);
  };

  /** One row per homework — what the table shows, for the chosen period and filters. */
  const exportList = () => {
    const rows = filtered.map((h, i) => {
      const p = progressOf(h.id);
      return [i + 1, h.title, h.subject, h.className, h.teacher, h.assignedDate, h.dueDate,
        p.total, p.submitted, p.toCheck, p.total - p.submitted - p.toCheck, p.status];
    });
    saveCsv([
      [`Homework — ${periodLabel}`],
      ['#', 'Title', 'Subject', 'Class', 'Teacher', 'Assigned', 'Due Date', 'Students', 'Verified', 'To Check', 'Not Done', 'Status'],
      ...rows,
    ], `homework-${periodTag}.csv`);
    toast({ title: "Downloaded", description: `${rows.length} homework (${periodLabel}).` });
  };

  /** One row per student per homework — who did what, with Late and the teacher's remark. */
  const exportStudents = () => {
    const label: Record<StudentHomeworkState, string> = { verified: 'Verified', toCheck: 'Ticked - to check', redo: 'Not done - redo', notDone: 'Not ticked' };
    const rows: (string | number)[][] = [];
    filtered.forEach(h => progressOf(h.id).students.forEach(st => rows.push([
      h.assignedDate, h.dueDate, h.title, h.subject, h.className, h.teacher,
      st.rollNo ?? '', st.name, label[st.state], st.late ? 'Late' : '',
      st.doneAt ? new Date(st.doneAt).toLocaleString('en-IN') : '', st.remark ?? '',
    ])));
    saveCsv([
      [`Homework (student-wise) — ${periodLabel}`],
      ['Assigned', 'Due Date', 'Homework', 'Subject', 'Class', 'Teacher', 'Roll No', 'Student', 'Status', 'Late', 'Ticked At', 'Teacher Remark'],
      ...rows,
    ], `homework-students-${periodTag}.csv`);
    toast({ title: "Downloaded", description: `${rows.length} student rows (${periodLabel}).` });
  };

  /**
   * Teacher's check: Verified / Not done for some students (null clears it).
   * Saved on the homework as review.<studentId>.*, so a remark already written stays.
   */
  const saveReview = async (hw: Homework, ids: string[], status: 'verified' | 'notDone' | null) => {
    if (!ids.length) return;
    const at = new Date().toISOString();
    const patch: Record<string, unknown> = {};
    ids.forEach(id => {
      if (status) {
        patch[`review.${id}.status`] = status;
        patch[`review.${id}.by`] = user?.name ?? '';
        patch[`review.${id}.at`] = at;
      } else {
        patch[`review.${id}.status`] = deleteField();
      }
    });
    setReviewing(true);
    try {
      await updateDocument("homework", hw.id, patch);
      if (ids.length > 1) toast({ title: "Verified", description: `${ids.length} students marked as verified.` });
    } catch {
      toast({ title: "Error", description: "Could not save the check.", variant: "destructive" });
    } finally {
      setReviewing(false);
    }
  };

  const saveRemark = async (hw: Homework, st: HomeworkStudent) => {
    const text = (remarks[st.id] ?? st.remark ?? '').trim();
    if (text === (st.remark ?? '')) return;
    try {
      await updateDocument("homework", hw.id, { [`review.${st.id}.remark`]: text || deleteField() });
    } catch {
      toast({ title: "Error", description: "Could not save the remark.", variant: "destructive" });
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Homework" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[#1E2A4A]">Homework</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Assign and track homework submissions</p>
          </div>
          <Button onClick={openNew} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
            <Plus className="h-4 w-4 mr-2" /> Assign Homework
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {[
            { label: 'Total Assigned', value: stats.total,     color: 'text-blue-600' },
            { label: 'Submitted',      value: stats.submitted, color: 'text-green-600' },
            { label: 'Pending',        value: stats.pending,   color: 'text-yellow-600' },
            { label: 'Overdue',        value: stats.overdue,   color: 'text-red-600' },
            { label: 'Ticks to Check', value: stats.toCheck,   color: 'text-amber-600' },
          ].map(s => (
            <Card key={s.label}>
              <CardContent className="p-4">
                {busy
                  ? <Skeleton className="h-7 w-8 mb-1" />
                  : <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
                }
                <p className="text-xs text-muted-foreground">{s.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Filters */}
        <Card>
          <CardContent className="p-4 flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input autoCapitalize="off" className="pl-9" placeholder="Search by title or teacher..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Select value={filterClass} onValueChange={setFilterClass}>
              <SelectTrigger className="w-[150px]"><SelectValue placeholder="All Classes" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Classes</SelectItem>
                {classes.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-[140px]"><SelectValue placeholder="All Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="Pending">Pending</SelectItem>
                <SelectItem value="Submitted">Submitted</SelectItem>
                <SelectItem value="Overdue">Overdue</SelectItem>
              </SelectContent>
            </Select>

            {/* Period: today / one date / month / year */}
            <Select value={periodMode} onValueChange={v => setPeriodMode(v as typeof periodMode)}>
              <SelectTrigger className="w-[140px]" aria-label="Period"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="date">Select Date</SelectItem>
                <SelectItem value="month">Monthly</SelectItem>
                <SelectItem value="year">Yearly</SelectItem>
              </SelectContent>
            </Select>
            {periodMode === 'date' && (
              <Input type="date" className="w-[160px]" value={periodDay} aria-label="Date"
                onChange={e => e.target.value && setPeriodDay(e.target.value)} />
            )}
            {periodMode === 'month' && (
              <Select value={periodMonth} onValueChange={setPeriodMonth}>
                <SelectTrigger className="w-[130px]" aria-label="Month"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MONTH_NAMES.map((m, i) => <SelectItem key={m} value={String(i + 1).padStart(2, '0')}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {(periodMode === 'month' || periodMode === 'year') && (
              <Select value={periodYear} onValueChange={setPeriodYear}>
                <SelectTrigger className="w-[100px]" aria-label="Year"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="gap-2" disabled={busy || filtered.length === 0}>
                  <Download className="h-4 w-4" /> Download <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="cursor-pointer" onClick={exportList}>Homework list (Excel / CSV)</DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={exportStudents}>Student-wise details (Excel / CSV)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </CardContent>
        </Card>

        {/* Table */}
        <Card>
          <CardHeader className="pb-2">
            {loading
              ? <Skeleton className="h-5 w-40" />
              : <CardTitle className="text-base">Homework List ({filtered.length}){periodMode !== 'all' && <span className="ml-2 text-sm font-normal text-muted-foreground">· {periodLabel}</span>}</CardTitle>
            }
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50">
                    {['Title', 'Subject', 'Class', 'Teacher', 'Due Date', 'Submission', 'Status', 'Actions'].map(h => (
                      <th key={h} className="text-left px-4 py-3 font-semibold text-slate-700">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [...Array(4)].map((_, i) => (
                      <tr key={i} className="border-b">
                        {[...Array(8)].map((__, j) => (
                          <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full" /></td>
                        ))}
                      </tr>
                    ))
                  ) : filtered.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-10 text-muted-foreground">No homework found.</td></tr>
                  ) : pager.items.map(hw => { const p = progressOf(hw.id); return (
                    <tr key={hw.id} className="border-b hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#1E2A4A]">{hw.title}</p>
                        <p className="text-xs text-muted-foreground truncate max-w-[160px]">{hw.description}</p>
                      </td>
                      <td className="px-4 py-3">{hw.subject}</td>
                      <td className="px-4 py-3">{hw.className}</td>
                      <td className="px-4 py-3">{hw.teacher}</td>
                      <td className="px-4 py-3">{hw.dueDate}</td>
                      <td className="px-4 py-3">
                        {progressLoading ? <Skeleton className="h-4 w-20" /> : (
                          <button type="button" title="Check students' homework and verify"
                            className="flex items-center gap-1.5 rounded px-1 -mx-1 py-0.5 hover:bg-slate-100"
                            onClick={() => setViewItem(hw)}>
                            <div className="h-1.5 w-16 bg-slate-200 rounded-full overflow-hidden">
                              <div className="h-full bg-[#0D7C8F] rounded-full"
                                style={{ width: p.total > 0 ? `${Math.round((p.submitted / p.total) * 100)}%` : '0%' }} />
                            </div>
                            <span className="text-xs">{p.submitted}/{p.total}</span>
                            {p.toCheck > 0 && (
                              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 whitespace-nowrap">
                                {p.toCheck} to check
                              </span>
                            )}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {STATUS_ICONS[p.status]}
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[p.status]}`}>{p.status}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex gap-2">
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(hw)}>
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => setDeleteTarget(hw)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
            <TablePager pager={pager} label="homework" />
          </CardContent>
        </Card>

        {/* Add / Edit Dialog */}
        <Dialog open={showDialog} onOpenChange={v => !v && setShowDialog(false)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{editItem ? 'Edit Homework' : 'Assign Homework'}</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-4 py-2">
              <div className="col-span-2 space-y-1.5">
                <Label>Title *</Label>
                <Input value={form.title} onChange={e => set('title', e.target.value)} placeholder="Homework title..." />
              </div>
              <div className="space-y-1.5">
                <Label>Class *</Label>
                <OptionSelect value={form.className} options={classOptions} onChange={v => set('className', v)} placeholder="Select class" empty="No classes added yet" />
              </div>
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <OptionSelect value={form.subject} options={subjectOptions} onChange={v => set('subject', v)} placeholder="Select subject" empty="No subjects added yet" />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Teacher</Label>
                <OptionSelect value={form.teacher} options={teacherOptions} onChange={v => set('teacher', v)} placeholder="Select teacher" empty="No staff added yet" />
              </div>
              <div className="space-y-1.5">
                <Label>Assigned Date</Label>
                <Input type="date" value={form.assignedDate} onChange={e => set('assignedDate', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Due Date</Label>
                <Input type="date" value={form.dueDate} onChange={e => set('dueDate', e.target.value)} />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Description / Instructions</Label>
                <Textarea rows={3} value={form.description} onChange={e => set('description', e.target.value)} placeholder="Describe the homework task..." />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
              <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : editItem ? 'Update' : 'Assign'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Check homework: the student's tick is only a claim — the teacher verifies it */}
        <Dialog open={!!viewItem} onOpenChange={v => { if (!v) { setViewItem(null); setRemarks({}); } }}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{viewItem?.title}</DialogTitle>
            </DialogHeader>
            {viewItem && (() => {
              const p = progressOf(viewItem.id);
              const rows = [...p.students].sort((x, y) => STATE_UI[x.state].order - STATE_UI[y.state].order || x.name.localeCompare(y.name));
              const count = (st: StudentHomeworkState) => p.students.filter(r => r.state === st).length;
              const ticked = p.students.filter(r => r.state === 'toCheck').map(r => r.id);
              return (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    {viewItem.className ? `Class ${viewItem.className}` : 'All classes'}
                    {viewItem.dueDate ? ` · Due ${viewItem.dueDate}` : ''} · {p.submitted}/{p.total} verified
                  </p>

                  {p.total === 0 ? (
                    <p className="text-sm text-muted-foreground">No active students found in this class.</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {(['toCheck', 'verified', 'redo', 'notDone'] as StudentHomeworkState[]).map(st => (
                            <span key={st} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATE_UI[st].cls}`}>
                              {STATE_UI[st].label}: {count(st)}
                            </span>
                          ))}
                        </div>
                        <Button size="sm" className="h-8 bg-green-600 hover:bg-green-700 gap-1.5"
                          disabled={!ticked.length || reviewing} onClick={() => saveReview(viewItem, ticked, 'verified')}>
                          {reviewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          Verify all ticked ({ticked.length})
                        </Button>
                      </div>

                      <ul className="max-h-[50vh] overflow-y-auto divide-y rounded-md border text-sm">
                        {rows.map(st => (
                          <li key={st.id} className="px-3 py-2 flex flex-wrap sm:flex-nowrap items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium">
                                {st.name}
                                {st.rollNo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{st.rollNo}</span>}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${STATE_UI[st.state].cls}`}>{STATE_UI[st.state].label}</span>
                                {st.late && <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-medium text-orange-700">Late</span>}
                              </div>
                            </div>
                            <Input
                              className="h-8 w-full sm:w-44 text-xs"
                              placeholder="Remark (optional)"
                              value={remarks[st.id] ?? st.remark ?? ''}
                              onChange={e => setRemarks(r => ({ ...r, [st.id]: e.target.value }))}
                              onBlur={() => saveRemark(viewItem, st)}
                              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                            />
                            <div className="flex gap-1 shrink-0">
                              <Button variant="outline" size="icon" disabled={reviewing}
                                title={st.state === 'verified' ? 'Undo verified' : 'Verified — work is done'}
                                className={`h-8 w-8 ${st.state === 'verified' ? 'bg-green-600 text-white border-green-600 hover:bg-green-700 hover:text-white' : 'text-green-600 hover:bg-green-50 hover:text-green-700'}`}
                                onClick={() => saveReview(viewItem, [st.id], st.state === 'verified' ? null : 'verified')}>
                                <Check className="h-4 w-4" />
                              </Button>
                              <Button variant="outline" size="icon" disabled={reviewing}
                                title={st.state === 'redo' ? 'Undo not done' : 'Not done — student must redo'}
                                className={`h-8 w-8 ${st.state === 'redo' ? 'bg-red-600 text-white border-red-600 hover:bg-red-700 hover:text-white' : 'text-red-600 hover:bg-red-50 hover:text-red-700'}`}
                                onClick={() => saveReview(viewItem, [st.id], st.state === 'redo' ? null : 'notDone')}>
                                <X className="h-4 w-4" />
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <p className="text-xs text-muted-foreground">
                    A student's tick only means they say it's done. Check the notebook, then press ✓ Verified or ✗ Not done.
                    Only verified students count as submitted. A tick after the due date shows as Late.
                  </p>
                </div>
              );
            })()}
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation */}
        <Dialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Delete Homework</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete <span className="font-semibold text-foreground">&quot;{deleteTarget?.title}&quot;</span>? This cannot be undone.
            </p>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
                {deleting ? 'Deleting…' : 'Delete'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </main>
    </div>
  );
}
