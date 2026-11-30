"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, CalendarClock, Clock, Layers, Loader2, Pencil, Plus, Timer, Trash2, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { facultyMatches } from "@/lib/facultySuggest";
import { toast } from "@/hooks/use-toast";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { setDocument } from "@/services/firestoreService";
import { teachingBoard } from "@/config/academics";
import { useClassSubjects } from "@/hooks/use-class-subjects";
import { TimeField } from "@/components/timetable/time-field";
import { PrintPortal } from "@/components/print-portal";
import { cn } from "@/lib/utils";
import {
  STANDARD_TIMETABLES, WEEK_DAYS, batchTimetableDocId, cleanRow, presetFor, sortRows, standardDocId, timeRange,
  type StandardRow, type StandardTimetableDoc, type WeekDay,
} from "@/lib/standardTimetable";
import { logAuditAuto } from "@/lib/auditLogger";
import { SESSION_KINDS, classBatchLabel } from "@/lib/classBatches";
import { useBatchSubjects } from "@/hooks/useBatchSubjects";

interface Props {
  classNumber: string;
  board: string;
  branchId: string;
  /** Admins can edit; the student portal only reads. */
  editable?: boolean;
  /** Make the browser's Print output just this chart (Class Timetable page). Defaults to `editable`. */
  printable?: boolean;
  /** A batch ("1" | "2" | "3"): that batch's own timetable instead of the class one (Class 10: Science / Maths only). */
  batch?: string;
}

const ordinal = (n: string) => {
  const v = Number(n);
  const s = v % 100 >= 11 && v % 100 <= 13 ? "TH" : ({ 1: "ST", 2: "ND", 3: "RD" } as Record<number, string>)[v % 10] ?? "TH";
  return `${v}${s}`;
};

