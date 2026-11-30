"use client";

/**
 * Dashboard notice in the week before Class 12 students move to Alumni
 * automatically, so the admin can review them, extend the date, put someone
 * on hold, or move them now. Shown to admins only; hidden when nothing is due.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { GraduationCap, Loader2, PauseCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { useAcademicCalendar } from "@/lib/academicCalendar";
import {
  FINAL_CLASS, dueFinalClass, heldFinalClass, moveToAlumni, todayKey, type LifecycleStudent,
} from "@/lib/studentLifecycle";

const ROLES = ["super_admin", "admin"];

const fmt = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function AlumniReminder() {
  const { user } = useAuth();
  const { currentBranch } = useBranch();
  const allowed = !!user?.role && ROLES.includes(user.role);
  const { data: students } = useFirestoreCollection<LifecycleStudent>("students", allowed ? currentBranch : null);
  const { calendar, loading } = useAcademicCalendar();

  const [confirm, setConfirm] = useState(false);
  const [moving, setMoving] = useState(false);

  const { upcoming, byDate, held } = useMemo(() => {
    // Due in the next week, plus any whose date has passed but are still Active.
    const upcoming = dueFinalClass(students, calendar, 7);
    const map = new Map<string, LifecycleStudent[]>();
    upcoming.forEach(({ student, date }) => map.set(date, [...(map.get(date) ?? []), student]));
    return {
      upcoming,
      byDate: [...map.entries()].sort(([a], [b]) => a.localeCompare(b)),
      held: heldFinalClass(students),
    };
  }, [students, calendar]);

  if (!allowed || loading || upcoming.length === 0) return null;

  const today = todayKey();
  const total = upcoming.length;
  const overdueCount = upcoming.filter(u => u.overdue).length;

  /** Move everyone on the list now, dated today. Students on hold are not on the list. */
  const moveNow = async () => {
    setMoving(true);
    const by = user?.name ?? user?.email ?? "";
    let ok = 0;
    const failed: string[] = [];
    for (const { student } of upcoming) {
      try {
        await moveToAlumni(student, { date: today, by });
        ok++;
      } catch {
        failed.push(student.name);
      }
    }
    setMoving(false);
    setConfirm(false);
    toast(failed.length
      ? { title: `${ok} moved, ${failed.length} failed`, description: failed.join(", "), variant: "destructive" }
      : { title: `${ok} student${ok !== 1 ? "s" : ""} moved to Alumni`, description: `Class ${FINAL_CLASS} completed today.` });
  };

  return (
    <>
      <div className="rounded-xl border border-purple-200 bg-purple-50 p-4 flex flex-col md:flex-row md:items-center gap-3 justify-between">
        <div className="flex gap-3">
          <GraduationCap className="h-6 w-6 text-purple-700 flex-shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-purple-900">
              {overdueCount === total
                ? <>{total} Class {FINAL_CLASS} student{total !== 1 ? "s" : ""} should have moved to Alumni</>
                : <>{total} Class {FINAL_CLASS} student{total !== 1 ? "s" : ""} will move to Alumni automatically</>}
            </p>
            {byDate.map(([date, list]) => (
              <p key={date} className="text-sm text-purple-800">
                {date < today
                  ? <span className="font-semibold text-red-700">{list.length} still waiting: date passed on {fmt(date)}</span>
                  : <>{list.length} after {fmt(date)}{date === today ? " (today is the last day)" : ""}</>}
                <span className="text-purple-600"> · {list.slice(0, 4).map(s => s.name).join(", ")}{list.length > 4 ? ` +${list.length - 4} more` : ""}</span>
              </p>
            ))}
            <p className="text-xs text-purple-700">
              {overdueCount > 0
                ? <>They should move on their own when an admin opens the app. If they are still here, use Move now.{" "}</>
                : <>Nothing to do: they move on their own the day after.{" "}</>}
              Year extended? Change the date. Repeating or results pending? Open the student → Actions → Hold.
              {held.length > 0 && <span className="inline-flex items-center gap-1 ml-1"><PauseCircle className="h-3 w-3" /> {held.length} on hold.</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 flex-shrink-0">
          <Button asChild variant="outline" size="sm" className="border-purple-300 text-purple-800 hover:bg-purple-100 hover:text-purple-900">
            <Link href={`/admin/students?class=${FINAL_CLASS}&status=Active`}>Review students</Link>
          </Button>
          {user?.role === "super_admin" && (
            <Button asChild variant="outline" size="sm" className="border-purple-300 text-purple-800 hover:bg-purple-100 hover:text-purple-900">
              <Link href="/admin/settings?tab=academicYear">Change date</Link>
            </Button>
          )}
          <Button size="sm" className="bg-purple-700 hover:bg-purple-800" onClick={() => setConfirm(true)}>
            Move now
          </Button>
        </div>
      </div>

      <Dialog open={confirm} onOpenChange={v => { if (!moving) setConfirm(v); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Move {total} student{total !== 1 ? "s" : ""} to Alumni now?</DialogTitle>
            <DialogDescription>
              They complete Class {FINAL_CLASS} today ({fmt(today)}) instead of waiting for the date, and leave the
              active student list. Students on hold are not included.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-48 overflow-y-auto rounded-md border divide-y text-sm">
            {upcoming.map(({ student }) => (
              <div key={student.id} className="px-3 py-1.5 flex justify-between gap-2">
                <span className="truncate">{student.name}</span>
                <span className="text-xs text-muted-foreground shrink-0">{student.board ?? ""}</span>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={moving}>Cancel</Button>
            <Button className="bg-purple-700 hover:bg-purple-800" onClick={moveNow} disabled={moving}>
              {moving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Move to Alumni
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
