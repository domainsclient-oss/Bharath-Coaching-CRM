"use client";

import { useState } from "react";
import { STUDENT_DELETE_ENABLED } from "@/config/studentBin";
import { ArrowUpCircle, Award, Ban, Trash2, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { moveStudentToBin } from "@/lib/studentBin";
import { logAuditAuto } from "@/lib/auditLogger";
import { nextAcademicYear } from "@/config/academicYear";
import {
  academicYearOfStudent, discontinueStudent, isFinalClass, moveToAlumni, promoteStudent, todayKey, type LifecycleStudent,
} from "@/lib/studentLifecycle";

type Action = "promote" | "alumni" | "discontinue" | "delete";

const isActive = (s: LifecycleStudent) => !s.status || s.status === "Active";

/**
 * Runs `fn` for every student, a few at a time, reporting progress.
 * One student failing never stops the rest; the failures are returned.
 */
async function runEach(
  items: LifecycleStudent[],
  fn: (s: LifecycleStudent) => Promise<unknown>,
  onProgress: (done: number) => void,
): Promise<string[]> {
  const failed: string[] = [];
  let done = 0;
  const POOL = 5;
  for (let i = 0; i < items.length; i += POOL) {
    await Promise.all(items.slice(i, i + POOL).map(async s => {
      try { await fn(s); } catch (e) { console.error(`[bulk] ${s.name}:`, e); failed.push(s.name); }
      onProgress(++done);
    }));
  }
  return failed;
}

/**
 * Action bar shown above the All Students table while students are ticked:
 * bulk Promote, Move to Alumni, Discontinue and (admins only) Delete. Status
 * changes go through the student lifecycle, the same as on a student's page,
 * so history, alumni dates and Leads are all kept in step.
 */
export function BulkActionsBar({ selected, onClear, isAdmin, branchId }: {
  selected: LifecycleStudent[];
  onClear: () => void;
  isAdmin: boolean;
  branchId?: string;
}) {
  const { user } = useAuth();
  const by = user?.name ?? user?.email ?? "";

  const [action, setAction] = useState<Action | null>(null);
  const [date, setDate] = useState(todayKey());
  const [reason, setReason] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const busy = progress !== null;

  // Students the open action will touch, fixed when the dialog opens: the list
  // is live from Firestore, so it would otherwise shrink mid-run as statuses change.
  const [targets, setTargets] = useState<LifecycleStudent[]>([]);
  const [skipped, setSkipped] = useState(0);
  const finals = targets.filter(s => isFinalClass(s.class)).length;
  // Academic years the promotion moves students out of, with how many in each.
  const yearMoves = Object.entries(
    targets.filter(s => !isFinalClass(s.class)).reduce<Record<string, number>>((acc, s) => {
      const y = academicYearOfStudent(s, date);
      acc[y] = (acc[y] ?? 0) + 1;
      return acc;
    }, {}),
  ).sort();

  const open = (a: Action) => {
    const t = a === "delete" ? selected : selected.filter(isActive);
    setTargets(t);
    setSkipped(selected.length - t.length);
    setDate(todayKey());
    setReason("");
    setAction(a);
  };
  const close = () => { if (!busy) setAction(null); };

  const finish = (verb: string, failed: string[], total: number) => {
    const ok = total - failed.length;
    if (failed.length === 0) {
      toast({ title: `${ok} student${ok === 1 ? "" : "s"} ${verb}` });
    } else {
      toast({
        variant: "destructive",
        title: `${ok} of ${total} ${verb}`,
        description: `Failed: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? ` and ${failed.length - 5} more` : ""}. Try those again.`,
      });
    }
    setAction(null);
    onClear();
  };

  const run = async () => {
    if (!action || targets.length === 0) return;
    setProgress(0);
    try {
      if (action === "promote") {
        const failed = await runEach(targets, s => promoteStudent(s, { date, by }), setProgress);
        finish("promoted", failed, targets.length);
      } else if (action === "alumni") {
        const failed = await runEach(targets, s => moveToAlumni(s, { date, by }), setProgress);
        finish("moved to Alumni", failed, targets.length);
      } else if (action === "discontinue") {
        const failed = await runEach(targets, s => discontinueStudent(s, { reason: reason.trim(), date, by }), setProgress);
        finish("discontinued", failed, targets.length);
      } else if (action === "delete") {
        const failed = await runEach(targets, s => moveStudentToBin(s.id, by), setProgress);
        const moved = targets.length - failed.length;
        if (moved) {
          logAuditAuto("Delete", "students", `Moved ${moved} student records to the Bin`, {
            severity: "Warning", branchId: branchId ?? "",
          });
        }
        finish("moved to Bin", failed, targets.length);
      }
    } finally {
      setProgress(null);
    }
  };

  // Keep the dialog mounted while it is open: deleted students drop out of
  // `selected` mid-run, and the progress must stay visible until it finishes.
  if (selected.length === 0 && !action) return null;

  const meta: Record<Action, { title: string; button: string; tone: string }> = {
    promote:     { title: "Promote Students",       button: "Promote",         tone: "bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" },
    alumni:      { title: "Move to Alumni",         button: "Move to Alumni",  tone: "bg-purple-600 hover:bg-purple-700" },
    discontinue: { title: "Mark as Discontinued",   button: "Discontinue",     tone: "bg-red-600 hover:bg-red-700" },
    delete:      { title: "Move to Bin",            button: "Move to Bin",     tone: "bg-red-600 hover:bg-red-700" },
  };

  const canRun =
    !busy && targets.length > 0 && !!date &&
    (action !== "discontinue" || reason.trim().length > 0);

  return (
    <>
      {selected.length > 0 && (
      <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-lg bg-[#1E2A4A] px-4 py-2.5 text-white shadow-lg">
        <span className="text-sm font-semibold mr-2">✓ {selected.length} selected</span>
        <Button size="sm" variant="ghost" className="h-8 text-white hover:bg-white/15 hover:text-white" onClick={() => open("promote")}>
          <ArrowUpCircle className="mr-1.5 h-4 w-4" /> Promote
        </Button>
        <Button size="sm" variant="ghost" className="h-8 text-white hover:bg-white/15 hover:text-white" onClick={() => open("alumni")}>
          <Award className="mr-1.5 h-4 w-4" /> Move to Alumni
        </Button>
        <Button size="sm" variant="ghost" className="h-8 text-white hover:bg-white/15 hover:text-white" onClick={() => open("discontinue")}>
          <Ban className="mr-1.5 h-4 w-4" /> Discontinue
        </Button>
        {isAdmin && STUDENT_DELETE_ENABLED && (
          <Button size="sm" variant="ghost" className="h-8 text-red-200 hover:bg-red-500/30 hover:text-white" onClick={() => open("delete")}>
            <Trash2 className="mr-1.5 h-4 w-4" /> Delete
          </Button>
        )}
        <Button size="sm" variant="ghost" className="ml-auto h-8 text-white/80 hover:bg-white/15 hover:text-white" onClick={onClear}>
          <X className="mr-1 h-4 w-4" /> Clear
        </Button>
      </div>
      )}

      <Dialog open={!!action} onOpenChange={v => { if (!v) close(); }}>
        <DialogContent className="sm:max-w-md">
          {action && (
            <>
              <DialogHeader>
                <DialogTitle className="text-[#1E2A4A]">{meta[action].title}</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-1 text-sm">
                    {action === "promote" && (
                      <>
                        <p><span className="font-semibold text-foreground">{targets.length - finals}</span> will move up one class.</p>
                        {yearMoves.map(([from, n]) => (
                          <p key={from} className="text-xs">Academic year {from} → {nextAcademicYear(from)}{yearMoves.length > 1 ? ` (${n})` : ""} — this year&apos;s details are kept in Academic History.</p>
                        ))}
                        {finals > 0 && <p><span className="font-semibold text-foreground">{finals}</span> in Class 12 will complete and move to <span className="font-semibold">Alumni</span>.</p>}
                      </>
                    )}
                    {action === "alumni" && (
                      <p><span className="font-semibold text-foreground">{targets.length}</span> student{targets.length === 1 ? "" : "s"} will move to <span className="font-semibold">Alumni</span> and leave the active list.</p>
                    )}
                    {action === "discontinue" && (
                      <>
                        <p><span className="font-semibold text-foreground">{targets.length}</span> student{targets.length === 1 ? "" : "s"} will be marked Discontinued and moved to Leads.</p>
                        <p className="text-xs">Fee settlement (collected amount, bill no.) is per student — record it on each student's page.</p>
                      </>
                    )}
                    {action === "delete" && (
                      <p><span className="font-semibold text-foreground">{targets.length}</span> student record{targets.length === 1 ? "" : "s"} will move to the <span className="font-semibold">Bin</span>. You can restore them from Students → Bin.</p>
                    )}
                    {action !== "delete" && skipped > 0 && (
                      <p className="text-amber-600">{skipped} selected student{skipped === 1 ? " is" : "s are"} not Active and will be skipped.</p>
                    )}
                  </div>
                </DialogDescription>
              </DialogHeader>

              {action !== "delete" && (
                <div className="space-y-1.5">
                  <Label>{action === "promote" ? "Promotion date" : action === "alumni" ? "Leaving date" : "Date of discontinuation"}</Label>
                  <Input type="date" value={date} onChange={e => setDate(e.target.value)} disabled={busy} />
                </div>
              )}
              {action === "discontinue" && (
                <div className="space-y-1.5">
                  <Label>Reason <span className="text-red-500">*</span></Label>
                  <Textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} disabled={busy} placeholder="e.g. Course completed, moved to another city…" />
                </div>
              )}
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
                <Button onClick={run} disabled={!canRun} className={meta[action].tone}>
                  {busy
                    ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {progress} / {targets.length}</>
                    : `${meta[action].button} ${targets.length}`}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