// One colour per subject, picked from its name so it stays the same everywhere.
// Full class names (not built strings) so Tailwind keeps them.
const PALETTE = [
  { card: "bg-sky-50 border-sky-200",         text: "text-sky-800",     dot: "bg-sky-500", accent: "border-l-sky-500" },
  { card: "bg-emerald-50 border-emerald-200", text: "text-emerald-800", dot: "bg-emerald-500", accent: "border-l-emerald-500" },
  { card: "bg-amber-50 border-amber-200",     text: "text-amber-800",   dot: "bg-amber-500", accent: "border-l-amber-500" },
  { card: "bg-violet-50 border-violet-200",   text: "text-violet-800",  dot: "bg-violet-500", accent: "border-l-violet-500" },
  { card: "bg-rose-50 border-rose-200",       text: "text-rose-800",    dot: "bg-rose-500", accent: "border-l-rose-500" },
  { card: "bg-teal-50 border-teal-200",       text: "text-teal-800",    dot: "bg-teal-500", accent: "border-l-teal-500" },
  { card: "bg-indigo-50 border-indigo-200",   text: "text-indigo-800",  dot: "bg-indigo-500", accent: "border-l-indigo-500" },
  { card: "bg-orange-50 border-orange-200",   text: "text-orange-800",  dot: "bg-orange-500", accent: "border-l-orange-500" },
];
function colorFor(subject: string) {
  let h = 0;
  for (const ch of subject.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

const minutes = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const durationLabel = (r: StandardRow) => {
  const d = minutes(r.end) - minutes(r.start);
  const h = Math.floor(d / 60), m = d % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
};
const TODAY = WEEK_DAYS[(new Date().getDay() + 6) % 7];

/** The class + board standard timetable as a Day | Time | Subject chart, with an editor. */
export function StandardTimetable({ classNumber, board, branchId, editable = false, printable = editable, batch }: Props) {
  const docId = batch ? batchTimetableDocId(branchId, classNumber, board, batch) : standardDocId(branchId, classNumber, board);
  const shownBoard = teachingBoard(classNumber, board);
  const { data, loading } = useFirestoreCollection<StandardTimetableDoc>(STANDARD_TIMETABLES, branchId);
  const saved = data.find(d => d.id === docId);
  const rows = useMemo(() => sortRows(saved?.rows ?? []), [saved]);

  // First visit to a class + board that has a starting chart: write it once.
  useEffect(() => {
    if (!editable || loading || saved || batch) return;   // batches start empty
    const preset = presetFor(classNumber, board);
    if (!preset) return;
    setDocument(STANDARD_TIMETABLES, docId, {
      classNumber, board: shownBoard, rows: preset, branchId,
    }).catch(err => console.error("Standard timetable not seeded:", err));
  }, [editable, loading, saved, docId, classNumber, board, shownBoard, branchId]);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<StandardRow[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setEditing(false); }, [docId]);

  // Academics → Subjects for this class/board, plus any subject already on the timetable.
  // Only real subjects of this class (Classes & Subjects) are offered — not other timetable
  // entries such as the Sunday "Unit Test" slot. A row keeps showing its own saved value.
  const { options: classSubjects } = useClassSubjects(classNumber, board);
  // A batch timetable offers the class's "Batch Subjects" (Classes & Subjects) — e.g.
  // Science & Maths — or every subject when the batches cover them all.
  const { subjectsFor } = useBatchSubjects(editable ? branchId : null);
  const batchSubjects = batch ? subjectsFor(classNumber, board).subjects : null;
  const subjects: string[] = batchSubjects ?? classSubjects;
  const optionsFor = (current: string) =>
    !current || subjects.some(s => s.toLowerCase() === current.toLowerCase()) ? subjects : [current, ...subjects];

  // Faculty choices: active teachers (only loaded where the chart can be edited).
  const { data: staff } = useFirestoreCollection<{ id: string; name: string; role?: string; status?: string; subjects?: string[]; classes?: string[] }>("staff", editable ? branchId : null);
  const teachers = useMemo(() => staff
    .filter(t => (t.role ?? "").toLowerCase() === "teacher" && (t.status ?? "Active") === "Active")
    .sort((a, b) => a.name.localeCompare(b.name)), [staff]);
  const NO_TEACHER = "__none__";

  /**
   * Picking a subject fills Faculty from the staff records when one teacher clearly
   * matches (subject + class). It never replaces the admin's choice — unless the new
   * subject isn't one that teacher teaches.
   */
  const chooseSubject = (i: number, subject: string) => {
    const row = draft[i];
    const { best } = facultyMatches(teachers, subject, classNumber, board);
    const current = row?.teacherId ? teachers.find(t => t.id === row.teacherId) : undefined;
    const currentTeaches = !!current && facultyMatches([current], subject, classNumber, board).matching.length > 0;
    const keep = !!row?.teacherId && (currentTeaches || !best);
    update(i, keep || !best ? { subject } : { subject, teacherId: best.id, teacherName: best.name });
  };
  /** Faculty list for a row: teachers matching its subject + class first (marked ✓), then everyone else. */
  const facultyOptions = (subject: string) => {
    const { matching } = facultyMatches(teachers, subject, classNumber, board);
    const ids = new Set(matching.map(t => t.id));
    return { matching, others: teachers.filter(t => !ids.has(t.id)) };
  };

  const startEdit = () => { setDraft(rows.map(r => ({ ...r }))); setEditing(true); };
  const update = (i: number, patch: Partial<StandardRow>) =>
    setDraft(d => d.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = () => {
    const last = draft[draft.length - 1];
    setDraft(d => [...d, { day: last?.day ?? "Monday", start: last?.end ?? "17:30", end: "19:00", subject: "", ...(batch ? { kind: "Class" as const } : {}) }]);
  };

  const save = async () => {
    const bad = draft.findIndex(r => !r.subject.trim() || r.end <= r.start);
    if (bad >= 0) {
      toast({
        title: `Check row ${bad + 1}`,
        description: !draft[bad].subject.trim() ? "Choose a subject." : "End time must be after the start time.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      await setDocument(STANDARD_TIMETABLES, docId, {
        classNumber, board: shownBoard, branchId,
        ...(batch ? { batch } : {}),
        rows: sortRows(draft.map(cleanRow)),
      });
      const which = `STD ${ordinal(classNumber)} (${shownBoard})${batch ? ` ${classBatchLabel(batch)}` : ""}`;
      logAuditAuto("Update", STANDARD_TIMETABLES, `Saved standard timetable: ${which} — ${draft.length} period${draft.length !== 1 ? "s" : ""}`);
      toast({ title: "Timetable saved", description: which });
      setEditing(false);
    } catch (err: any) {
      toast({ title: "Could not save timetable", description: err?.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // Read-only (student portal): nothing to show until the academy publishes a chart.
  if (!editable && !loading && rows.length === 0) return null;

  return (
    <Card className="border-none shadow-sm overflow-hidden">
      <div className="bg-gradient-to-r from-[#1E2A4A] to-[#0D7C8F] text-white p-5 flex flex-wrap justify-between items-center gap-4">
        <ChartTitle classNumber={classNumber} board={shownBoard} rows={rows} showStats={!editing} batch={batch} />
        {editable && (
          <div className="flex gap-2 print:hidden">
            {editing ? (
              <>
                <Button size="sm" variant="outline" className="bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white" onClick={() => setEditing(false)} disabled={saving}>
                  <X className="h-4 w-4 mr-1" /> Cancel
                </Button>
                <Button size="sm" className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={save} disabled={saving}>
                  {saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Save
                </Button>
              </>
            ) : (
              <Button size="sm" variant="outline" className="bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white" onClick={startEdit}>
                <Pencil className="h-4 w-4 mr-1" /> Edit
              </Button>
            )}
          </div>
        )}
      </div>

      <CardContent className="p-0 overflow-x-auto">
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : editing ? (
          <div className="p-4 space-y-3">
            {draft.length === 0 && <p className="text-sm text-muted-foreground">No rows yet. Add the first one.</p>}
            {draft.map((r, i) => (
              <div key={i} className="flex flex-wrap items-end gap-3 rounded-lg border p-3 bg-slate-50/50">
                <div className="grid gap-2">
                  <span className="text-sm font-medium">Day</span>
                  <Select value={r.day} onValueChange={v => update(i, { day: v as WeekDay })}>
                    <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
                    <SelectContent>{WEEK_DAYS.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <TimeField id={`std-${i}-start`} label="Start" value={r.start} onChange={v => update(i, { start: v })} />
                <TimeField id={`std-${i}-end`} label="End" value={r.end} onChange={v => update(i, { end: v })} />
                <div className="grid gap-2 flex-1 min-w-[160px]">
                  <span className="text-sm font-medium">Subject</span>
                  {/* Subjects of this class (Classes & Subjects); a subject saved earlier stays in the list. */}
                  <Select value={r.subject || undefined} onValueChange={v => chooseSubject(i, v)}>
                    <SelectTrigger><SelectValue placeholder={subjects.length ? "Select subject" : "No subjects for this class"} /></SelectTrigger>
                    <SelectContent>
                      {optionsFor(r.subject).length === 0
                        ? <div className="px-2 py-1.5 text-xs text-muted-foreground">Add subjects in Academics → Classes &amp; Subjects.</div>
                        : optionsFor(r.subject).map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2 min-w-[160px]">
                  <span className="text-sm font-medium">Faculty</span>
                  <Select value={r.teacherId || NO_TEACHER}
                    onValueChange={v => update(i, v === NO_TEACHER
                      ? { teacherId: undefined, teacherName: undefined }
                      : { teacherId: v, teacherName: teachers.find(t => t.id === v)?.name ?? r.teacherName })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_TEACHER}>— Not set —</SelectItem>
                      {/* A teacher saved earlier who is no longer active stays selectable. */}
                      {r.teacherId && !teachers.some(t => t.id === r.teacherId) && (
                        <SelectItem value={r.teacherId}>{r.teacherName || "Former teacher"}</SelectItem>
                      )}
                      {(() => {
                        const { matching, others } = facultyOptions(r.subject);
                        return (
                          <>
                            {matching.map(t => <SelectItem key={t.id} value={t.id}>✓ {t.name}</SelectItem>)}
                            {matching.length > 0 && others.length > 0 && <SelectSeparator />}
                            {others.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                          </>
                        );
                      })()}
                    </SelectContent>
                  </Select>
                </div>
                {batch && (
                  <div className="grid gap-2">
                    <span className="text-sm font-medium">Type</span>
                    <Select value={r.kind ?? "Class"} onValueChange={v => update(i, { kind: v as "Class" | "Test" })}>
                      <SelectTrigger className="w-[110px]"><SelectValue /></SelectTrigger>
                      <SelectContent>{SESSION_KINDS.map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                )}
                <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-600" title="Remove row"
                  onClick={() => setDraft(d => d.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="gap-1.5" onClick={addRow}>
              <Plus className="h-4 w-4" /> Add Row
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="py-14 text-center text-sm text-muted-foreground">
            {batch ? `No timetable for ${classBatchLabel(batch)} yet.` : "No standard timetable for this class yet."}{editable && <> Click <span className="font-semibold">Edit</span> to add {batch ? (batchSubjects ? `its ${batchSubjects.join(" / ")} classes and tests` : "its periods") : "one"}.</>}
          </div>
        ) : (
          <ChartBody rows={rows} />
        )}
      </CardContent>

      {/* What "Print Timetable" prints: the saved chart alone, compact, on one A4 page. */}
      {printable && !loading && rows.length > 0 && (
        <PrintPortal>
          <div className="overflow-hidden rounded-xl border">
            <div className="bg-gradient-to-r from-[#1E2A4A] to-[#0D7C8F] text-white px-5 py-3 flex justify-between items-center gap-4">
              <ChartTitle classNumber={classNumber} board={shownBoard} rows={rows} showStats compact batch={batch} />
            </div>
            <ChartBody rows={rows} compact />
          </div>
        </PrintPortal>
      )}
    </Card>
  );
}

// ─── Chart pieces (shared by the screen and the print copy) ──────────────────

function ChartTitle({ classNumber, board, rows, showStats, compact = false, batch }: {
  classNumber: string; board: string; rows: StandardRow[]; showStats: boolean; compact?: boolean; batch?: string;
}) {
  const subjects = new Set(rows.map(r => r.subject)).size;
  const mins = rows.reduce((t, r) => t + Math.max(0, minutes(r.end) - minutes(r.start)), 0);
  return (
    <>
      <div className="flex items-center gap-4">
        <div className={cn("rounded-xl bg-white/15 flex items-center justify-center", compact ? "h-9 w-9" : "h-12 w-12")}>
          <CalendarClock className={compact ? "h-5 w-5" : "h-6 w-6"} />
        </div>
        <div>
          <p className="text-[11px] font-semibold tracking-[0.2em] text-white/70">TIMELINE CHART</p>
          <h3 className={cn("font-bold leading-tight", compact ? "text-lg" : "text-xl")}>
            STD {ordinal(classNumber)} <span className="font-medium text-white/80">({board})</span>
            {batch && <span className="ml-2 rounded-full bg-white/20 px-2.5 py-0.5 text-sm font-semibold align-middle">{classBatchLabel(batch)}</span>}
          </h3>
        </div>
      </div>
      {showStats && rows.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {[
            { icon: Layers,   label: "Sessions / week", value: rows.length },
            { icon: Timer,    label: "Hours / week",    value: Math.round((mins / 60) * 10) / 10 },
            { icon: BookOpen, label: "Subjects",        value: subjects },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className={cn("flex items-center gap-2 rounded-lg bg-white/10", compact ? "px-2.5 py-1" : "px-3 py-2")}>
              <Icon className="h-4 w-4 text-white/70" />
              <div className="leading-tight">
                <p className={cn("font-bold", compact ? "text-sm" : "text-base")}>{value}</p>
                <p className="text-[10px] text-white/70">{label}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Subject legend + one row per day. `compact` is the print layout: tighter
 * spacing, three cards per row whatever the paper width, no "Today" marker,
 * and day rows that never split across a page.
 */
function ChartBody({ rows, compact = false }: { rows: StandardRow[]; compact?: boolean }) {
  const perSubject = new Map<string, number>();
  rows.forEach(r => perSubject.set(r.subject, (perSubject.get(r.subject) ?? 0) + 1));
  const legend = [...perSubject.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <div className={cn(compact ? "p-3 space-y-2.5" : "p-4 md:p-5 space-y-4")}>
      <div className="flex flex-wrap gap-2">
        {legend.map(([subject, count]) => {
          const c = colorFor(subject);
          return (
            <span key={subject} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold", c.card, c.text)}>
              <span className={cn("h-2 w-2 rounded-full", c.dot)} />
              {subject}
              <span className="font-normal opacity-70">· {count}/week</span>
            </span>
          );
        })}
      </div>

      <div className="divide-y rounded-xl border bg-white">
        {WEEK_DAYS.map(day => {
          const sessions = rows.filter(r => r.day === day);
          const isToday = !compact && day === TODAY;
          return (
            <div key={day} style={{ breakInside: "avoid", pageBreakInside: "avoid" }}
              className={cn(
                "flex gap-3",
                compact ? "flex-row items-stretch px-3 py-2" : "flex-col sm:flex-row sm:items-stretch p-3",
                isToday && "bg-[#0D7C8F]/[0.04]",
              )}>
              <div className={cn("flex-shrink-0 flex", compact ? "w-28 flex-col justify-center" : "sm:w-32 sm:flex-col items-center sm:items-start sm:justify-center gap-2 sm:gap-0.5 sm:pl-1")}>
                <span className={cn("text-sm font-bold", isToday ? "text-[#0D7C8F]" : "text-[#1E2A4A]")}>{day}</span>
                {isToday
                  ? <span className="rounded-full bg-[#0D7C8F] px-2 py-0.5 text-[10px] font-semibold text-white">Today</span>
                  : <span className="text-[11px] text-muted-foreground">{sessions.length ? `${sessions.length} session${sessions.length > 1 ? "s" : ""}` : ""}</span>}
              </div>
              {sessions.length === 0 ? (
                <div className={cn("flex-1 flex items-center rounded-lg border border-dashed text-xs text-muted-foreground", compact ? "px-3 py-2" : "px-4 py-3")}>No class</div>
              ) : (
                <div className={cn("flex-1 grid gap-2", compact ? "grid-cols-3" : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3")}>
                  {sessions.map((r, i) => {
                    const c = colorFor(r.subject);
                    return (
                      <div key={i} className={cn("rounded-lg border border-l-4", compact ? "px-3 py-1.5" : "px-4 py-2.5 shadow-sm", c.card, c.accent)}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={cn("font-bold text-sm", c.text)}>
                            {r.subject}
                            {r.kind === "Test" && <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-red-700">Test</span>}
                          </span>
                          <span className="text-[10px] font-medium text-muted-foreground">{durationLabel(r)}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
                          <Clock className="h-3 w-3" /> {timeRange(r)}
                        </div>
                        {r.teacherName && <div className="mt-0.5 text-[11px] text-slate-500 truncate">{r.teacherName}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
