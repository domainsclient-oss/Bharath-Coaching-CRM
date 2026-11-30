"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpCircle, GraduationCap, Loader2, RotateCcw, UserCheck, Ban, ArrowRight, History,
  Award, Pencil, ChevronDown, Settings2, PauseCircle, PlayCircle,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { CLASSES, MODES, classLabel, classNumberOf } from "@/config/academics";
import { nextAcademicYear } from "@/config/academicYear";
import { BOARDS } from "@/config/boards";
import { cn } from "@/lib/utils";
import {
  FINAL_CLASS, academicYearOfStudent, historyOf, isFinalClass, moveToAlumni, nextClass, promoteStudent, reactivateStudent, setAlumniHold, todayKey,
  type HistoryEntry, type LifecycleStudent,
} from "@/lib/studentLifecycle";

type Student = LifecycleStudent & { discontinuedDate?: string; discontinuedReason?: string; completedDate?: string };

/**
 * The student header's "Actions" menu: Edit, then by status — Promote (or
 * Complete → Alumni for Class 12), Move to Alumni and Mark Discontinued while
 * Active; Reactivate while Discontinued.
 */
export function StudentLifecycleActions({ student, onChanged, autoOpenReactivate, editHref, onDiscontinue }: {
  student: Student;
  onChanged: () => void;
  /** Link for the Edit item. */
  editHref: string;
  /** Opens the page's discontinue dialog (it owns the fee-settlement form). */
  onDiscontinue?: () => void;
  /** Open the Reactivate dialog on load (e.g. arriving from the student's lead). */
  autoOpenReactivate?: boolean;
}) {
  const { user } = useAuth();
  const by = user?.name ?? user?.email ?? "";
  const status = student.status || "Active";
  const final = isFinalClass(student.class);

  const [confirmPromote, setConfirmPromote] = useState(false);
  const [confirmAlumni, setConfirmAlumni] = useState(false);
  const [reactivateOpen, setReactivateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState(todayKey());
  const [re, setRe] = useState({ class: "", board: "", mode: "", note: "" });
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdReason, setHoldReason] = useState("");
  const held = !!student.alumniHold;

  const toggleHold = async (hold: boolean) => {
    setBusy(true);
    try {
      await setAlumniHold(student, hold, { reason: holdReason, by });
      toast(hold
        ? { title: "On hold", description: `${student.name} will not move to Alumni automatically.` }
        : { title: "Hold released", description: `${student.name} will move to Alumni automatically after the completion date.` });
      setHoldOpen(false);
      onChanged();
    } catch (err: any) {
      toast({ title: "Could not update", description: err?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (autoOpenReactivate && status === "Discontinued") openReactivate();
  }, [autoOpenReactivate, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const openReactivate = () => {
    setDate(todayKey());
    setRe({ class: classNumberOf(student.class), board: student.board ?? BOARDS[0], mode: student.mode ?? MODES[0], note: "" });
    setReactivateOpen(true);
  };

  const promote = async () => {
    setBusy(true);
    try {
      const result = await promoteStudent(student, { date, by });
      toast(result === "Alumni"
        ? { title: "Moved to Alumni", description: `${student.name} completed Class ${FINAL_CLASS}.` }
        : { title: "Promoted", description: `${student.name} is now in ${classLabel(nextClass(student.class))}.` });
      setConfirmPromote(false);
      onChanged();
    } catch (err: any) {
      toast({ title: "Could not update", description: err?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const toAlumni = async () => {
    setBusy(true);
    try {
      await moveToAlumni(student, { date, by });
      toast({ title: "Moved to Alumni", description: `${student.name} left from ${classLabel(classNumberOf(student.class))}.` });
      setConfirmAlumni(false);
      onChanged();
    } catch (err: any) {
      toast({ title: "Could not update", description: err?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const reactivate = async () => {
    if (!re.class || !re.board || !re.mode) return;
    setBusy(true);
    try {
      await reactivateStudent(student, { ...re, date, by });
      toast({ title: "Student reactivated", description: `${student.name} is Active in ${classLabel(re.class)}.` });
      setReactivateOpen(false);
      onChanged();
    } catch (err: any) {
      toast({ title: "Could not reactivate", description: err?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const headerBtn = "bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white";

  return (
    <>
      {/* modal={false}: the menu items open Dialogs; a modal menu closing at the
          same moment can leave the page with pointer-events disabled. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className={headerBtn}>
            <Settings2 className="mr-2 h-4 w-4" /> Actions <ChevronDown className="ml-2 h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem asChild>
            <Link href={editHref} className="cursor-pointer">
              <Pencil className="mr-2 h-4 w-4 text-[#1E2A4A]" /> Edit
            </Link>
          </DropdownMenuItem>

          {status === "Active" && (
            <DropdownMenuItem className="cursor-pointer" onSelect={() => { setDate(todayKey()); setConfirmPromote(true); }}>
              {final
                ? <><GraduationCap className="mr-2 h-4 w-4 text-[#0D7C8F]" /> Complete Class {FINAL_CLASS}</>
                : <><ArrowUpCircle className="mr-2 h-4 w-4 text-[#0D7C8F]" /> Promote to Class {nextClass(student.class) || "?"}</>}
            </DropdownMenuItem>
          )}
          {/* Keep a Class 12 student out of the automatic year-end move */}
          {status === "Active" && final && (
            held ? (
              <DropdownMenuItem className="cursor-pointer" onSelect={() => toggleHold(false)}>
                <PlayCircle className="mr-2 h-4 w-4 text-green-600" /> Release hold (auto Alumni)
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem className="cursor-pointer" onSelect={() => { setHoldReason(""); setHoldOpen(true); }}>
                <PauseCircle className="mr-2 h-4 w-4 text-amber-600" /> Hold from auto Alumni
              </DropdownMenuItem>
            )
          )}
          {/* Class 12 already reaches Alumni via "Complete Class 12" above */}
          {status === "Active" && !final && (
            <DropdownMenuItem className="cursor-pointer" onSelect={() => { setDate(todayKey()); setConfirmAlumni(true); }}>
              <Award className="mr-2 h-4 w-4 text-purple-600" /> Move to Alumni
            </DropdownMenuItem>
          )}
          {status === "Discontinued" && (
            <DropdownMenuItem className="cursor-pointer" onSelect={openReactivate}>
              <RotateCcw className="mr-2 h-4 w-4 text-green-600" /> Reactivate
            </DropdownMenuItem>
          )}

          {status === "Active" && onDiscontinue && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="cursor-pointer text-red-600 focus:text-red-700 focus:bg-red-50" onSelect={onDiscontinue}>
                <Ban className="mr-2 h-4 w-4" /> Mark Discontinued
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Hold from automatic Alumni */}
      <Dialog open={holdOpen} onOpenChange={setHoldOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Hold from auto Alumni</DialogTitle>
            <DialogDescription>
              {student.name} stays Active after the Class {FINAL_CLASS} completion date. You can complete them by hand
              or release the hold any time.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Reason</Label>
            <Select value={holdReason} onValueChange={setHoldReason}>
              <SelectTrigger><SelectValue placeholder="Choose a reason (optional)" /></SelectTrigger>
              <SelectContent>
                {["Repeating Class 12", "Supplementary exam", "Results pending", "Fees pending", "Other"].map(r => (
                  <SelectItem key={r} value={r}>{r}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHoldOpen(false)}>Cancel</Button>
            <Button onClick={() => toggleHold(true)} disabled={busy} className="bg-amber-600 hover:bg-amber-700">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Put on hold
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move to Alumni (any class below 12) */}
      <Dialog open={confirmAlumni} onOpenChange={setConfirmAlumni}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Move to Alumni</DialogTitle>
            <DialogDescription>
              {student.name} is leaving from {classLabel(classNumberOf(student.class))}. They will move to <span className="font-semibold">Alumni</span> and leave the active student list.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Leaving date</Label>
            <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmAlumni(false)}>Cancel</Button>
            <Button onClick={toAlumni} disabled={busy || !date} className="bg-purple-600 hover:bg-purple-700">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Move to Alumni
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Promote / complete */}
      <Dialog open={confirmPromote} onOpenChange={setConfirmPromote}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">{final ? `Complete Class ${FINAL_CLASS}` : "Promote Student"}</DialogTitle>
            <DialogDescription>
              {final
                ? <>{student.name} has finished Class {FINAL_CLASS}. They will move to <span className="font-semibold">Alumni</span>.</>
                : <>{student.name}: {classLabel(classNumberOf(student.class))} <ArrowRight className="inline h-3 w-3" /> {classLabel(nextClass(student.class))}</>}
            </DialogDescription>
          </DialogHeader>
          {!final && (
            <p className="text-sm text-muted-foreground -mt-2">
              Academic year: <span className="font-semibold text-foreground">{academicYearOfStudent(student, date)}</span>{" "}
              <ArrowRight className="inline h-3 w-3" />{" "}
              <span className="font-semibold text-foreground">{nextAcademicYear(academicYearOfStudent(student, date))}</span>
              <span className="block text-xs mt-1">This year&apos;s class details are saved to the student&apos;s Academic History.</span>
            </p>
          )}
          <div className="space-y-1.5">
            <Label>{final ? "Completion date" : "Promotion date"}</Label>
            <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmPromote(false)}>Cancel</Button>
            <Button onClick={promote} disabled={busy || !date} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {final ? "Move to Alumni" : "Promote"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reactivate */}
      <Dialog open={reactivateOpen} onOpenChange={setReactivateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Reactivate {student.name}</DialogTitle>
            <DialogDescription>
              The same record becomes Active again; the earlier admission and discontinuation stay in the history.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Class *</Label>
                <Select value={re.class} onValueChange={v => setRe(r => ({ ...r, class: v }))}>
                  <SelectTrigger><SelectValue placeholder="Class" /></SelectTrigger>
                  <SelectContent>{CLASSES.map(c => <SelectItem key={c} value={c}>{classLabel(c)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Board *</Label>
                <Select value={re.board} onValueChange={v => setRe(r => ({ ...r, board: v }))}>
                  <SelectTrigger><SelectValue placeholder="Board" /></SelectTrigger>
                  <SelectContent>{BOARDS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Mode *</Label>
                <Select value={re.mode} onValueChange={v => setRe(r => ({ ...r, mode: v }))}>
                  <SelectTrigger><SelectValue placeholder="Mode" /></SelectTrigger>
                  <SelectContent>{MODES.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Rejoining date</Label>
              <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Note</Label>
              <Textarea rows={2} value={re.note} placeholder="Optional" onChange={e => setRe(r => ({ ...r, note: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReactivateOpen(false)}>Cancel</Button>
            <Button onClick={reactivate} disabled={busy || !re.class || !re.board || !re.mode} className="bg-green-600 hover:bg-green-700">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Reactivate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── History timeline ─────────────────────────────────────────────────────────

const META: Record<HistoryEntry["type"], { label: string; icon: typeof Award; tone: string }> = {
  admitted:     { label: "Admitted",     icon: UserCheck,     tone: "bg-blue-100 text-blue-600" },
  promoted:     { label: "Promoted",     icon: ArrowUpCircle, tone: "bg-teal-100 text-teal-600" },
  completed:    { label: "Completed → Alumni", icon: Award,   tone: "bg-purple-100 text-purple-600" },
  discontinued: { label: "Discontinued", icon: Ban,           tone: "bg-red-100 text-red-600" },
  reactivated:  { label: "Reactivated",  icon: RotateCcw,     tone: "bg-green-100 text-green-600" },
};

const fmtDate = (d: string) => {
  const t = new Date(`${d}T00:00:00`);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

/** Admission, every class change, discontinuation and return — oldest first. */
export function StudentHistory({ student }: { student: Student }) {
  const items = historyOf(student);
  return (
    <Card className="border-none shadow-sm">
      <CardHeader className="pb-3 border-b">
        <CardTitle className="text-sm font-bold flex items-center gap-2">
          <History className="h-4 w-4 text-[#0D7C8F]" /> Admission &amp; Academic History
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-5">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">No history recorded yet.</p>
        ) : (
          <ol className="relative border-l border-slate-200 ml-4 space-y-5">
            {items.map((e, i) => {
              const m = META[e.type];
              const Icon = m.icon;
              return (
                <li key={i} className="ml-6">
                  <span className={cn("absolute -left-4 flex h-8 w-8 items-center justify-center rounded-full ring-4 ring-white", m.tone)}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-[#1E2A4A]">{m.label}</span>
                    <Badge variant="outline" className="text-[10px]">{fmtDate(e.date)}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {[
                      e.fromClass && e.toClass && e.fromClass !== e.toClass ? `${classLabel(e.fromClass)} → ${classLabel(e.toClass)}`
                        : e.toClass ? classLabel(e.toClass) : e.fromClass ? classLabel(e.fromClass) : "",
                      e.fromYear && e.toYear && e.fromYear !== e.toYear ? `${e.fromYear} → ${e.toYear}` : e.toYear || e.fromYear,
                      e.board, e.mode, e.by && `by ${e.by}`,
                    ].filter(Boolean).join(" · ")}
                  </p>
                  {e.note && <p className="text-sm text-slate-700 mt-1">{e.note}</p>}
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Year-wise academic record: every finished year (frozen when the student was
 * promoted out of it) plus the year they are in now. Earlier years are read
 * from `academicRecords` and are never changed by a later promotion.
 */
export function AcademicHistory({ student }: { student: Student }) {
  const past = [...(student.academicRecords ?? [])].sort((a, b) =>
    (a.academicYear + a.at).localeCompare(b.academicYear + b.at));
  const status = student.status || "Active";
  // The current year is its own row unless it was already closed (Completed → Alumni).
  const showCurrent = status !== "Alumni";
  const currentYear = academicYearOfStudent(student);

  const Row = ({ year, cls, board, mode, subjects, result, tone, current }: {
    year: string; cls?: string; board?: string; mode?: string; subjects?: string[];
    result: React.ReactNode; tone: string; current?: boolean;
  }) => (
    <tr className={cn("border-b last:border-0 align-top", current && "bg-[#0D7C8F]/5")}>
      <td className="py-2.5 pr-3 font-semibold text-[#1E2A4A] whitespace-nowrap">
        {year}
        {current && <Badge className="ml-2 bg-[#0D7C8F] hover:bg-[#0D7C8F] text-[9px] h-4">Current</Badge>}
      </td>
      <td className="py-2.5 pr-3 whitespace-nowrap">{cls ? classLabel(cls) : "—"}</td>
      <td className="py-2.5 pr-3 whitespace-nowrap text-muted-foreground">{[board, mode].filter(Boolean).join(" · ") || "—"}</td>
      <td className="py-2.5 pr-3 text-muted-foreground min-w-[140px]">{subjects?.length ? subjects.join(", ") : "—"}</td>
      <td className="py-2.5"><span className={cn("text-xs font-semibold", tone)}>{result}</span></td>
    </tr>
  );

  return (
    <Card className="border-none shadow-sm">
      <CardHeader className="pb-3 border-b">
        <CardTitle className="text-sm font-bold flex items-center gap-2">
          <GraduationCap className="h-4 w-4 text-[#0D7C8F]" /> Academic History
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-4 space-y-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <span>App No: <span className="font-semibold text-foreground">{student.appNo || "—"}</span></span>
          <span>Admission Date: <span className="font-semibold text-foreground">{student.admissionDate ? fmtDate(String(student.admissionDate).slice(0, 10)) : "—"}</span></span>
          <span>Same student record across all years</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-3 font-bold">Academic Year</th>
                <th className="py-2 pr-3 font-bold">Class</th>
                <th className="py-2 pr-3 font-bold">Board · Mode</th>
                <th className="py-2 pr-3 font-bold">Subjects</th>
                <th className="py-2 font-bold">Result</th>
              </tr>
            </thead>
            <tbody>
              {past.map(r => (
                <Row key={r.at} year={r.academicYear} cls={r.class} board={r.board} mode={r.mode} subjects={r.subjects}
                  tone={r.outcome === "Completed" ? "text-purple-600" : "text-green-700"}
                  result={r.outcome === "Completed"
                    ? <>Completed → Alumni · {fmtDate(r.date)}</>
                    : <>Promoted to {classLabel(r.toClass ?? "")}{r.toYear ? ` (${r.toYear})` : ""} · {fmtDate(r.date)}</>} />
              ))}
              {showCurrent && (
                <Row year={currentYear} cls={classNumberOf(student.class)} board={student.board} mode={student.mode}
                  subjects={student.subjects} current
                  tone={status === "Discontinued" ? "text-red-600" : "text-[#0D7C8F]"}
                  result={status === "Discontinued"
                    ? <>Discontinued{student.discontinuedDate ? ` · ${fmtDate(student.discontinuedDate)}` : ""}</>
                    : "In progress"} />
              )}
            </tbody>
          </table>
        </div>
        {past.length === 0 && (
          <p className="text-xs text-muted-foreground">Previous years appear here once the student is promoted.</p>
        )}
      </CardContent>
    </Card>
  );
}
