"use client";

/**
 * Settings → Academic Year: the day Class 12 finishes each year, with an
 * optional different day per board. The automatic Class 12 → Alumni move
 * happens the day after (see studentLifecycle.ts).
 */

import { useEffect, useMemo, useState } from "react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/config/firebase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Save, Trash2, CalendarClock, PauseCircle, Pencil } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { BOARDS } from "@/config/boards";
import { academicYearEndDate, academicYearOf, nextAcademicYear } from "@/config/academicYear";
import { ACADEMIC_CALENDAR_DOC, useAcademicCalendar, type AcademicCalendar } from "@/lib/academicCalendar";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { useBranch } from "@/context/BranchContext";
import { isFinalClass, knownAcademicYear, todayKey, type LifecycleStudent } from "@/lib/studentLifecycle";
import { logAuditAuto } from "@/lib/auditLogger";

interface YearForm { completionDate: string; boards: { board: string; date: string }[] }

const fmt = (key: string) =>
  key ? new Date(`${key}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

export function AcademicYearSettings() {
  const { currentBranch } = useBranch();
  const { calendar, loading } = useAcademicCalendar();
  const { data: students } = useFirestoreCollection<LifecycleStudent>("students", currentBranch);
  const [form, setForm] = useState<Record<string, YearForm>>({});
  const [saving, setSaving] = useState(false);
  // The one year open in the editor. Defaults to the current year.
  const [editing, setEditing] = useState<string | null>(null);
  // Years with a row of their own (saved, or added here). Removing a year takes it out.
  const [listed, setListed] = useState<string[]>([]);
  // The "Add academic year" form, when open.
  const [adding, setAdding] = useState<{ year: string; date: string } | null>(null);

  const current = academicYearOf();
  const year = editing ?? current;
  const today = todayKey();

  useEffect(() => {
    if (loading) return;
    const saved = Object.keys(calendar).filter(y => /^\d{4}-\d{4}$/.test(y));
    setListed(saved);
    setForm(Object.fromEntries(saved.map(y => [y, {
      completionDate: calendar[y]?.completionDate ?? "",
      boards: Object.entries(calendar[y]?.boards ?? {}).map(([board, date]) => ({ board, date })),
    }])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Active Class 12 students per year (and how many are on hold).
  const counts = useMemo(() => {
    const map = new Map<string, { total: number; held: number; byBoard: Record<string, number> }>();
    students
      .filter(s => (s.status || "Active") === "Active" && isFinalClass(s.class))
      .forEach(s => {
        const y = knownAcademicYear(s);
        if (!y) return;
        const c = map.get(y) ?? { total: 0, held: 0, byBoard: {} };
        c.total++;
        if (s.alumniHold) c.held++;
        const b = (s.board ?? "").toUpperCase();
        if (b) c.byBoard[b] = (c.byBoard[b] ?? 0) + 1;
        map.set(y, c);
      });
    return map;
  }, [students]);

  // The current year, every listed year, and any year with active Class 12 students.
  const years = useMemo(
    () => [...new Set([current, ...listed, ...counts.keys()])].sort().reverse(),
    [current, listed, counts],
  );

  // Future years that can still be added (the next ten not already in the table).
  const addableYears = useMemo(() => {
    const out: string[] = [];
    let y = current;
    for (let i = 0; i < 10; i++) {
      y = nextAcademicYear(y);
      if (!years.includes(y)) out.push(y);
    }
    return out;
  }, [current, years]);

  const openAdd = () => {
    const first = addableYears[0];
    if (first) setAdding({ year: first, date: academicYearEndDate(first) });
  };

  const confirmAdd = () => {
    if (!adding?.year || !adding.date) return;
    setListed(l => [...l, adding.year]);
    setForm(f => ({ ...f, [adding.year]: { completionDate: adding.date, boards: [] } }));
    setEditing(adding.year);
    setAdding(null);
  };

  // Drops the year's dates. Takes effect on Save, like every other change here.
  const removeYear = (yr: string) => {
    setListed(l => l.filter(x => x !== yr));
    setForm(f => { const { [yr]: _, ...rest } = f; return rest; });
    if (editing === yr) setEditing(null);
  };

  const updateYear = (year: string, patch: Partial<YearForm>) =>
    setForm(f => ({ ...f, [year]: { ...(f[year] ?? { completionDate: "", boards: [] }), ...patch } }));

  const handleSave = async () => {
    const years: AcademicCalendar = {};
    for (const [year, y] of Object.entries(form)) {
      const boards: Record<string, string> = {};
      for (const row of y.boards) {
        if (!row.board || !row.date) continue;
        const key = row.board.toUpperCase();
        if (boards[key]) {
          toast({ title: "Board listed twice", description: `${row.board} has two dates in ${year}.`, variant: "destructive" });
          return;
        }
        boards[key] = row.date;
      }
      if (y.completionDate || Object.keys(boards).length) {
        years[year] = {
          ...(y.completionDate ? { completionDate: y.completionDate } : {}),
          ...(Object.keys(boards).length ? { boards } : {}),
        };
      }
    }
    setSaving(true);
    try {
      await setDoc(doc(db, ...ACADEMIC_CALENDAR_DOC), { years, updatedAt: serverTimestamp() });
      logAuditAuto("Update", "settings",
        `Saved academic year dates: ${Object.entries(years).map(([y, v]) => `${y} — ${[v.completionDate && `completion ${v.completionDate}`, ...Object.entries(v.boards ?? {}).map(([b, d]) => `${b} ${d}`)].filter(Boolean).join(", ")}`).join("; ") || "cleared"}`);
      toast({ title: "Academic year saved", description: "Class 12 students move to Alumni the day after these dates." });
    } catch {
      toast({ title: "Error", description: "Failed to save.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="space-y-3">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>;

  const y = form[year] ?? { completionDate: "", boards: [] };
  const effective = y.completionDate || academicYearEndDate(year);
  const c = counts.get(year);
  const usedBoards = new Set(y.boards.map(b => b.board.toUpperCase()));

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        The academic year runs June to May. Set the day Class 12 finishes. Students are moved to Alumni
        automatically <span className="font-semibold text-foreground">the day after</span>. Leave a date empty to
        use the default (31 May). A board with its own date overrides the year&apos;s date for that board.
        Students on Hold are never moved automatically.
      </p>

          <div className="rounded-lg border bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#0D7C8F]" />
                <span className="font-bold text-[#1E2A4A]">{year}</span>
                {year === current && <Badge className="bg-[#0D7C8F]/10 text-[#0D7C8F] hover:bg-[#0D7C8F]/10">Current year</Badge>}
              </div>
              <span className="text-xs text-muted-foreground flex items-center gap-2">
                {c ? `${c.total} active Class 12 student${c.total !== 1 ? "s" : ""}` : "No active Class 12 students"}
                {c?.held ? <span className="flex items-center gap-1 text-amber-700"><PauseCircle className="h-3 w-3" /> {c.held} on hold</span> : null}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Class 12 completion date (all boards)</Label>
                <Input type="date" value={y.completionDate} onChange={e => updateYear(year, { completionDate: e.target.value })} />
                <p className="text-[11px] text-muted-foreground">
                  {y.completionDate ? "Moves to Alumni after " : "Default: moves to Alumni after "}{fmt(effective)}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Different date for a board</Label>
              {y.boards.length === 0 && <p className="text-[11px] text-muted-foreground">None. Every board uses the date above.</p>}
              {y.boards.map((row, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                  <Select value={row.board} onValueChange={v => updateYear(year, { boards: y.boards.map((r, j) => j === i ? { ...r, board: v } : r) })}>
                    <SelectTrigger className="h-9"><SelectValue placeholder="Board" /></SelectTrigger>
                    <SelectContent>
                      {BOARDS.filter(b => b.toUpperCase() === row.board.toUpperCase() || !usedBoards.has(b.toUpperCase())).map(b => (
                        <SelectItem key={b} value={b}>{b}{c?.byBoard[b.toUpperCase()] ? ` (${c.byBoard[b.toUpperCase()]})` : ""}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input type="date" className="h-9" value={row.date}
                    onChange={e => updateYear(year, { boards: y.boards.map((r, j) => j === i ? { ...r, date: e.target.value } : r) })} />
                  <Button variant="ghost" size="icon" className="h-9 w-9 text-red-500 hover:bg-red-50"
                    onClick={() => updateYear(year, { boards: y.boards.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              {y.boards.length < BOARDS.length && (
                <Button variant="outline" size="sm" className="h-8 text-xs gap-1"
                  onClick={() => updateYear(year, { boards: [...y.boards, { board: "", date: "" }] })}>
                  <Plus className="h-3 w-3" /> Add board date
                </Button>
              )}
            </div>
          </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[#1E2A4A]">All academic years</span>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={openAdd} disabled={!!adding || !addableYears.length}>
          <Plus className="h-3 w-3" /> Add academic year
        </Button>
      </div>

      {adding && (
        <div className="rounded-lg border bg-white p-4 grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
          <div className="space-y-1.5">
            <Label className="text-xs">Academic year</Label>
            <Select value={adding.year} onValueChange={v => setAdding({ year: v, date: academicYearEndDate(v) })}>
              <SelectTrigger className="h-9"><SelectValue placeholder="Year" /></SelectTrigger>
              <SelectContent>
                {addableYears.map(yr => <SelectItem key={yr} value={yr}>{yr}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Class 12 completion date</Label>
            <Input type="date" className="h-9" value={adding.date} onChange={e => setAdding({ ...adding, date: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <Button size="sm" className="h-9 bg-[#1E2A4A] hover:bg-[#0D7C8F]" onClick={confirmAdd} disabled={!adding.date}>Add</Button>
            <Button variant="ghost" size="sm" className="h-9" onClick={() => setAdding(null)}>Cancel</Button>
          </div>
        </div>
      )}

      <div className="rounded-lg border bg-white overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Academic year</TableHead>
              <TableHead>Class 12 completion date</TableHead>
              <TableHead>Board dates</TableHead>
              <TableHead>Active Class 12</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-32" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {years.map(yr => {
              const f = form[yr] ?? { completionDate: "", boards: [] };
              const date = f.completionDate || academicYearEndDate(yr);
              const n = counts.get(yr);
              const boards = f.boards.filter(b => b.board && b.date);
              const passed = today > date;
              return (
                <TableRow key={yr} className={yr === year ? "bg-[#0D7C8F]/5" : undefined}>
                  <TableCell className="font-semibold text-[#1E2A4A] whitespace-nowrap">
                    {yr}
                    {yr === current && <Badge className="ml-2 bg-[#0D7C8F]/10 text-[#0D7C8F] hover:bg-[#0D7C8F]/10">Current</Badge>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {fmt(date)}
                    {!f.completionDate && <span className="ml-1 text-xs text-muted-foreground">(default)</span>}
                  </TableCell>
                  <TableCell className="text-xs">
                    {boards.length ? boards.map(b => <div key={b.board}>{b.board}: {fmt(b.date)}</div>) : "—"}
                  </TableCell>
                  <TableCell>
                    {n?.total ?? 0}
                    {n?.held ? <span className="ml-1 text-xs text-amber-700">({n.held} on hold)</span> : null}
                  </TableCell>
                  <TableCell className={passed ? "text-slate-500" : "text-green-700"}>
                    {passed ? "Date passed" : "Not reached yet"}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      {yr === year
                        ? <span className="text-xs font-medium text-[#0D7C8F] px-2">Editing</span>
                        : <Button variant="ghost" size="sm" className="h-8 text-xs gap-1" onClick={() => setEditing(yr)}>
                            <Pencil className="h-3 w-3" /> Edit
                          </Button>}
                      {yr !== current && listed.includes(yr) && (
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:bg-red-50"
                          title={`Remove ${yr}`} aria-label={`Remove ${yr}`} onClick={() => removeYear(yr)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Button type="button" onClick={handleSave} className="bg-[#1E2A4A] hover:bg-[#0D7C8F]" disabled={saving}>
        <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save Changes"}
      </Button>
    </div>
  );
}
