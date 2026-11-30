"use client";

/**
 * Row selection, the bulk-delete bar and the confirmation dialog for the
 * activity-log tables (Audit Trail, User Log). Shown to the super admin only.
 */

import { useCallback, useMemo, useState } from "react";
import { Loader2, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { canDeleteLogs, deleteAuditLogs } from "@/lib/auditLogDelete";

/** A table row → the log entries it stands for (a session is its login + logout). */
export type RowIds = { key: string; ids: string[] };

export function useLogDelete(where: string) {
  const { user } = useAuth();
  const allowed = canDeleteLogs(user?.role);
  const [selected, setSelected] = useState<Map<string, string[]>>(new Map());
  const [pending, setPending] = useState<{ rows: RowIds[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const isSelected = useCallback((key: string) => selected.has(key), [selected]);
  const toggle = useCallback((row: RowIds) => setSelected(prev => {
    const next = new Map(prev);
    if (next.has(row.key)) next.delete(row.key); else next.set(row.key, row.ids);
    return next;
  }), []);
  /** Select / unselect every row passed (e.g. the current page). */
  const toggleAll = useCallback((rows: RowIds[]) => setSelected(prev => {
    const next = new Map(prev);
    const all = rows.length > 0 && rows.every(r => next.has(r.key));
    rows.forEach(r => { if (all) next.delete(r.key); else next.set(r.key, r.ids); });
    return next;
  }), []);
  const clear = useCallback(() => setSelected(new Map()), []);

  const askDelete = (rows: RowIds[], label: string) => setPending({ rows, label });
  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const n = await deleteAuditLogs(pending.rows.flatMap(r => r.ids),
        { name: user?.name ?? user?.email ?? "Super Admin", role: user?.role ?? "super_admin" }, where);
      toast({ title: "Deleted", description: `${n} log entr${n === 1 ? "y" : "ies"} removed. A record of this deletion was added to the log.` });
      setSelected(prev => { const next = new Map(prev); pending.rows.forEach(r => next.delete(r.key)); return next; });
      setPending(null);
    } catch (err) {
      console.error("Log delete failed:", err);
      toast({ variant: "destructive", title: "Could not delete", description: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const selectedRows = useMemo(() => [...selected.entries()].map(([key, ids]) => ({ key, ids })), [selected]);
  return { allowed, isSelected, toggle, toggleAll, clear, selectedRows, askDelete, pending, setPending, confirm, busy };
}

type Ctl = ReturnType<typeof useLogDelete>;

/** Header checkbox: selects every row on the current page. */
export function SelectAllBox({ ctl, rows }: { ctl: Ctl; rows: RowIds[] }) {
  if (!ctl.allowed) return null;
  const all = rows.length > 0 && rows.every(r => ctl.isSelected(r.key));
  const some = !all && rows.some(r => ctl.isSelected(r.key));
  return <Checkbox aria-label="Select all on this page" checked={all ? true : some ? "indeterminate" : false} onCheckedChange={() => ctl.toggleAll(rows)} />;
}

export function RowBox({ ctl, row }: { ctl: Ctl; row: RowIds }) {
  if (!ctl.allowed) return null;
  return <Checkbox aria-label="Select row" checked={ctl.isSelected(row.key)} onCheckedChange={() => ctl.toggle(row)} />;
}

export function RowDeleteButton({ ctl, row, label }: { ctl: Ctl; row: RowIds; label: string }) {
  if (!ctl.allowed) return null;
  return (
    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500 hover:bg-red-50 hover:text-red-600" title="Delete"
      onClick={() => ctl.askDelete([row], label)}>
      <Trash2 className="h-3.5 w-3.5" />
    </Button>
  );
}

/** "3 selected — Delete selected · Clear" bar; shown only while rows are ticked. */
export function BulkDeleteBar({ ctl, noun }: { ctl: Ctl; filteredRows?: RowIds[]; noun: string }) {
  const n = ctl.selectedRows.length;
  if (!ctl.allowed || n === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b bg-red-50/40 px-4 py-2 text-xs">
      <span className="font-semibold text-[#1E2A4A]">{n} selected</span>
      <Button size="sm" className="h-7 gap-1 bg-red-600 hover:bg-red-700 text-xs"
        onClick={() => ctl.askDelete(ctl.selectedRows, `${n} selected ${n === 1 ? noun : noun.endsWith("y") ? noun.slice(0, -1) + "ies" : noun + "s"}`)}>
        <Trash2 className="h-3.5 w-3.5" /> Delete selected
      </Button>
      <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs text-muted-foreground" onClick={ctl.clear}>
        <X className="h-3.5 w-3.5" /> Clear
      </Button>
    </div>
  );
}

export function ConfirmLogDelete({ ctl }: { ctl: Ctl }) {
  return (
    <AlertDialog open={!!ctl.pending} onOpenChange={v => { if (!v && !ctl.busy) ctl.setPending(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete log entries?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes <strong className="text-[#1E2A4A]">{ctl.pending?.label}</strong> from the activity log.
            This cannot be undone. One entry recording this deletion (by you) will be added to the log.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={ctl.busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-red-600 hover:bg-red-700" disabled={ctl.busy}
            onClick={e => { e.preventDefault(); ctl.confirm(); }}>
            {ctl.busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
