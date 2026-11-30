"use client";

import { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { TablePager, usePaged } from "@/components/ui/table-pager";
import { Plus, Search, Edit, Trash2, FileText, ExternalLink, BookOpen, Video, Link2, FileQuestion, Save, Upload, Paperclip, Loader2, Download } from 'lucide-react';
import { downloadBlob, fileSafe } from "@/lib/reportFiles";
import { collection, doc, serverTimestamp } from "firebase/firestore";
import { db } from "@/config/firebase";
import { SharedHeader } from "@/components/layout/shared-header";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { setDocument, updateDocument, deleteDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { CLASSES } from "@/config/academics";
import {
  LINK_HINT, MATERIAL_TYPES, MAX_UPLOAD_MB, STUDY_MATERIALS, UPLOADABLE, classText, deleteStoredFile, formatSize,
  hasStoredFile, isOpenable, isWebLink, loadStoredFile, openMaterial, saveStoredFile, uploadProblem,
  type MaterialType, type StudyMaterial,
} from "@/lib/studyMaterials";
import { logAuditAuto } from "@/lib/auditLogger";

const TYPE_ICONS: Record<MaterialType, React.ReactNode> = {
  PDF:      <FileText className="h-4 w-4 text-red-600" />,
  Video:    <Video    className="h-4 w-4 text-blue-600" />,
  Link:     <Link2    className="h-4 w-4 text-green-600" />,
  Document: <BookOpen className="h-4 w-4 text-yellow-600" />,
  "Question Paper": <FileQuestion className="h-4 w-4 text-purple-600" />,
};

const TYPE_COLORS: Record<MaterialType, string> = {
  PDF:      'bg-red-100 text-red-700',
  Video:    'bg-blue-100 text-blue-700',
  Link:     'bg-green-100 text-green-700',
  Document: 'bg-yellow-100 text-yellow-700',
  "Question Paper": 'bg-purple-100 text-purple-700',
};

const EMPTY = {
  title: '', subject: '', className: '',
  type: 'PDF' as MaterialType, uploadedBy: '', url: '',
};

export default function StudyMaterialsPage() {
  const { currentBranch } = useBranch();

  const { data: materials, loading } = useFirestoreCollection<StudyMaterial>(STUDY_MATERIALS, currentBranch);

  const [search,       setSearch]       = useState('');
  const [filterClass,  setFilterClass]  = useState('all');
  const [filterType,   setFilterType]   = useState('all');
  const [showDialog,   setShowDialog]   = useState(false);
  const [editItem,     setEditItem]     = useState<StudyMaterial | null>(null);
  const [form,         setForm]         = useState(EMPTY);
  const [saving,       setSaving]       = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StudyMaterial | null>(null);
  const [deleting,     setDeleting]     = useState(false);


  const filtered = useMemo(() => materials.filter(m => {
    const matchSearch = !search || m.title.toLowerCase().includes(search.toLowerCase()) || m.subject.toLowerCase().includes(search.toLowerCase());
    // A chosen class shows only the materials saved for that class.
    const matchClass  = filterClass === 'all' || classText(m.className) === `Class ${filterClass}`;
    const matchType   = filterType  === 'all' || m.type      === filterType;
    return matchSearch && matchClass && matchType;
  }), [materials, search, filterClass, filterType]);
  // Long lists are paged (downloads still include every row).
  const pager = usePaged(filtered, 25);

  const set = (k: string, v: string) => setForm(prev => ({ ...prev, [k]: v }));

  // A material is an uploaded PDF or a link. Only some types can be uploads.
  const [source, setSource] = useState<"upload" | "link">("link");
  const [file, setFile] = useState<File | null>(null);
  const canUpload = UPLOADABLE.includes(form.type);
  const isUpload = canUpload && source === "upload";

  const resetDialog = () => { setForm(EMPTY); setFile(null); setSource("upload"); };

  const openNew = () => { setEditItem(null); resetDialog(); setShowDialog(true); };
  const openEdit = (m: StudyMaterial) => {
    setEditItem(m);
    setForm({ title: m.title, subject: m.subject, className: m.className, type: m.type, uploadedBy: m.uploadedBy, url: m.url ?? '' });
    setFile(null);
    setSource(hasStoredFile(m) ? "upload" : "link");
    setShowDialog(true);
  };

  const pickFile = (f: File | null) => {
    if (!f) return;
    const problem = uploadProblem(f);
    if (problem) { toast({ title: "Can't upload this file", description: problem, variant: "destructive" }); return; }
    setFile(f);
    if (!form.title.trim()) set("title", f.name.replace(/\.pdf$/i, ""));
  };

  const handleSave = async () => {
    if (!form.title.trim()) {
      toast({ title: "Title required", variant: "destructive" });
      return;
    }
    const keepsFile = isUpload && !file && !!editItem && hasStoredFile(editItem);
    if (isUpload && !file && !keepsFile) {
      toast({ title: "Choose a PDF", description: `Select a PDF of up to ${MAX_UPLOAD_MB} MB, or switch to Drive / web link.`, variant: "destructive" });
      return;
    }
    if (!isUpload && !isWebLink(form.url)) {
      toast({ title: "Link required", description: "Paste a full link starting with https:// (Google Drive, YouTube or any web page).", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const base = {
        title:       form.title.trim(),
        subject:     form.subject.trim(),
        className:   form.className,
        type:        form.type,
        uploadedBy:  form.uploadedBy.trim(),
        uploadedDate: editItem?.uploadedDate ?? new Date().toISOString().split('T')[0],
      };
      // New materials get their id first, so an uploaded PDF can be stored under it.
      const id = editItem?.id ?? doc(collection(db, STUDY_MATERIALS)).id;

      let fileFields: Record<string, unknown>;
      if (isUpload && file) {
        const stored = await saveStoredFile(id, file, editItem?.chunkCount ?? 0);
        fileFields = { url: "", fileName: stored.fileName, size: stored.size, chunkCount: stored.chunkCount };
      } else if (keepsFile) {
        fileFields = { url: "", fileName: editItem!.fileName ?? "", size: editItem!.size ?? "—", chunkCount: editItem!.chunkCount };
      } else {
        // Link. If it used to be an uploaded PDF, its stored pieces are removed.
        if (editItem && hasStoredFile(editItem)) await deleteStoredFile(id);
        fileFields = { url: form.url.trim(), fileName: "", size: "—", chunkCount: 0 };
      }

      if (editItem) {
        await updateDocument(STUDY_MATERIALS, id, { ...base, ...fileFields });
        toast({ title: "Updated", description: form.title.trim() });
      } else {
        await setDocument(STUDY_MATERIALS, id, { ...base, ...fileFields, branchId: currentBranch, createdAt: serverTimestamp() });
        logAuditAuto("Create", STUDY_MATERIALS, `Created study material: "${form.title.trim()}" — ${classText(form.className)}${isUpload && file ? ` (file: ${file.name})` : ""} (id: ${id})`);
        toast({ title: "Material Added", description: `${form.title.trim()} — students of ${classText(form.className)} can now see it.` });
      }
      setShowDialog(false);
      resetDialog();
    } catch (err) {
      console.error("[study material] save failed", err);
      toast({ title: "Error", description: "Failed to save. Check your connection and try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (hasStoredFile(deleteTarget)) await deleteStoredFile(deleteTarget.id);
      await deleteDocument(STUDY_MATERIALS, deleteTarget.id);
      toast({ title: "Deleted", description: `"${deleteTarget.title}" removed.` });
      setDeleteTarget(null);
    } catch {
      toast({ title: "Error", description: "Failed to delete.", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  const [opening, setOpening] = useState<string | null>(null);
  const open = async (m: StudyMaterial) => {
    setOpening(m.id);
    try { await openMaterial(m); }
    catch (err: any) { toast({ title: "Could not open", description: err?.message ?? "Try again.", variant: "destructive" }); }
    finally { setOpening(null); }
  };

  /** Save an uploaded file to the computer (links open instead — they live on another site). */
  const [downloading, setDownloading] = useState<string | null>(null);
  const download = async (m: StudyMaterial) => {
    setDownloading(m.id);
    try {
      const blob = await loadStoredFile(m.id, m.chunkCount ?? 0);
      const ext = (m.fileName?.match(/\.[a-z0-9]+$/i)?.[0]) ?? '.pdf';
      downloadBlob(blob, m.fileName || `${fileSafe(m.title) || "study-material"}${ext}`);
    } catch (err: any) {
      toast({ title: "Could not download", description: err?.message ?? "Try again.", variant: "destructive" });
    } finally {
      setDownloading(null);
    }
  };

  /** The list as shown (filters applied), for Excel. */
  const exportList = () => {
    const rows = filtered.map((m, i) => [
      i + 1, m.title, m.subject, classText(m.className), m.type, m.uploadedBy, m.uploadedDate, m.size ?? '',
      hasStoredFile(m) ? `Uploaded file${m.fileName ? ` (${m.fileName})` : ''}` : isWebLink(m.url) ? 'Link' : 'No file / link',
      isWebLink(m.url) ? m.url : '',
    ]);
    const all = [['#', 'Title', 'Subject', 'Class', 'Type', 'Uploaded By', 'Date', 'Size', 'Source', 'Link'], ...rows];
    const csv = all.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `study-materials-${new Date().toISOString().slice(0, 10)}.csv`);
    toast({ title: "Downloaded", description: `${rows.length} materials.` });
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Study Materials" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[#1E2A4A]">Study Materials</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Upload a PDF or share a Google Drive / YouTube link with a class — students see them under Resources</p>
          </div>
          <Button onClick={openNew} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
            <Plus className="h-4 w-4 mr-2" /> Add Material
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {MATERIAL_TYPES.map(type => (
            <Card key={type}>
              <CardContent className="p-4 flex items-center gap-3">
                {TYPE_ICONS[type]}
                <div>
                  {loading
                    ? <Skeleton className="h-6 w-6 mb-1" />
                    : <p className="text-xl font-bold">{materials.filter(m => m.type === type).length}</p>
                  }
                  <p className="text-xs text-muted-foreground">{type}s</p>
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
              <Input autoCapitalize="off" className="pl-9" placeholder="Search by title or subject..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Select value={filterClass} onValueChange={setFilterClass}>
              <SelectTrigger className="w-[150px]"><SelectValue placeholder="All Classes" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Classes</SelectItem>
                {CLASSES.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filterType} onValueChange={setFilterType}>
              <SelectTrigger className="w-[140px]"><SelectValue placeholder="All Types" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="PDF">PDF</SelectItem>
                <SelectItem value="Video">Video</SelectItem>
                <SelectItem value="Document">Document</SelectItem>
                <SelectItem value="Question Paper">Question Paper</SelectItem>
                <SelectItem value="Link">Link</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" className="gap-2" onClick={exportList} disabled={loading || filtered.length === 0}>
              <Download className="h-4 w-4" /> Download List
            </Button>
          </CardContent>
        </Card>

        {/* Table */}
        <Card>
          <CardHeader className="pb-2">
            {loading
              ? <Skeleton className="h-5 w-36" />
              : <CardTitle className="text-base">Materials ({filtered.length})</CardTitle>
            }
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50">
                    {['Title', 'Subject', 'Class', 'Type', 'Uploaded By', 'Date', 'Size', 'Actions'].map(h => (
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
                    <tr><td colSpan={8} className="text-center py-10 text-muted-foreground">No materials found.</td></tr>
                  ) : pager.items.map(m => (
                    <tr key={m.id} className="border-b hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {TYPE_ICONS[m.type]}
                          <span className="font-medium text-[#1E2A4A]">{m.title}</span>
                          {hasStoredFile(m) && <span className="text-[10px] font-semibold text-[#0D7C8F] bg-teal-50 rounded px-1.5 py-0.5">Uploaded</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3">{m.subject}</td>
                      <td className="px-4 py-3">{classText(m.className)}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${TYPE_COLORS[m.type]}`}>{m.type}</span>
                      </td>
                      <td className="px-4 py-3">{m.uploadedBy}</td>
                      <td className="px-4 py-3">{m.uploadedDate}</td>
                      <td className="px-4 py-3">{m.size}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-2">
                          {isOpenable(m) ? (
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-[#0D7C8F]" title={hasStoredFile(m) ? "Open uploaded PDF" : "Open link"}
                              onClick={() => open(m)} disabled={opening === m.id}>
                              {opening === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                            </Button>
                          ) : (
                            <button type="button" onClick={() => openEdit(m)} title="This material has no file or link — students cannot open it"
                              className="text-[10px] font-semibold text-amber-700 bg-amber-100 rounded px-1.5 py-0.5 whitespace-nowrap">
                              No file / link yet · Add
                            </button>
                          )}
                          {hasStoredFile(m) ? (
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-[#0D7C8F]" title="Download file"
                              onClick={() => download(m)} disabled={downloading === m.id}>
                              {downloading === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                            </Button>
                          ) : <span className="h-7 w-7 shrink-0" aria-hidden />}
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(m)}>
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => setDeleteTarget(m)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePager pager={pager} label="materials" />
          </CardContent>
        </Card>

        {/* Add / Edit Dialog */}
        <Dialog open={showDialog} onOpenChange={v => { if (!v) { setShowDialog(false); resetDialog(); } }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{editItem ? 'Edit Material' : 'Add Study Material'}</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-4 py-2">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={form.type} onValueChange={v => set('type', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MATERIAL_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Uploaded By</Label>
                <Input value={form.uploadedBy} onChange={e => set('uploadedBy', e.target.value)} placeholder="Teacher name" />
              </div>

              {/* Upload a PDF (PDF / Document / Question Paper) or paste a link */}
              {canUpload && (
                <div className="col-span-2 flex rounded-lg border p-1 bg-slate-50">
                  {([["upload", "Upload PDF"], ["link", "Drive / web link"]] as const).map(([v, label]) => (
                    <button key={v} type="button" onClick={() => setSource(v)}
                      className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${source === v ? "bg-white shadow-sm text-[#0D7C8F]" : "text-muted-foreground"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {isUpload ? (
                <div className="col-span-2 space-y-1.5">
                  <Label>PDF file {!(editItem && hasStoredFile(editItem)) && '*'}</Label>
                  <label className="block border-2 border-dashed border-slate-200 rounded-lg p-4 text-center cursor-pointer hover:border-[#0D7C8F] transition-colors">
                    <input type="file" accept="application/pdf,.pdf" className="hidden"
                      onChange={e => { pickFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
                    {file ? (
                      <span className="flex items-center justify-center gap-2 text-sm font-medium text-[#1E2A4A]">
                        <Paperclip className="h-4 w-4 text-[#0D7C8F]" /> {file.name}
                        <span className="text-xs text-muted-foreground">({formatSize(file.size)})</span>
                      </span>
                    ) : editItem && hasStoredFile(editItem) ? (
                      <span className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                        <Paperclip className="h-4 w-4" /> {editItem.fileName || "Uploaded PDF"} — click to replace
                      </span>
                    ) : (
                      <span className="flex flex-col items-center gap-1 text-muted-foreground">
                        <Upload className="h-6 w-6 opacity-40" />
                        <span className="text-xs">Click to choose a PDF</span>
                        <span className="text-xs text-slate-400">PDF only · up to {MAX_UPLOAD_MB} MB · bigger files: use a Drive link</span>
                      </span>
                    )}
                  </label>
                </div>
              ) : (
                <div className="col-span-2 space-y-1.5">
                  <Label>Link *</Label>
                  <Input autoCapitalize="off" value={form.url} onChange={e => set('url', e.target.value)}
                    placeholder={form.type === 'Video' ? 'https://youtube.com/…  or  https://drive.google.com/…' : 'https://drive.google.com/…'} />
                  <p className="text-xs text-muted-foreground">{LINK_HINT[form.type]}</p>
                </div>
              )}

              <div className="col-span-2 space-y-1.5">
                <Label>Title *</Label>
                <Input value={form.title} onChange={e => set('title', e.target.value)} placeholder="Material title..." />
              </div>
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Input value={form.subject} onChange={e => set('subject', e.target.value)} placeholder="e.g. Mathematics" />
              </div>
              <div className="space-y-1.5">
                <Label>Class</Label>
                <Select value={form.className || "all"} onValueChange={v => set('className', v === "all" ? "" : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Classes</SelectItem>
                    {CLASSES.map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setShowDialog(false); resetDialog(); }}>Cancel</Button>
              <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 gap-2" onClick={handleSave} disabled={saving}>
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : editItem ? 'Update' : 'Add Material'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation */}
        <Dialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Delete Study Material</DialogTitle></DialogHeader>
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
