"use client";

/**
 * Lesson Plans with an approval flow (see lib/lessonPlanFlow.ts):
 * teachers write plans and Submit for Approval → admins Approve or Send Back
 * with a note → the teacher marks it Completed after the class. Admins are
 * told of plans waiting, and teachers of the result, through the header bell.
 */

import { useEffect, useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { Plus, Search, FileText, Edit, Trash2, BookOpen, Clock, User, Send, Check, Undo2, CheckCheck, Hourglass } from 'lucide-react';
import { SharedHeader } from "@/components/layout/shared-header";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument, deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { CLASSES, classLabel } from "@/config/academics";
import { useClassSubjects } from "@/hooks/use-class-subjects";
import { useAuth } from "@/lib/auth-context";
import { findStaffByEmail } from "@/lib/teacherSetup";
import { teaches } from "@/lib/subjects";
import { can, isAdminRole, ownsPlan, PLAN_STATUSES, STATUS_COLORS, type PlanStatus, type Viewer } from "@/lib/lessonPlanFlow";

interface LessonPlan {
  id: string;
  title: string;
  subject: string;
  className: string;
  teacher: string;
  teacherId?: string;
  date: string;
  duration: string;
  status: PlanStatus;
  objectives: string;
  topics: string;
  branchId: string;
  createdBy?: string;
  submittedAt?: string;
  submittedBy?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  completedAt?: string;
}

interface StaffDoc { id: string; name: string; email?: string; role?: string; status?: string; subjects?: string[] }

const EMPTY_FORM = {
  title: '', subject: '', className: '', teacher: '', teacherId: '',
  date: '', duration: '45 min', objectives: '', topics: '',
};

const fmtWhen = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

export default function LessonPlansPage() {
  const { currentBranch } = useBranch();
  const { data: plans, loading } = useFirestoreCollection<LessonPlan>("lessonPlans", currentBranch);
  const { data: staff } = useFirestoreCollection<StaffDoc>("staff", currentBranch);
  const { user } = useAuth();

  const isAdmin = isAdminRole(user?.role);
  const me = user?.role === "teacher" ? findStaffByEmail(staff, user.email) : null;
  const viewer: Viewer = { uid: user?.uid, role: user?.role, staffId: me?.id, staffName: me?.name };
  const myName = user?.name ?? user?.email ?? "";

  const [search,         setSearch]         = useState('');
  const [filterSubject,  setFilterSubject]  = useState('all');
  const [filterStatus,   setFilterStatus]   = useState('all');
  const [filterClass,    setFilterClass]    = useState('all');
  const [showDialog,     setShowDialog]     = useState(false);
  const [editPlan,       setEditPlan]       = useState<LessonPlan | null>(null);
  const [form,           setForm]           = useState(EMPTY_FORM);
  const [saving,         setSaving]         = useState(false);
  const [deleteTarget,   setDeleteTarget]   = useState<LessonPlan | null>(null);
  const [deleting,       setDeleting]       = useState(false);
  const [sendBack,       setSendBack]       = useState<LessonPlan | null>(null);
  const [sendBackNote,   setSendBackNote]   = useState('');
  const [busyId,         setBusyId]         = useState<string | null>(null);

  // ?status=Pending%20Approval (from a notification) opens that filter.
  useEffect(() => {
    const st = new URLSearchParams(window.location.search).get("status");
    if (st && (PLAN_STATUSES as readonly string[]).includes(st)) setFilterStatus(st);
  }, []);

  // Teachers see their own plans; admins see everyone's.
  const visible = useMemo(() => (isAdmin ? plans : plans.filter(p => ownsPlan(p, viewer))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plans, isAdmin, viewer.uid, viewer.staffId, viewer.staffName]);

  const subjects = useMemo(() => Array.from(new Set(visible.map(p => p.subject).filter(Boolean))).sort(), [visible]);
  const classes  = useMemo(() => Array.from(new Set(visible.map(p => p.className).filter(Boolean))).sort(), [visible]);

  const filtered = useMemo(() => visible.filter(p => {
    const q = search.toLowerCase();
    const matchSearch  = !q || p.title.toLowerCase().includes(q) || (p.teacher ?? '').toLowerCase().includes(q);
    const matchSubject = filterSubject === 'all' || p.subject === filterSubject;
    const matchStatus  = filterStatus  === 'all' || (p.status ?? 'Draft') === filterStatus;
    const matchClass   = filterClass   === 'all' || p.className === filterClass;
    return matchSearch && matchSubject && matchStatus && matchClass;
  }).sort((a, b) =>
    // Waiting for approval first (for admins), then newest date.
    Number(b.status === 'Pending Approval') - Number(a.status === 'Pending Approval') || (b.date ?? '').localeCompare(a.date ?? '')),
  [visible, search, filterSubject, filterStatus, filterClass]);
  // Long lists are paged, 25 rows per page.
  const pager = usePaged(filtered, 25);

  const stats = useMemo(() => ({
    total:     visible.length,
    pending:   visible.filter(p => p.status === 'Pending Approval').length,
    approved:  visible.filter(p => p.status === 'Approved').length,
    draft:     visible.filter(p => !p.status || p.status === 'Draft').length,
    sentBack:  visible.filter(p => p.status === 'Sent Back').length,
    completed: visible.filter(p => p.status === 'Completed').length,
  }), [visible]);

  // A teacher's plan is always their own.
  const openNew = () => {
    setEditPlan(null);
    setForm({ ...EMPTY_FORM, teacher: me?.name ?? '', teacherId: me?.id ?? '' });
    setShowDialog(true);
  };
  const openEdit = (plan: LessonPlan) => {
    setEditPlan(plan);
    setForm({
      title: plan.title, subject: plan.subject, className: plan.className, teacher: plan.teacher, teacherId: plan.teacherId ?? '',
      date: plan.date, duration: plan.duration, objectives: plan.objectives, topics: plan.topics,
    });
    setShowDialog(true);
  };

  const set = (k: string, v: string) => setForm(prev => ({ ...prev, [k]: v }));

  // Class 1–12, then that class's subjects from Academics → Subjects. A plan
  // saved earlier with typed-in values keeps them (they're added to the lists).
  const classOptions = useMemo(() => {
    const list = CLASSES.map(c => classLabel(c));
    return form.className && !list.includes(form.className) ? [form.className, ...list] : list;
  }, [form.className]);
  const { options: subjectOptions, optionsFor } = useClassSubjects(form.className, undefined, form.subject ? [form.subject] : []);
  // Teachers from the Staff Directory — those who teach the chosen subject first.
  const teacherGroups = useMemo(() => {
    const active = staff
      .filter(t => t.role === "Teacher" && t.status !== "Inactive" && t.name?.trim())
      .sort((a, b) => a.name.localeCompare(b.name));
    const match = form.subject ? active.filter(t => teaches(t, form.subject)) : [];
    const others = active.filter(t => !match.includes(t));
    const names = new Set(active.map(t => t.name));
    const legacy = form.teacher && !names.has(form.teacher) ? form.teacher : null;
    return { match, others, legacy };
  }, [staff, form.subject, form.teacher]);
  const pickTeacher = (name: string) =>
    setForm(prev => ({ ...prev, teacher: name, teacherId: staff.find(t => t.name === name)?.id ?? '' }));

  const changeClass = (cls: string) => setForm(prev => ({
    ...prev, className: cls,
    subject: optionsFor(cls).includes(prev.subject) ? prev.subject : '',
  }));

  // ── Save from the form ─────────────────────────────────────────────────
  // mode: "draft" (save only), "submit" (teacher → admin), "approve" (admin).
  const handleSave = async (mode: "draft" | "submit" | "approve") => {
    if (!form.title.trim()) {
      toast({ title: "Title required", variant: "destructive" });
      return;
    }
    if (mode !== "draft" && (!form.className || !form.subject || !form.date)) {
      toast({ title: "Class, subject and date are needed", description: "Fill them in before sending the plan.", variant: "destructive" });
      return;
    }
    const now = new Date().toISOString();
    const content = {
      title: form.title.trim(), subject: form.subject.trim(), className: form.className.trim(),
      teacher: form.teacher.trim(), teacherId: form.teacherId,
      date: form.date, duration: form.duration, objectives: form.objectives.trim(), topics: form.topics.trim(),
    };
    const flow: Partial<LessonPlan> =
      mode === "submit"  ? { status: "Pending Approval" as PlanStatus, submittedAt: now, submittedBy: myName, reviewNote: "" } :
      mode === "approve" ? { status: "Approved" as PlanStatus, reviewedAt: now, reviewedBy: myName, reviewNote: "" } :
      editPlan ? {} : { status: "Draft" as PlanStatus };
    setSaving(true);
    try {
      if (editPlan) {
        await updateDocument("lessonPlans", editPlan.id, { ...content, ...flow });
      } else {
        await addDocument("lessonPlans", { ...content, ...flow, createdBy: user?.uid ?? "", branchId: currentBranch });
      }
      toast({
        title: mode === "submit" ? "Sent for approval" : mode === "approve" ? "Plan approved" : editPlan ? "Updated" : "Saved as draft",
        description: mode === "submit" ? "The admin has been notified." : form.title.trim(),
      });
      setShowDialog(false);
    } catch {
      toast({ title: "Error", description: "Failed to save.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // ── Row actions ────────────────────────────────────────────────────────
  const act = async (plan: LessonPlan, changes: Partial<LessonPlan>, message: string) => {
    setBusyId(plan.id);
    try {
      await updateDocument("lessonPlans", plan.id, changes);
      toast({ title: message, description: plan.title });
    } catch {
      toast({ title: "Error", description: "Could not update the plan.", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };
  const submitPlan = (p: LessonPlan) => {
    if (!p.className || !p.subject || !p.date) {
      toast({ title: "Complete the plan first", description: "Class, subject and date are needed. Edit the plan, then submit.", variant: "destructive" });
      return;
    }
    act(p, { status: "Pending Approval", submittedAt: new Date().toISOString(), submittedBy: myName, reviewNote: "" }, "Sent for approval");
  };
  const approvePlan = (p: LessonPlan) =>
    act(p, { status: "Approved", reviewedAt: new Date().toISOString(), reviewedBy: myName, reviewNote: "" }, "Plan approved — the teacher has been notified");
  const completePlan = (p: LessonPlan) =>
    act(p, { status: "Completed", completedAt: new Date().toISOString() }, "Marked as completed");
  const confirmSendBack = async () => {
    if (!sendBack) return;
    if (!sendBackNote.trim()) {
      toast({ title: "Add a note", description: "Tell the teacher what to change.", variant: "destructive" });
      return;
    }
    await act(sendBack, { status: "Sent Back", reviewedAt: new Date().toISOString(), reviewedBy: myName, reviewNote: sendBackNote.trim() },
      "Sent back — the teacher has been notified");
    setSendBack(null);
    setSendBackNote('');
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDocument("lessonPlans", deleteTarget.id);
      toast({ title: "Deleted", description: `"${deleteTarget.title}" removed.` });
      setDeleteTarget(null);
    } catch {
      toast({ title: "Error", description: "Failed to delete.", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  // What the form's buttons can do for this plan.
  const formPlan = editPlan ?? { status: "Draft" as PlanStatus, createdBy: user?.uid, teacherId: form.teacherId, teacher: form.teacher };
  const formCanSubmit  = !isAdmin && (editPlan ? can.submit(formPlan, viewer) || editPlan.status === "Pending Approval" : true);
  const formCanApprove = isAdmin && (!editPlan || can.review(formPlan, viewer));

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Lesson Plans" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-[#1E2A4A]">Lesson Plans</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {isAdmin
                ? "Teachers submit plans for approval. Approve them, or send them back with a note."
                : "Write your plan and submit it for approval. You'll be notified when it's approved or sent back."}
            </p>
          </div>
          <Button onClick={openNew} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
            <Plus className="h-4 w-4 mr-2" /> Add Lesson Plan
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            { label: 'Total Plans',      value: stats.total,     icon: FileText,  color: 'text-blue-600',   status: 'all' },
            { label: 'Waiting Approval', value: stats.pending,   icon: Hourglass, color: 'text-orange-600', status: 'Pending Approval' },
            { label: 'Approved',         value: stats.approved,  icon: BookOpen,  color: 'text-green-600',  status: 'Approved' },
            { label: 'Draft',           value: stats.draft,     icon: Edit,      color: 'text-yellow-600', status: 'Draft' },
            { label: 'Sent Back',       value: stats.sentBack,  icon: Undo2,     color: 'text-red-600',    status: 'Sent Back' },
            { label: 'Completed',        value: stats.completed, icon: Clock,     color: 'text-gray-600',   status: 'Completed' },
          ].map(s => (
            <Card key={s.label} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setFilterStatus(s.status)}>
              <CardContent className="p-4 flex items-center gap-3">
                <s.icon className={`h-8 w-8 ${s.color}`} />
                <div>
                  {loading ? <Skeleton className="h-7 w-8 mb-1" /> : <p className="text-2xl font-bold">{s.value}</p>}
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                </div>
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
            <Select value={filterSubject} onValueChange={setFilterSubject}>
              <SelectTrigger className="w-[160px]"><SelectValue placeholder="All Subjects" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Subjects</SelectItem>
                {subjects.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-[170px]"><SelectValue placeholder="All Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                {PLAN_STATUSES.map(st => <SelectItem key={st} value={st}>{st}</SelectItem>)}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        {/* Table */}
        <Card>
          <CardHeader className="pb-2">
            {loading ? <Skeleton className="h-5 w-40" /> : <CardTitle className="text-base">Lesson Plans ({filtered.length})</CardTitle>}
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50">
                    {['Title', 'Subject', 'Class', 'Teacher', 'Date', 'Duration', 'Status', 'Actions'].map(h => (
                      <th key={h} className={`${h === 'Actions' ? 'text-right' : 'text-left'} px-4 py-3 font-semibold text-slate-700`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [...Array(5)].map((_, i) => (
                      <tr key={i} className="border-b">
                        {[...Array(8)].map((__, j) => <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full" /></td>)}
                      </tr>
                    ))
                  ) : filtered.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-10 text-muted-foreground">No lesson plans found.</td></tr>
                  ) : pager.items.map(plan => {
                    const st = plan.status ?? 'Draft';
                    const busy = busyId === plan.id;
                    return (
                      <tr key={plan.id} className={`border-b hover:bg-slate-50 transition-colors ${st === 'Pending Approval' && isAdmin ? 'bg-orange-50/40' : ''}`}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#1E2A4A]">{plan.title}</p>
                          <p className="text-xs text-muted-foreground truncate max-w-[180px]">{plan.topics}</p>
                        </td>
                        <td className="px-4 py-3">{plan.subject}</td>
                        <td className="px-4 py-3">{plan.className}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5"><User className="h-3 w-3 text-muted-foreground" />{plan.teacher}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{plan.date}</td>
                        <td className="px-4 py-3">{plan.duration}</td>
                        <td className="px-4 py-3 min-w-[150px]">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${STATUS_COLORS[st] ?? ''}`}>{st}</span>
                          {st === 'Pending Approval' && plan.submittedAt && (
                            <p className="text-[10px] text-muted-foreground mt-1">Sent {fmtWhen(plan.submittedAt)}</p>
                          )}
                          {(st === 'Approved' || st === 'Completed') && plan.reviewedBy && (
                            <p className="text-[10px] text-muted-foreground mt-1">Approved by {plan.reviewedBy}{plan.reviewedAt ? `, ${fmtWhen(plan.reviewedAt)}` : ""}</p>
                          )}
                          {st === 'Sent Back' && plan.reviewNote && (
                            <p className="text-[11px] text-red-700 mt-1 max-w-[220px]" title={plan.reviewNote}>
                              <span className="font-semibold">Note:</span> {plan.reviewNote}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-3">
                          {/* Workflow buttons — may wrap on narrow screens */}
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {can.submit(plan, viewer) && (
                              <Button size="sm" className="h-7 gap-1 bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 text-xs" disabled={busy} onClick={() => submitPlan(plan)}>
                                <Send className="h-3 w-3" /> Submit
                              </Button>
                            )}
                            {can.review(plan, viewer) && (
                              <>
                                <Button size="sm" className="h-7 gap-1 bg-green-600 hover:bg-green-700 text-xs" disabled={busy} onClick={() => approvePlan(plan)}>
                                  <Check className="h-3 w-3" /> Approve
                                </Button>
                                {st === 'Pending Approval' && (
                                  <Button size="sm" variant="outline" className="h-7 gap-1 text-xs text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700" disabled={busy}
                                    onClick={() => { setSendBack(plan); setSendBackNote(''); }}>
                                    <Undo2 className="h-3 w-3" /> Send Back
                                  </Button>
                                )}
                              </>
                            )}
                            {can.complete(plan, viewer) && (
                              <Button size="sm" variant="outline" className="h-7 gap-1 text-xs text-blue-700 border-blue-200 hover:bg-blue-50 hover:text-blue-800" disabled={busy} onClick={() => completePlan(plan)}>
                                <CheckCheck className="h-3 w-3" /> Completed
                              </Button>
                            )}
                          </div>
                          {/* Edit + Delete in a fixed slot at the end, so they line up on every row */}
                          <div className="flex items-center gap-1 flex-shrink-0">
                            {can.edit(plan, viewer) ? (
                              <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit" onClick={() => openEdit(plan)}>
                                <Edit className="h-3.5 w-3.5" />
                              </Button>
                            ) : <span className="h-7 w-7" aria-hidden />}
                            {can.delete(plan, viewer) ? (
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500 hover:text-red-600" title="Delete" onClick={() => setDeleteTarget(plan)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            ) : <span className="h-7 w-7" aria-hidden />}
                          </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePager pager={pager} label="lesson plans" />
          </CardContent>
        </Card>

        {/* Add / Edit Dialog */}
        <Dialog open={showDialog} onOpenChange={v => !v && !saving && setShowDialog(false)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{editPlan ? 'Edit Lesson Plan' : 'Add New Lesson Plan'}</DialogTitle>
              {editPlan?.status === 'Sent Back' && editPlan.reviewNote && (
                <DialogDescription className="text-red-700">
                  Sent back by {editPlan.reviewedBy || "admin"}: {editPlan.reviewNote}
                </DialogDescription>
              )}
            </DialogHeader>
            <div className="grid grid-cols-2 gap-4 py-2">
              <div className="col-span-2 space-y-1.5">
                <Label>Title *</Label>
                <Input value={form.title} onChange={e => set('title', e.target.value)} placeholder="Lesson title..." />
              </div>
              <div className="space-y-1.5">
                <Label>Class</Label>
                <Select value={form.className} onValueChange={changeClass}>
                  <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                  <SelectContent>{classOptions.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Select value={form.subject} onValueChange={v => set('subject', v)} disabled={!form.className}>
                  <SelectTrigger><SelectValue placeholder={form.className ? "Select subject" : "Pick class first"} /></SelectTrigger>
                  <SelectContent>{subjectOptions.map(sub => <SelectItem key={sub} value={sub}>{sub}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Teacher</Label>
                {/* A teacher's plans are their own; admins choose. */}
                <Select value={form.teacher} onValueChange={pickTeacher} disabled={!isAdmin && !!me}>
                  <SelectTrigger><SelectValue placeholder="Select teacher" /></SelectTrigger>
                  <SelectContent>
                    {teacherGroups.legacy && <SelectItem value={teacherGroups.legacy}>{teacherGroups.legacy}</SelectItem>}
                    {teacherGroups.match.length > 0 && (
                      <SelectGroup>
                        <SelectLabel className="text-xs">Teaches {form.subject}</SelectLabel>
                        {teacherGroups.match.map(t => <SelectItem key={t.id} value={t.name}>{t.name}</SelectItem>)}
                      </SelectGroup>
                    )}
                    {teacherGroups.match.length > 0 && teacherGroups.others.length > 0 && <SelectSeparator />}
                    {teacherGroups.others.length > 0 && (
                      <SelectGroup>
                        {teacherGroups.match.length > 0 && <SelectLabel className="text-xs text-muted-foreground">Other teachers</SelectLabel>}
                        {teacherGroups.others.map(t => <SelectItem key={t.id} value={t.name}>{t.name}</SelectItem>)}
                      </SelectGroup>
                    )}
                    {!teacherGroups.match.length && !teacherGroups.others.length && !teacherGroups.legacy && (
                      <SelectItem value="__none" disabled>No teachers in Staff Directory</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={e => set('date', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Duration</Label>
                <Select value={form.duration} onValueChange={v => set('duration', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30 min">30 min</SelectItem>
                    <SelectItem value="45 min">45 min</SelectItem>
                    <SelectItem value="60 min">60 min</SelectItem>
                    <SelectItem value="90 min">90 min</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <p className="h-10 flex items-center">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[editPlan?.status ?? 'Draft']}`}>{editPlan?.status ?? 'Draft'}</span>
                </p>
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Topics Covered</Label>
                <Input value={form.topics} onChange={e => set('topics', e.target.value)} placeholder="e.g. Variables, Expressions, Equations" />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Learning Objectives</Label>
                <Textarea rows={3} value={form.objectives} onChange={e => set('objectives', e.target.value)} placeholder="What students will learn from this lesson..." />
              </div>
            </div>
            <DialogFooter className="gap-2 flex-wrap">
              <Button variant="outline" onClick={() => setShowDialog(false)} disabled={saving}>Cancel</Button>
              <Button variant="outline" onClick={() => handleSave("draft")} disabled={saving}>
                {saving ? 'Saving…' : editPlan ? 'Save Changes' : 'Save as Draft'}
              </Button>
              {formCanSubmit && (
                <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 gap-1.5" onClick={() => handleSave("submit")} disabled={saving}>
                  <Send className="h-4 w-4" /> {editPlan?.status === 'Pending Approval' ? 'Save & Resubmit' : 'Save & Submit for Approval'}
                </Button>
              )}
              {formCanApprove && (
                <Button className="bg-green-600 hover:bg-green-700 gap-1.5" onClick={() => handleSave("approve")} disabled={saving}>
                  <Check className="h-4 w-4" /> Save & Approve
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Send back with a note */}
        <Dialog open={!!sendBack} onOpenChange={v => { if (!v && !busyId) setSendBack(null); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Send back to {sendBack?.teacher || "teacher"}</DialogTitle>
              <DialogDescription>&quot;{sendBack?.title}&quot; — tell the teacher what to change. They&apos;ll be notified and can resubmit.</DialogDescription>
            </DialogHeader>
            <Textarea rows={4} value={sendBackNote} onChange={e => setSendBackNote(e.target.value)}
              placeholder="e.g. Add two worked examples and a short class test at the end." />
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setSendBack(null)} disabled={!!busyId}>Cancel</Button>
              <Button className="bg-red-600 hover:bg-red-700 gap-1.5" onClick={confirmSendBack} disabled={!!busyId || !sendBackNote.trim()}>
                <Undo2 className="h-4 w-4" /> Send Back
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation */}
        <Dialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Delete Lesson Plan</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete <span className="font-semibold text-foreground">&quot;{deleteTarget?.title}&quot;</span>? This cannot be undone.
            </p>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </main>
    </div>
  );
}
