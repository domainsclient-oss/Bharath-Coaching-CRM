"use client";

import { useState, useMemo, useRef, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { CUSTOM_TEMPLATE, WHATSAPP_TEMPLATES } from "@/lib/whatsappTemplates";
import {
  MessageSquare, Send, Users, CheckCheck, Clock, Search, Filter,
  Plus, Trash2, Edit, AlertCircle, UsersRound, X, Check, ExternalLink, XCircle,
} from 'lucide-react';
import { SharedHeader } from "@/components/layout/shared-header";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument, deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import {
  useWhatsappAudience, NUMBER_KINDS, kindsLabel, contactKey,
  type NumberKind, type Recipient, type AudienceGroup,
} from "@/hooks/useWhatsappAudience";

interface ScheduledMessage {
  id: string;
  template: string;
  group: string;
  scheduledFor: string;
  message: string;
  status: 'Scheduled' | 'Sent' | 'Cancelled';
  recipientCount: number;
  /** Hand-picked recipients; absent when the whole group was chosen (then the group's live members are used). */
  recipientIds?: string[];
  branchId: string;
}

const SCHEDULE_COLORS: Record<ScheduledMessage['status'], string> = {
  Scheduled: 'bg-blue-100 text-blue-700',
  Sent:      'bg-green-100 text-green-700',
  Cancelled: 'bg-red-100 text-red-700',
};

/** "2026-09-11T14:30" as something a person reads. */
const formatWhen = (value?: string): string => {
  if (!value) return '—';
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return value;
  return when.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
};

/**
 * When a broadcast was sent, as a number to sort by (newest first). Uses the
 * saved timestamp; older rows fall back to reading the "25/11/26, 2:30 pm" text.
 * A just-sent row whose timestamp is still on its way counts as now.
 */
const logTime = (l: { createdAt?: unknown; sentAt?: string }): number => {
  const c = l.createdAt as { toMillis?: () => number; seconds?: number } | null | undefined;
  if (c && typeof c.toMillis === 'function') return c.toMillis();
  if (c && typeof c.seconds === 'number') return c.seconds * 1000;
  const m = (l.sentAt ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s*(\d{1,2}):(\d{2})\s*([ap]m)?/i);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    let hour = Number(m[4]) % 12;
    if (m[6]?.toLowerCase() === 'pm') hour += 12; else if (!m[6]) hour = Number(m[4]);
    return new Date(year, Number(m[2]) - 1, Number(m[1]), hour, Number(m[5])).getTime();
  }
  return Date.now();
};

/** Now, as a datetime-local value ("2026-11-25T14:30"). */
const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

interface BroadcastLog {
  id: string;
  template: string;
  group: string;
  sentCount: number;
  sentAt: string;
  status: 'Sent' | 'Pending' | 'Failed';
  branchId: string;
}

const TEMPLATES = WHATSAPP_TEMPLATES;

/** Group filter values besides a group id. */
const ALL = 'all';
const CONTACTS = 'contacts';

const CONTACT_BLANK = { name: '', phone: '', groupDocId: '' };
const NO_GROUP = '__none__';

const firstName = (s?: string) => (s ?? '').trim().split(/\s+/)[0] ?? '';

