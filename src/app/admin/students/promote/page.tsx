"use client";

/**
 * Year-end class progression. Pick a class, tick the students who passed, and
 * promote them one class up — or, for Class 12, complete them into Alumni.
 * Discontinued and Alumni students are never listed here.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, GraduationCap, Loader2, ArrowUpCircle } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { CLASSES, MODE_FILTER_OPTIONS, classLabel, classNumberOf } from "@/config/academics";
import { BOARD_FILTER_OPTIONS } from "@/config/boards";
import {
  FINAL_CLASS, isFinalClass, nextClass, promoteStudent, todayKey, type LifecycleStudent,
} from "@/lib/studentLifecycle";

type StudentDoc = LifecycleStudent & { appNo?: string };

export default function PromoteStudentsPage() {
  const { user } = useAuth();
  const { currentBranch } = useBranch();
  const { data: students, loading } = useFirestoreCollection<StudentDoc>("students", currentBranch);

  const [cls, setCls] = useState("10");

  // A link can open a class directly, e.g. /admin/students/promote?class=12
  // from the dashboard's "Class 12 → Alumni" reminder.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("class");
    if (wanted && CLASSES.includes(wanted)) setCls(wanted);
  }, []);
  const [board, setBoard] = useState("All");
  const [mode, setMode] = useState("All");
  const [date, setDate] = useState(todayKey());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);

  const active = useMemo(() => students.filter(s => (s.status || "Active") === "Active"), [students]);

  const countByClass = useMemo(() => {
    const m = new Map<string, number>();
    active.forEach(s => { const n = classNumberOf(s.class); m.set(n, (m.get(n) ?? 0) + 1); });
    return m;
  }, [active]);

  const list = useMemo(() => active
    .filter(s =>
      classNumberOf(s.class) === cls &&
      (board === "All" || s.board === board) &&
      (mode === "All" || s.mode === mode))
    .sort((a, b) => a.name.localeCompare(b.name)),
  [active, cls, board, mode]);

  const final = isFinalClass(cls);
  const target = final ? "Alumni" : classLabel(nextClass(cls));
  const chosen = list.filter(s => selected.has(s.id));
  const allTicked = list.length > 0 && chosen.length === list.length;

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const changeClass = (v: string) => { setCls(v); setSelected(new Set()); };

  const run = async () => {
    setConfirm(false);
    setRunning(true);
    const by = user?.name ?? user?.email ?? "";
    let ok = 0;
    const failed: string[] = [];
    for (const s of chosen) {
      try {
        await promoteStudent(s, { date, by });
        ok++;
      } catch {
        failed.push(s.name);
      }
    }
    setRunning(false);
    setSelected(new Set());
    toast(failed.length
      ? { title: `${ok} done, ${failed.length} failed`, description: failed.join(", "), variant: "destructive" }
      : { title: final ? `${ok} moved to Alumni` : `${ok} promoted to ${target}` });
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Promote Students" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/students" className="hover:text-[#0D7C8F]">Students</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Promote Students</span>
        </div>

        <div>
          <h2 className="text-2xl font-bold text-[#1E2A4A]">Promote Students</h2>
          <p className="text-sm text-muted-foreground">
            Move Active students to the next class at year end. Class {FINAL_CLASS} students who finish move to <span className="font-semibold">Alumni</span>.
            Discontinued students are not listed — they are in Leads until reactivated.
          </p>
        </div>

        {/* Class picker */}
        <div className="flex flex-wrap gap-2">
          {CLASSES.map(c => (
            <button key={c} onClick={() => changeClass(c)}
              className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                c === cls ? "border-[#0D7C8F] bg-[#0D7C8F] text-white" : "bg-white text-[#1E2A4A] hover:border-[#0D7C8F]/40"}`}>
              {classLabel(c)} <span className={`ml-1 text-xs ${c === cls ? "text-white/80" : "text-muted-foreground"}`}>({countByClass.get(c) ?? 0})</span>
            </button>
          ))}
        </div>

        <Card className="border-none shadow-sm">
          <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b">
            <div>
              <CardTitle className="text-lg font-bold text-[#1E2A4A] flex items-center gap-2">
                {classLabel(cls)} <ArrowRight className="h-4 w-4 text-muted-foreground" />
                <span className={final ? "text-purple-700" : "text-[#0D7C8F]"}>{target}</span>
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">{list.length} active student{list.length === 1 ? "" : "s"} · {chosen.length} selected</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Select value={board} onValueChange={v => { setBoard(v); setSelected(new Set()); }}>
                <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
                <SelectContent>{BOARD_FILTER_OPTIONS.map(b => <SelectItem key={b} value={b}>{b === "All" ? "All Boards" : b}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={mode} onValueChange={v => { setMode(v); setSelected(new Set()); }}>
                <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
                <SelectContent>{MODE_FILTER_OPTIONS.map(m => <SelectItem key={m} value={m}>{m === "All" ? "All Modes" : m}</SelectItem>)}</SelectContent>
              </Select>
              <div className="space-y-1">
                <Label className="text-[11px]">{final ? "Completion date" : "Promotion date"}</Label>
                <Input type="date" className="w-[150px]" value={date} onChange={e => setDate(e.target.value)} />
              </div>
              <Button onClick={() => setConfirm(true)} disabled={!chosen.length || running || !date}
                className={final ? "bg-purple-700 hover:bg-purple-800 gap-2" : "bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 gap-2"}>
                {running ? <Loader2 className="h-4 w-4 animate-spin" /> : final ? <GraduationCap className="h-4 w-4" /> : <ArrowUpCircle className="h-4 w-4" />}
                {final ? `Move ${chosen.length || ""} to Alumni` : `Promote ${chosen.length || ""} to ${target}`}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox checked={allTicked} onCheckedChange={() => setSelected(allTicked ? new Set() : new Set(list.map(s => s.id)))} />
                  </TableHead>
                  <TableHead>App No</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Board</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Moves to</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={6}><Skeleton className="h-24 w-full" /></TableCell></TableRow>
                ) : list.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="h-28 text-center text-muted-foreground">No active students in {classLabel(cls)}.</TableCell></TableRow>
                ) : list.map(s => (
                  <TableRow key={s.id} className={selected.has(s.id) ? "bg-blue-50/50" : ""}>
                    <TableCell><Checkbox checked={selected.has(s.id)} onCheckedChange={() => toggle(s.id)} /></TableCell>
                    <TableCell className="text-xs">{s.appNo ?? "—"}</TableCell>
                    <TableCell>
                      <Link href={`/admin/students/${s.id}`} className="text-sm font-semibold text-[#1E2A4A] hover:text-[#0D7C8F] hover:underline">{s.name}</Link>
                      {s.alumniHold && (
                        <Badge className="ml-2 bg-amber-100 text-amber-800 hover:bg-amber-100 text-[10px]" title={s.alumniHoldReason || undefined}>
                          Hold{s.alumniHoldReason ? ` · ${s.alumniHoldReason}` : ""}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{s.board ?? "—"}</Badge></TableCell>
                    <TableCell className="text-xs">{s.mode ?? "—"}</TableCell>
                    <TableCell>
                      <Badge className={final ? "bg-purple-100 text-purple-700 hover:bg-purple-100" : "bg-teal-100 text-teal-700 hover:bg-teal-100"}>{target}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </main>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{final ? `Move ${chosen.length} student(s) to Alumni?` : `Promote ${chosen.length} student(s)?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {final
                ? `They completed Class ${FINAL_CLASS} and will leave the active student list.`
                : `${classLabel(cls)} → ${target}.`} Each student&apos;s history keeps a record of this change.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={run} className={final ? "bg-purple-700 hover:bg-purple-800" : "bg-[#0D7C8F] hover:bg-[#0D7C8F]/90"}>
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
