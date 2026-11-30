"use client";

/**
 * Add / edit a subject in the master list. Used on Classes → Subjects and from
 * the staff form's "+ Add new subject", so a subject is always created the
 * same way.
 */

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ALL_BOARDS, batchClassNumber, batchLabel, isCommonBoardClass } from "@/config/academics";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, updateDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { subjectKey, type SubjectDoc, type SubjectType } from "@/lib/subjects";

interface ClassDoc { id: string; name: string; board: string; mode?: string; classNumber?: string; branchId: string; }

const TYPES: SubjectType[] = ["Theory", "Practical", "Both"];
const blank = (name = "") => ({ name, classIds: [] as string[], type: "Theory" as SubjectType });

/**
 * A subject's board comes from the classes it's linked to (each batch has its
 * own board): one board → that board; Classes 1–5 only, mixed boards or none
 * ticked → "All Boards". There is no Board field to fill in.
 */
export function boardFromClasses(ticked: { name: string; board?: string; classNumber?: string }[]): string {
  const boards = new Set(ticked
    .filter(c => !isCommonBoardClass(batchClassNumber(c)) && c.board && c.board !== ALL_BOARDS)
    .map(c => c.board!.trim()));
  return boards.size === 1 ? [...boards][0] : ALL_BOARDS;
}

export function SubjectDialog({ open, onOpenChange, editing, initialName, existing = [], onSaved, hideType = false }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this subject; otherwise a new one is added */
  editing?: SubjectDoc | null;
  /** Pre-filled name for a new subject */
  initialName?: string;
  /** Current master list — used to stop the same subject + board being added twice */
  existing?: SubjectDoc[];
  /** Called with the saved subject's name */
  onSaved?: (name: string) => void;
  /** Hide the subject type controls on the Classes → Subjects screen */
  hideType?: boolean;
}) {
  const { currentBranch } = useBranch();
  const { data: rawClasses } = useFirestoreCollection<ClassDoc>("classes", currentBranch);
  // Class 1 → 12, then board, then mode (Offline / Online).
  const classes = useMemo(() => [...rawClasses].sort((a, b) =>
    (Number(batchClassNumber(a)) || 99) - (Number(batchClassNumber(b)) || 99) ||
    (a.board ?? "").localeCompare(b.board ?? "") ||
    (a.mode ?? "").localeCompare(b.mode ?? "")), [rawClasses]);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(editing
      ? { name: editing.name, classIds: [...(editing.classIds ?? [])], type: editing.type }
      : blank(initialName ?? ""));
  }, [open, editing, initialName]);

  const toggleClass = (cid: string) => setForm(f => ({
    ...f, classIds: f.classIds.includes(cid) ? f.classIds.filter(id => id !== cid) : [...f.classIds, cid],
  }));
  const board = boardFromClasses(classes.filter(c => form.classIds.includes(c.id)));

  const save = async () => {
    const name = form.name.trim().replace(/\s+/g, " ");
    if (!name) {
      toast({ title: "Subject name is required", variant: "destructive" });
      return;
    }
    const dup = existing.find(s => s.id !== editing?.id && subjectKey(s.name) === subjectKey(name) && (s.board || ALL_BOARDS) === board);
    if (dup) {
      toast({ variant: "destructive", title: "Already added", description: `${dup.name} (${dup.board}) is already in the subjects list.` });
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateDocument("subjects", editing.id, { ...form, name, board });
        toast({ title: "Subject Updated", description: `${name} has been updated.` });
      } else {
        await addDocument("subjects", { ...form, name, board, branchId: currentBranch });
        toast({ title: "Subject Added", description: `${name} has been added.` });
      }
      onSaved?.(name);
      onOpenChange(false);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not save subject." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!saving) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[#1E2A4A]">{editing ? "Edit Subject" : "Add New Subject"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Subject Name *</Label>
            <Input placeholder="e.g. Mathematics" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
          </div>

          {classes.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Linked Classes</Label>
              <div className="grid grid-cols-2 gap-2 p-3 border rounded-lg bg-slate-50 max-h-60 overflow-y-auto">
                {classes.map(cls => (
                  <div key={cls.id} className="flex items-center space-x-2">
                    <Checkbox id={`cls-${cls.id}`} checked={form.classIds.includes(cls.id)} onCheckedChange={() => toggleClass(cls.id)} />
                    <Label htmlFor={`cls-${cls.id}`} className="text-xs cursor-pointer">{batchLabel(cls)}</Label>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Board: <span className="font-medium text-[#1E2A4A]">{board}</span> — taken from the classes ticked.
              </p>
            </div>
          )}

          {!hideType && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Type</Label>
                <RadioGroup value={form.type} onValueChange={v => setForm(f => ({ ...f, type: v as SubjectType }))} className="flex flex-col gap-1.5 pt-1">
                  {TYPES.map(t => (
                    <div key={t} className="flex items-center space-x-2">
                      <RadioGroupItem value={t} id={`type-${t}`} />
                      <Label htmlFor={`type-${t}`} className="cursor-pointer text-sm">{t}</Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button className="bg-[#0D7C8F] hover:bg-[#1E2A4A]" onClick={save} disabled={saving}>
            {saving ? "Saving..." : (editing ? "Save Changes" : "Create Subject")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