export default function WhatsAppBroadcastPage() {
  const { currentBranch } = useBranch();

  const { recipients, groups, loading: recipientsLoading } = useWhatsappAudience(currentBranch);
  const { data: logs,       loading: logsLoading }       = useFirestoreCollection<BroadcastLog>("broadcastHistory", currentBranch);
  // Newest broadcast first, searchable (template, group, date, status), paged.
  const [historySearch, setHistorySearch] = useState('');
  const sortedLogs = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return logs
      .filter(l => !q || [l.template, l.group, l.sentAt, l.status, `${l.sentCount}`].some(v => String(v ?? '').toLowerCase().includes(q)))
      .sort((a, b) => logTime(b) - logTime(a));
  }, [logs, historySearch]);
  const historyPage = usePaged(sortedLogs, 25, historySearch);
  const { data: scheduled, loading: scheduledLoading }   = useFirestoreCollection<ScheduledMessage>("scheduledMessages", currentBranch);
  // Templates saved on the Message Templates page, offered after the ready-made ones.
  const { data: savedTemplates } = useFirestoreCollection<{ id: string; name: string; body: string }>("whatsappTemplates", currentBranch);
  const allTemplates = useMemo(() => [
    ...TEMPLATES,
    ...savedTemplates.filter(t => t.name?.trim() && t.body).map(t => ({ id: `saved:${t.id}`, name: t.name.trim(), body: t.body })),
  ], [savedTemplates]);

  // Bottom card: scheduled messages or sent history (?tab=scheduled opens the first).
  const [historyTab, setHistoryTab] = useState<'scheduled' | 'history'>('history');
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'scheduled') setHistoryTab('scheduled');
  }, []);

  // Send now, or save to send later.
  const [sendMode,          setSendMode]          = useState<'now' | 'later'>('now');
  const [scheduleAt,        setScheduleAt]        = useState('');
  const [savingSchedule,    setSavingSchedule]    = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);   // changing a scheduled message
  const [sendingScheduleId, setSendingScheduleId] = useState<string | null>(null);   // sending one → marked Sent after
  const [deleteSchedule,    setDeleteSchedule]    = useState<ScheduledMessage | null>(null);

  const composeRef = useRef<HTMLDivElement>(null);

  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [message,          setMessage]          = useState('');
  const [groupFilter,      setGroupFilter]      = useState(ALL);
  const [kinds,            setKinds]            = useState<Set<NumberKind>>(new Set(NUMBER_KINDS.map(k => k.kind)));
  const [search,           setSearch]           = useState('');
  const [selected,         setSelected]         = useState<Set<string>>(new Set());

  // Sending: one chat per click, so the browser never blocks a pop-up.
  const [queue,      setQueue]      = useState<Recipient[] | null>(null);
  const [opened,     setOpened]     = useState<Set<string>>(new Set());
  const [queueLabel, setQueueLabel] = useState('');

  // Contacts
  const [showContactDialog, setShowContactDialog] = useState(false);
  const [editContactId,     setEditContactId]     = useState<string | null>(null);
  const [contactForm,       setContactForm]       = useState(CONTACT_BLANK);
  const [savingContact,     setSavingContact]     = useState(false);
  const [deleteTarget,      setDeleteTarget]      = useState<Recipient | null>(null);
  const [deleting,          setDeleting]          = useState(false);

  // Saved groups
  const [groupDialog,     setGroupDialog]     = useState<null | { mode: 'save' | 'rename' }>(null);
  const [groupName,       setGroupName]       = useState('');
  const [groupTarget,     setGroupTarget]     = useState(NO_GROUP);   // existing saved group to add to
  const [savingGroup,     setSavingGroup]     = useState(false);
  const [deleteGroup,     setDeleteGroup]     = useState<AudienceGroup | null>(null);

  const savedGroups  = useMemo(() => groups.filter(g => g.type === 'saved'), [groups]);
  const activeGroup  = useMemo(() => groups.find(g => g.id === groupFilter) ?? null, [groups, groupFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const inGroup = activeGroup ? new Set(activeGroup.members.map(m => m.id)) : null;
    return recipients.filter(r => {
      if (groupFilter === CONTACTS && r.source !== 'contact') return false;
      if (inGroup && !inGroup.has(r.id)) return false;
      if (r.source === 'student' && !r.kinds.some(k => kinds.has(k))) return false;
      if (!q) return true;
      return [r.name, r.parentName, r.phone, r.className].some(v => v?.toLowerCase().includes(q));
    });
  }, [recipients, activeGroup, groupFilter, kinds, search]);

  // Long lists are paged; "Select All" still covers every matching number, not just this page.
  const numberPage = usePaged(filtered, 25);

  const selectedRecipients = useMemo(() => recipients.filter(r => selected.has(r.id)), [recipients, selected]);

  const dueNow = useMemo(() => {
    const now = new Date();
    return scheduled.filter(s => s.status === 'Scheduled' && new Date(s.scheduledFor) <= now);
  }, [scheduled]);

  const stats = useMemo(() => ({
    total:    logs.length,
    sent:     logs.reduce((a, l) => a + (l.sentCount ?? 0), 0),
    pending:  scheduled.filter(s => s.status === 'Scheduled').length,
  }), [logs, scheduled]);

  const allShownSelected = filtered.length > 0 && filtered.every(r => selected.has(r.id));
  const toggleAll = () => setSelected(prev => {
    const next = new Set(prev);
    filtered.forEach(r => allShownSelected ? next.delete(r.id) : next.add(r.id));
    return next;
  });
  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleKind = (k: NumberKind) => setKinds(prev => {
    const next = new Set(prev);
    if (next.has(k)) { if (next.size > 1) next.delete(k); } else next.add(k);
    return next;
  });

  const onTemplateChange = (templateId: string) => {
    setSelectedTemplate(templateId);
    const t = allTemplates.find(t => t.id === templateId);
    if (t) setMessage(t.body);
  };
  const templateName = () => allTemplates.find(t => t.id === selectedTemplate)?.name ?? 'Custom Message';
  const templateIdOf = (name: string) => allTemplates.find(t => t.name === name)?.id ?? CUSTOM_TEMPLATE;

  const personalise = (r: Recipient) => message
    .replace(/\{name\}/g,   firstName(r.name))
    .replace(/\{parent\}/g, r.parentName ? firstName(r.parentName) : 'Parent')
    .replace(/\{class\}/g,  r.className ?? '');

  // ── Sending ──────────────────────────────────────────────────────────────
  const startSend = () => {
    setQueue(selectedRecipients);
    setOpened(new Set());
    setQueueLabel(activeGroup?.name ?? (groupFilter === CONTACTS ? 'Saved Contacts' : 'Custom Selection'));
  };
  const sendable = useMemo(() => (queue ?? []).filter(r => r.waPhone), [queue]);
  const nextUp   = sendable.find(r => !opened.has(r.id)) ?? null;

  const openChat = (r: Recipient) => {
    if (!r.waPhone) return;
    window.open(`https://wa.me/${r.waPhone}?text=${encodeURIComponent(personalise(r))}`, '_blank');
    setOpened(prev => new Set(prev).add(r.id));
  };

  const finishSend = async () => {
    const count = opened.size;
    setQueue(null);
    if (count === 0) return;
    try {
      await addDocument("broadcastHistory", {
        template:  templateName(),
        group:     queueLabel,
        sentCount: count,
        sentAt:    new Date().toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }),
        status:    'Sent',
        branchId:  currentBranch,
      });
      // A scheduled message that has now gone out.
      if (sendingScheduleId) {
        await updateDocument("scheduledMessages", sendingScheduleId, { status: 'Sent', recipientCount: count });
        setSendingScheduleId(null);
      }
      toast({ title: "Broadcast logged", description: `Opened WhatsApp for ${count} recipient(s).` });
      setSelected(new Set());
    } catch {
      toast({ title: "Error", description: "Failed to log broadcast.", variant: "destructive" });
    }
  };

  // ── Contacts ─────────────────────────────────────────────────────────────
  const openAddContact = () => {
    setEditContactId(null);
    setContactForm({ ...CONTACT_BLANK, groupDocId: activeGroup?.type === 'saved' ? activeGroup.docId! : '' });
    setShowContactDialog(true);
  };
  const openEditContact = (r: Recipient) => {
    setEditContactId(r.contactId!);
    setContactForm({ name: r.name, phone: r.phone.replace(/\D/g, '').slice(-10), groupDocId: '' });
    setShowContactDialog(true);
  };

  const handleSaveContact = async () => {
    const name = contactForm.name.trim();
    const phone = contactForm.phone.trim();
    if (!name || phone.length !== 10) {
      toast({ title: "Name and a 10-digit number are required", variant: "destructive" });
      return;
    }
    setSavingContact(true);
    try {
      let id = editContactId;
      if (id) {
        await updateDocument("whatsappContacts", id, { name, phone });
      } else {
        id = (await addDocument("whatsappContacts", { name, phone, branchId: currentBranch })).id;
      }
      const target = savedGroups.find(g => g.docId === contactForm.groupDocId);
      if (target && id) {
        const key = contactKey(id);
        if (!target.memberKeys!.includes(key)) {
          await updateDocument("whatsappGroups", target.docId!, { members: [...target.memberKeys!, key] });
        }
      }
      toast({ title: editContactId ? "Contact Updated" : "Contact Added", description: target ? `Added to ${target.name}.` : undefined });
      setShowContactDialog(false);
    } catch {
      toast({ title: "Error", description: "Failed to save contact.", variant: "destructive" });
    } finally {
      setSavingContact(false);
    }
  };

  const handleDeleteContact = async () => {
    if (!deleteTarget?.contactId) return;
    setDeleting(true);
    try {
      await deleteDocument("whatsappContacts", deleteTarget.contactId);
      setSelected(prev => { const n = new Set(prev); n.delete(deleteTarget.id); return n; });
      toast({ title: "Deleted", description: `${deleteTarget.name} removed.` });
      setDeleteTarget(null);
    } catch {
      toast({ title: "Error", description: "Failed to delete.", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  // ── Saved groups ─────────────────────────────────────────────────────────
  const openSaveGroup = () => { setGroupName(''); setGroupTarget(NO_GROUP); setGroupDialog({ mode: 'save' }); };
  const openRenameGroup = () => { setGroupName(activeGroup?.name ?? ''); setGroupDialog({ mode: 'rename' }); };

  const handleSaveGroup = async () => {
    const selectedKeys = selectedRecipients.flatMap(r => r.keys);
    setSavingGroup(true);
    try {
      if (groupDialog?.mode === 'rename' && activeGroup?.docId) {
        if (!groupName.trim()) { toast({ title: "Group name required", variant: "destructive" }); return; }
        await updateDocument("whatsappGroups", activeGroup.docId, { name: groupName.trim() });
        toast({ title: "Group renamed" });
      } else if (groupTarget !== NO_GROUP) {
        const g = savedGroups.find(g => g.docId === groupTarget)!;
        const members = Array.from(new Set([...g.memberKeys!, ...selectedKeys]));
        await updateDocument("whatsappGroups", g.docId!, { members });
        toast({ title: "Added to group", description: `${g.name} now has ${members.length} number(s).` });
      } else {
        const name = groupName.trim();
        if (!name) { toast({ title: "Group name required", variant: "destructive" }); return; }
        if (groups.some(g => g.name.toLowerCase() === name.toLowerCase())) {
          toast({ title: "A group with this name already exists", variant: "destructive" }); return;
        }
        const { id } = await addDocument("whatsappGroups", { name, members: selectedKeys, branchId: currentBranch });
        setGroupFilter(`saved:${id}`);
        toast({ title: "Group created", description: `${name} · ${selectedRecipients.length} number(s).` });
      }
      setGroupDialog(null);
    } catch {
      toast({ title: "Error", description: "Failed to save group.", variant: "destructive" });
    } finally {
      setSavingGroup(false);
    }
  };

  const removeFromGroup = async (r: Recipient) => {
    if (!activeGroup?.docId) return;
    const drop = new Set(r.keys);
    try {
      await updateDocument("whatsappGroups", activeGroup.docId, { members: activeGroup.memberKeys!.filter(k => !drop.has(k)) });
      setSelected(prev => { const n = new Set(prev); n.delete(r.id); return n; });
    } catch {
      toast({ title: "Error", description: "Failed to update group.", variant: "destructive" });
    }
  };

  const handleDeleteGroup = async () => {
    if (!deleteGroup?.docId) return;
    try {
      await deleteDocument("whatsappGroups", deleteGroup.docId);
      setGroupFilter(ALL);
      toast({ title: "Group deleted", description: deleteGroup.name });
    } catch {
      toast({ title: "Error", description: "Failed to delete group.", variant: "destructive" });
    } finally {
      setDeleteGroup(null);
    }
  };

  /** Who a scheduled message goes to: the picked people, or the group's current members. */
  const scheduledRecipients = (s: ScheduledMessage): { ids: string[]; group: AudienceGroup | null } => {
    const g = groups.find(g => g.name === s.group) ?? null;
    if (s.recipientIds?.length) {
      const known = new Set(recipients.map(r => r.id));
      return { ids: s.recipientIds.filter(id => known.has(id)), group: g };
    }
    return { ids: g ? g.members.map(m => m.id) : [], group: g };
  };
  const recipientCountOf = (s: ScheduledMessage) =>
    s.status === 'Scheduled' ? scheduledRecipients(s).ids.length || s.recipientCount || 0 : s.recipientCount ?? 0;

  /** Put a scheduled message into Compose — to send it now, or (edit) to change it. */
  const loadScheduled = (s: ScheduledMessage, mode: 'send' | 'edit' = 'send') => {
    setMessage(s.message);
    setSelectedTemplate(templateIdOf(s.template));
    const { ids, group: g } = scheduledRecipients(s);
    setGroupFilter(g ? g.id : ALL);
    setSelected(new Set(ids));
    if (mode === 'edit') {
      setSendMode('later'); setScheduleAt(s.scheduledFor); setEditingScheduleId(s.id); setSendingScheduleId(null);
    } else {
      setSendMode('now'); setEditingScheduleId(null); setSendingScheduleId(s.id);
    }
    setTimeout(() => composeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    toast({
      title: mode === 'edit' ? "Editing scheduled message" : "Message loaded",
      description: mode === 'edit'
        ? "Change the message, recipients or time, then click Update Schedule."
        : `${ids.length} recipient(s) selected. Click Send.`,
    });
  };

  const resetCompose = () => {
    setMessage(''); setSelectedTemplate(''); setSelected(new Set());
    setSendMode('now'); setScheduleAt(''); setEditingScheduleId(null); setSendingScheduleId(null);
  };

  /** Save the composed message to send later (or update the one being edited). */
  const saveSchedule = async () => {
    if (!scheduleAt) { toast({ title: "Pick the date & time", variant: "destructive" }); return; }
    if (new Date(scheduleAt).getTime() <= Date.now()) {
      toast({ title: "Pick a future time", description: "To send now, choose Send now.", variant: "destructive" });
      return;
    }
    // The whole group chosen → keep it live (new students are included); otherwise keep the picked people.
    const wholeGroup = !!activeGroup && activeGroup.members.length === selected.size && activeGroup.members.every(m => selected.has(m.id));
    const payload = {
      template: templateName(),
      group: activeGroup?.name ?? (groupFilter === CONTACTS ? 'Saved Contacts' : 'Custom Selection'),
      scheduledFor: scheduleAt,
      message: message.trim(),
      recipientCount: selected.size,
      recipientIds: wholeGroup ? [] : [...selected],
    };
    setSavingSchedule(true);
    try {
      if (editingScheduleId) {
        await updateDocument("scheduledMessages", editingScheduleId, payload);
        toast({ title: "Schedule updated", description: `${payload.recipientCount} recipient(s) · ${formatWhen(scheduleAt)}` });
      } else {
        await addDocument("scheduledMessages", { ...payload, status: 'Scheduled', branchId: currentBranch });
        toast({ title: "Message scheduled", description: `${payload.recipientCount} recipient(s) · ${formatWhen(scheduleAt)}` });
      }
      resetCompose();
      setHistoryTab('scheduled');
    } catch {
      toast({ title: "Error", description: "Could not save the schedule.", variant: "destructive" });
    } finally {
      setSavingSchedule(false);
    }
  };

  const cancelSchedule = async (s: ScheduledMessage) => {
    try {
      await updateDocument("scheduledMessages", s.id, { status: 'Cancelled' });
      if (editingScheduleId === s.id) resetCompose();
      toast({ title: "Cancelled", description: `"${s.template}" will not be sent.` });
    } catch {
      toast({ title: "Error", description: "Failed to cancel.", variant: "destructive" });
    }
  };
  const confirmDeleteSchedule = async () => {
    if (!deleteSchedule) return;
    try {
      await deleteDocument("scheduledMessages", deleteSchedule.id);
      if (editingScheduleId === deleteSchedule.id) resetCompose();
      toast({ title: "Deleted" });
    } catch {
      toast({ title: "Error", description: "Failed to delete.", variant: "destructive" });
    } finally {
      setDeleteSchedule(null);
    }
  };

  // Scheduled list: waiting ones first (soonest first), then sent / cancelled (newest first).
  const sortedScheduled = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return scheduled
      .filter(m => !q || [m.template, m.group, m.message, m.status, formatWhen(m.scheduledFor)].some(v => String(v ?? '').toLowerCase().includes(q)))
      .sort((a, b) => {
        const wa = a.status === 'Scheduled' ? 0 : 1, wb = b.status === 'Scheduled' ? 0 : 1;
        if (wa !== wb) return wa - wb;
        return wa === 0 ? a.scheduledFor.localeCompare(b.scheduledFor) : b.scheduledFor.localeCompare(a.scheduledFor);
      });
  }, [scheduled, historySearch]);
  const schedulePage = usePaged(sortedScheduled, 25, historySearch);

  const classGroups = groups.filter(g => g.type === 'class');
  const otherGroups = groups.filter(g => g.type === 'tag');

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="WhatsApp Broadcast" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[#1E2A4A]">WhatsApp Broadcast</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Send WhatsApp messages to students, parents and saved contacts</p>
          </div>
          <Badge variant="outline" className="text-green-700 border-green-300 bg-green-50">
            <MessageSquare className="h-3 w-3 mr-1" /> WhatsApp Ready
          </Badge>
        </div>

        {/* Due Now Alert */}
        {dueNow.length > 0 && (
          <div className="rounded-lg border border-orange-300 bg-orange-50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-orange-700 font-semibold">
              <AlertCircle className="h-5 w-5" />
              {dueNow.length} Scheduled Message{dueNow.length > 1 ? 's' : ''} Due Now
            </div>
            <div className="space-y-2">
              {dueNow.map(s => (
                <div key={s.id} className="flex items-start justify-between gap-3 bg-white rounded-md border border-orange-200 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1E2A4A]">{s.template} → <span className="text-orange-700">{s.group}</span></p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{s.message.substring(0, 80)}…</p>
                    <p className="text-xs text-orange-600 mt-0.5 flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Scheduled for {formatWhen(s.scheduledFor)}
                    </p>
                  </div>
                  <Button size="sm" className="bg-[#25D366] hover:bg-[#25D366]/90 text-white flex-shrink-0" onClick={() => loadScheduled(s)}>
                    <Send className="h-3.5 w-3.5 mr-1" /> Load & Send
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {[
            { label: 'Total Broadcasts', value: stats.total,   icon: Send,       color: 'text-[#0D7C8F]' },
            { label: 'Messages Sent',    value: stats.sent,    icon: CheckCheck, color: 'text-green-600' },
            { label: 'Scheduled',        value: stats.pending, icon: Clock,      color: 'text-yellow-600' },
          ].map(s => (
            <Card key={s.label}>
              <CardContent className="p-4 flex items-center gap-3">
                <s.icon className={`h-8 w-8 ${s.color}`} />
                <div>
                  {logsLoading
                    ? <Skeleton className="h-7 w-8 mb-1" />
                    : <p className="text-2xl font-bold">{s.value}</p>
                  }
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6" ref={composeRef}>
          {/* Compose */}
          <div className="lg:col-span-1 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Compose Message</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Message Template</Label>
                  <Select value={selectedTemplate} onValueChange={onTemplateChange}>
                    <SelectTrigger><SelectValue placeholder="Select a template..." /></SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel>Ready-made</SelectLabel>
                        {TEMPLATES.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                      </SelectGroup>
                      {allTemplates.length > TEMPLATES.length && (
                        <SelectGroup>
                          <SelectLabel>My Templates</SelectLabel>
                          {allTemplates.slice(TEMPLATES.length).map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                        </SelectGroup>
                      )}
                      <SelectGroup>
                        <SelectItem value={CUSTOM_TEMPLATE}>Custom Message (type your own)</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Message</Label>
                  <Textarea
                    rows={6}
                    value={message}
                    onChange={e => setMessage(e.target.value)}
                    placeholder="Type your message..."
                    className="resize-none text-sm"
                  />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Personalise with <code className="bg-slate-100 px-1 rounded">{'{name}'}</code> (student / contact),{' '}
                    <code className="bg-slate-100 px-1 rounded">{'{parent}'}</code> and{' '}
                    <code className="bg-slate-100 px-1 rounded">{'{class}'}</code>.
                  </p>
                </div>
                {/* Send now, or schedule for later */}
                <div className="space-y-1.5">
                  <Label>When to send</Label>
                  <div className="grid grid-cols-2 rounded-md border bg-slate-50 p-0.5">
                    {([['now', 'Send now', Send], ['later', 'Schedule for later', Clock]] as const).map(([m, label, Icon]) => (
                      <button key={m} type="button" onClick={() => setSendMode(m)}
                        className={`flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-semibold transition-colors ${
                          sendMode === m ? 'bg-white text-[#1E2A4A] shadow-sm' : 'text-slate-500 hover:text-[#1E2A4A]'}`}>
                        <Icon className="h-3.5 w-3.5" /> {label}
                      </button>
                    ))}
                  </div>
                  {sendMode === 'later' && (
                    <Input type="datetime-local" value={scheduleAt} min={nowLocal()} onChange={e => setScheduleAt(e.target.value)} aria-label="Send on" />
                  )}
                </div>

                {editingScheduleId && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                    <span>Editing a scheduled message</span>
                    <button type="button" className="font-semibold underline" onClick={resetCompose}>Stop editing</button>
                  </div>
                )}

                {sendMode === 'now' ? (
                  <Button
                    className="w-full bg-[#25D366] hover:bg-[#25D366]/90 text-white"
                    disabled={!message.trim() || selected.size === 0}
                    onClick={startSend}
                  >
                    <Send className="h-4 w-4 mr-2" /> Send to {selected.size} Recipient{selected.size !== 1 ? 's' : ''}
                  </Button>
                ) : (
                  <Button
                    className="w-full bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 text-white"
                    disabled={!message.trim() || selected.size === 0 || !scheduleAt || savingSchedule}
                    onClick={saveSchedule}
                  >
                    <Clock className="h-4 w-4 mr-2" />
                    {savingSchedule ? 'Saving…' : editingScheduleId ? 'Update Schedule' : `Schedule for ${selected.size} Recipient${selected.size !== 1 ? 's' : ''}`}
                  </Button>
                )}
                {sendMode === 'later' && (
                  <p className="text-xs text-muted-foreground">
                    At that time it shows here under &quot;Due Now&quot; — click Load &amp; Send to send it on WhatsApp.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Recipients */}
          <div className="lg:col-span-2 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Users className="h-4 w-4" /> Recipients
                    <Badge variant="secondary">{selected.size} selected</Badge>
                  </CardTitle>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="gap-1.5 h-8" onClick={openSaveGroup} disabled={selected.size === 0}>
                      <UsersRound className="h-3.5 w-3.5" /> Save as Group
                    </Button>
                    <Button size="sm" variant="outline" className="gap-1.5 h-8" onClick={openAddContact}>
                      <Plus className="h-3.5 w-3.5" /> Add Contact
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input autoCapitalize="off" className="pl-9" placeholder="Search name, parent, phone or class..." value={search} onChange={e => setSearch(e.target.value)} />
                  </div>
                  <Select value={groupFilter} onValueChange={setGroupFilter}>
                    <SelectTrigger className="w-[200px]">
                      <Filter className="h-3.5 w-3.5 mr-1.5" />
                      <SelectValue placeholder="Everyone" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>Everyone</SelectItem>
                      <SelectItem value={CONTACTS}>Saved contacts</SelectItem>
                      {classGroups.length > 0 && (
                        <SelectGroup>
                          <SelectLabel>Classes</SelectLabel>
                          {classGroups.map(g => <SelectItem key={g.id} value={g.id}>{g.name} ({g.members.length})</SelectItem>)}
                        </SelectGroup>
                      )}
                      {savedGroups.length > 0 && (
                        <SelectGroup>
                          <SelectLabel>My groups</SelectLabel>
                          {savedGroups.map(g => <SelectItem key={g.id} value={g.id}>{g.name} ({g.members.length})</SelectItem>)}
                        </SelectGroup>
                      )}
                      {otherGroups.length > 0 && (
                        <SelectGroup>
                          <SelectLabel>Contact tags</SelectLabel>
                          {otherGroups.map(g => <SelectItem key={g.id} value={g.id}>{g.name} ({g.members.length})</SelectItem>)}
                        </SelectGroup>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {/* Which student numbers to include */}
                {groupFilter !== CONTACTS && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Student numbers:</span>
                    {NUMBER_KINDS.map(({ kind, label }) => {
                      const on = kinds.has(kind);
                      return (
                        <button key={kind} type="button" onClick={() => toggleKind(kind)}
                          className={`px-2.5 py-1 rounded-full border transition-colors flex items-center gap-1 ${on ? 'bg-[#0D7C8F] border-[#0D7C8F] text-white' : 'bg-white text-slate-600 hover:border-slate-400'}`}>
                          {on && <Check className="h-3 w-3" />}{label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Saved group actions */}
                {activeGroup?.type === 'saved' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 border px-3 py-2 text-xs">
                    <span className="text-slate-600">Group <span className="font-semibold text-[#1E2A4A]">{activeGroup.name}</span> · {activeGroup.members.length} number(s)</span>
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={openRenameGroup}><Edit className="h-3 w-3 mr-1" /> Rename</Button>
                      <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 hover:text-red-700" onClick={() => setDeleteGroup(activeGroup)}><Trash2 className="h-3 w-3 mr-1" /> Delete group</Button>
                    </div>
                  </div>
                )}

                <div className="border rounded-md overflow-hidden">
                  <div className="flex items-center gap-3 px-4 py-2.5 bg-slate-50 border-b">
                    <Checkbox checked={allShownSelected} onCheckedChange={toggleAll} />
                    <span className="text-xs font-semibold text-slate-600 uppercase">
                      Select All ({filtered.length})
                    </span>
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y">
                    {recipientsLoading ? (
                      [...Array(4)].map((_, i) => (
                        <div key={i} className="flex items-center gap-3 px-4 py-3">
                          <Skeleton className="h-4 w-4 rounded" />
                          <div className="flex-1 space-y-1">
                            <Skeleton className="h-3 w-32" />
                            <Skeleton className="h-3 w-24" />
                          </div>
                        </div>
                      ))
                    ) : filtered.length === 0 ? (
                      <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                        {recipients.length === 0
                          ? <>No numbers yet. Add mobile numbers in student details, or click &quot;Add Contact&quot;.</>
                          : 'No one matches this filter.'}
                      </div>
                    ) : numberPage.items.map(r => (
                      <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 transition-colors group">
                        <Checkbox checked={selected.has(r.id)} onCheckedChange={() => toggle(r.id)} />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[#1E2A4A] truncate">
                            {r.name}
                            {r.parentName && <span className="font-normal text-muted-foreground"> · {r.parentName}</span>}
                          </p>
                          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-1.5">
                            <span className={r.waPhone ? '' : 'text-red-500'}>{r.phone}{!r.waPhone && ' (invalid)'}</span>
                            <span>·</span>
                            <span className={r.source === 'contact' ? 'text-purple-600' : 'text-[#0D7C8F]'}>{kindsLabel(r)}</span>
                            {r.className && <><span>·</span><span>{/^\d/.test(r.className) ? `Class ${r.className}` : r.className}</span></>}
                            {r.tag && <><span>·</span><span>{r.tag}</span></>}
                          </p>
                        </div>
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          {activeGroup?.type === 'saved' && (
                            <Button variant="ghost" size="icon" className="h-6 w-6" title="Remove from group" onClick={() => removeFromGroup(r)}>
                              <X className="h-3 w-3" />
                            </Button>
                          )}
                          {r.source === 'contact' && (
                            <>
                              <Button variant="ghost" size="icon" className="h-6 w-6" title="Edit contact" onClick={() => openEditContact(r)}>
                                <Edit className="h-3 w-3" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-6 w-6 text-red-400 hover:text-red-600" title="Delete contact" onClick={() => setDeleteTarget(r)}>
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <TablePager pager={numberPage} label="numbers" />
                </div>
                <p className="text-xs text-muted-foreground">
                  Student numbers come from student details (WhatsApp, father&apos;s and mother&apos;s mobile). To change one, edit the student.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Scheduled messages + Broadcast History */}
        <Card>
          <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
            <div className="flex rounded-md border bg-slate-50 p-0.5">
              {([['scheduled', `Scheduled (${stats.pending})`], ['history', 'Sent History']] as const).map(([t, label]) => (
                <button key={t} type="button" onClick={() => setHistoryTab(t)}
                  className={`rounded px-3 py-1.5 text-sm font-semibold transition-colors ${
                    historyTab === t ? 'bg-white text-[#1E2A4A] shadow-sm' : 'text-slate-500 hover:text-[#1E2A4A]'}`}>
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input autoCapitalize="off" className="pl-9 h-9" placeholder={historyTab === 'scheduled' ? "Search scheduled messages..." : "Search template, group, date, status..."}
                value={historySearch} onChange={e => setHistorySearch(e.target.value)} />
            </div>
          </CardHeader>
          {historyTab === 'scheduled' ? (<>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50">
                  {['Template', 'Group', 'Send On', 'Recipients', 'Status', 'Actions'].map(h => (
                    <th key={h} className={`px-4 py-3 font-semibold text-slate-700 ${h === 'Actions' ? 'text-right' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {scheduledLoading ? (
                  [...Array(3)].map((_, i) => (
                    <tr key={i} className="border-b">
                      {[...Array(6)].map((__, j) => <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full" /></td>)}
                    </tr>
                  ))
                ) : sortedScheduled.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    {scheduled.length === 0 ? 'No scheduled messages. Choose "Schedule for later" in Compose to add one.' : 'No scheduled messages match your search.'}
                  </td></tr>
                ) : schedulePage.items.map(m => {
                  const due = m.status === 'Scheduled' && new Date(m.scheduledFor).getTime() <= Date.now();
                  return (
                    <tr key={m.id} className={`border-b hover:bg-slate-50 ${editingScheduleId === m.id ? 'bg-blue-50/60' : ''}`}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#1E2A4A]">{m.template}</p>
                        <p className="text-xs text-muted-foreground truncate max-w-[220px]" title={m.message}>{m.message}</p>
                      </td>
                      <td className="px-4 py-3">{m.group}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatWhen(m.scheduledFor)}
                        {due && <span className="block text-xs font-medium text-orange-600">Due now</span>}
                      </td>
                      <td className="px-4 py-3">{recipientCountOf(m) || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${SCHEDULE_COLORS[m.status]}`}>{m.status}</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {m.status === 'Scheduled' && (<>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-[#25D366] hover:text-[#1da851]" title="Send now" onClick={() => loadScheduled(m, 'send')}>
                              <Send className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit" onClick={() => loadScheduled(m, 'edit')}>
                              <Edit className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-yellow-600" title="Cancel" onClick={() => cancelSchedule(m)}>
                              <XCircle className="h-3.5 w-3.5" />
                            </Button>
                          </>)}
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" title="Delete" onClick={() => setDeleteSchedule(m)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
          <TablePager pager={schedulePage} label="scheduled messages" />
          </>) : (<>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50">
                  {['Template', 'Group', 'Sent To', 'Date & Time', 'Status'].map(h => (
                    <th key={h} className="text-left px-4 py-3 font-semibold text-slate-700">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logsLoading ? (
                  [...Array(3)].map((_, i) => (
                    <tr key={i} className="border-b">
                      {[...Array(5)].map((__, j) => (
                        <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full" /></td>
                      ))}
                    </tr>
                  ))
                ) : sortedLogs.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    {logs.length === 0 ? 'No broadcasts sent yet.' : 'No broadcasts match your search.'}
                  </td></tr>
                ) : historyPage.items.map(log => (
                  <tr key={log.id} className="border-b hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{log.template}</td>
                    <td className="px-4 py-3">{log.group}</td>
                    <td className="px-4 py-3">{log.sentCount} recipients</td>
                    <td className="px-4 py-3">{log.sentAt}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        log.status === 'Sent'    ? 'bg-green-100 text-green-700' :
                        log.status === 'Failed'  ? 'bg-red-100 text-red-700' :
                        'bg-yellow-100 text-yellow-700'
                      }`}>{log.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
          <TablePager pager={historyPage} label="broadcasts" />
          </>)}
        </Card>

        {/* Delete scheduled message */}
        <Dialog open={!!deleteSchedule} onOpenChange={v => { if (!v) setDeleteSchedule(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Delete Scheduled Message</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">
              Delete <span className="font-semibold text-foreground">&quot;{deleteSchedule?.template}&quot;</span> for {deleteSchedule?.group}? This cannot be undone.
            </p>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setDeleteSchedule(null)}>Cancel</Button>
              <Button variant="destructive" onClick={confirmDeleteSchedule}>Delete</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Send — one chat per click */}
        <Dialog open={!!queue} onOpenChange={v => { if (!v) finishSend(); }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Send on WhatsApp</DialogTitle>
            </DialogHeader>
            {queue && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Each click opens WhatsApp with the message ready, so you just press send there.
                  {' '}{opened.size} of {sendable.length} opened.
                </p>
                {nextUp && (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                    <p className="text-xs font-semibold text-green-800 mb-1">Next: {nextUp.name}{nextUp.parentName ? ` · ${nextUp.parentName}` : ''} ({nextUp.phone})</p>
                    <p className="text-sm text-slate-700 whitespace-pre-wrap">{personalise(nextUp)}</p>
                  </div>
                )}
                <div className="max-h-56 overflow-y-auto divide-y border rounded-md text-sm">
                  {queue.map(r => (
                    <div key={r.id} className="flex items-center gap-2 px-3 py-1.5">
                      <div className="flex-1 min-w-0">
                        <p className="truncate">{r.name}{r.parentName ? ` · ${r.parentName}` : ''}</p>
                        <p className="text-xs text-muted-foreground">{r.phone} · {kindsLabel(r)}</p>
                      </div>
                      {!r.waPhone ? (
                        <span className="text-xs text-red-500">Invalid number</span>
                      ) : opened.has(r.id) ? (
                        <span className="text-xs text-green-700 flex items-center gap-1"><Check className="h-3 w-3" /> Opened</span>
                      ) : (
                        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => openChat(r)}>
                          <ExternalLink className="h-3 w-3 mr-1" /> Open
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={finishSend}>{opened.size > 0 ? 'Done' : 'Cancel'}</Button>
              <Button className="bg-[#25D366] hover:bg-[#25D366]/90 text-white" disabled={!nextUp} onClick={() => nextUp && openChat(nextUp)}>
                <Send className="h-4 w-4 mr-2" /> {nextUp ? `Open next (${opened.size + 1}/${sendable.length})` : 'All opened'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Add / Edit Contact Dialog */}
        <Dialog open={showContactDialog} onOpenChange={setShowContactDialog}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{editContactId ? 'Edit Contact' : 'Add Contact'}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label>Name *</Label>
                <Input value={contactForm.name} onChange={e => setContactForm(p => ({ ...p, name: e.target.value }))} placeholder="Full name" />
              </div>
              <div className="space-y-1.5">
                <Label>Mobile Number *</Label>
                <PhoneInput value={contactForm.phone} onChange={v => setContactForm(p => ({ ...p, phone: v }))} placeholder="10-digit number" />
              </div>
              {savedGroups.length > 0 && (
                <div className="space-y-1.5">
                  <Label>Add to group</Label>
                  <Select value={contactForm.groupDocId || NO_GROUP} onValueChange={v => setContactForm(p => ({ ...p, groupDocId: v === NO_GROUP ? '' : v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_GROUP}>No group</SelectItem>
                      {savedGroups.map(g => <SelectItem key={g.docId} value={g.docId!}>{g.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowContactDialog(false)}>Cancel</Button>
              <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={handleSaveContact} disabled={savingContact}>
                {savingContact ? 'Saving…' : editContactId ? 'Update' : 'Add'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Save as Group / Rename Group */}
        <Dialog open={!!groupDialog} onOpenChange={v => { if (!v) setGroupDialog(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{groupDialog?.mode === 'rename' ? 'Rename Group' : 'Save as Group'}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              {groupDialog?.mode === 'save' && (
                <>
                  <p className="text-sm text-muted-foreground">{selected.size} selected number(s).</p>
                  {savedGroups.length > 0 && (
                    <div className="space-y-1.5">
                      <Label>Save to</Label>
                      <Select value={groupTarget} onValueChange={setGroupTarget}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_GROUP}>New group</SelectItem>
                          {savedGroups.map(g => <SelectItem key={g.docId} value={g.docId!}>Add to {g.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              )}
              {(groupDialog?.mode === 'rename' || groupTarget === NO_GROUP) && (
                <div className="space-y-1.5">
                  <Label>Group name *</Label>
                  <Input value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="e.g. Class 10 Parents" autoFocus />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setGroupDialog(null)}>Cancel</Button>
              <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={handleSaveGroup} disabled={savingGroup}>
                {savingGroup ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Group Confirmation */}
        <Dialog open={!!deleteGroup} onOpenChange={v => { if (!v) setDeleteGroup(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Delete Group</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">
              Delete the group <span className="font-semibold text-foreground">{deleteGroup?.name}</span>? The students and contacts in it are not deleted.
            </p>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setDeleteGroup(null)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDeleteGroup}>Delete</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Contact Confirmation */}
        <Dialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Delete Contact</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">
              Remove <span className="font-semibold text-foreground">{deleteTarget?.name}</span> from your contacts?
            </p>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDeleteContact} disabled={deleting}>
                {deleting ? 'Deleting…' : 'Delete'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </main>
    </div>
  );
}
