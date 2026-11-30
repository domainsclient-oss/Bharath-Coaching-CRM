
"use client";

import { useState, useMemo, useEffect } from "react";
import { useBatchSubjects } from "@/hooks/useBatchSubjects";
import { useTimeSlotRows } from "@/hooks/useTimeSlotRows";
import { batchNumbersFor, classBatchLabel, hasClassBatches } from "@/lib/classBatches";
import Link from "next/link";
import {
  Plus,
  ChevronRight,
  Printer,
  Clock,
  MoreVertical,
  Calendar,
  Video,
  MapPin,
  Trash2,
  Pencil,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup,
  SelectLabel,
  SelectSeparator,
} from "@/components/ui/select";
import { teaches } from "@/lib/subjects";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as DatePicker } from "@/components/ui/calendar";
import { addDays, format, isValid, parse, startOfDay, startOfWeek } from "date-fns";
import { cn } from "@/lib/utils";
import { BOARDS } from "@/config/boards";
import { ALL_BOARDS, CLASSES, MODE_FILTER_OPTIONS, batchClassNumber, classLabel } from "@/config/academics";
import { TIME_SLOTS, DAYS, TimetableEntry } from "@/data/academicsData";
import { formatSlot, joinTime, parseSlot, slotStartMinutes, splitTime } from "@/lib/timeSlot";
// Spelled out in the picker; the grid keeps the short form it is sized for.
// Shared with the student portal so both read one day key.
import { DAY_LABELS, dayKey } from "@/lib/timetableDay";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument, deleteDocument, updateDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { TimeField } from "@/components/timetable/time-field";
import { StandardTimetable } from "@/components/timetable/standard-timetable";

/** Fallback when a stored label cannot be read back into two times. */
const DEFAULT_TIMES = { start: "10:00", end: "11:00" };

const DATE_FORMAT = "dd/MM/yyyy";

/** "5/9/2026", "05-09-2026" and "05.09.2026" all read as 5 September 2026. */
const parseTypedDate = (text: string): Date | null => {
  const normalised = text.trim().replace(/[.-]/g, "/");
  // Require a four-digit year so "05/09/202" is not taken as the year 202 mid-typing.
  if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(normalised)) return null;
  const date = parse(normalised, "d/M/yyyy", new Date());
  return isValid(date) ? date : null;
};

/**
 * A date that can be typed as DD/MM/YYYY or picked from the calendar button
 * at the end of the field. A typed date is applied as soon as it is complete
 * and valid; anything else is put back to the current date on blur.
 */
const DateField = ({
  id, value, onChange,
}: { id: string; value: Date; onChange: (next: Date) => void }) => {
  const formatted = format(value, DATE_FORMAT);
  const [text, setText] = useState(formatted);
  const [open, setOpen] = useState(false);

  // Follow the date when it changes from the picker.
  useEffect(() => { setText(formatted); }, [formatted]);

  const invalid = text !== formatted && parseTypedDate(text) === null;

  const handleType = (next: string) => {
    setText(next);
    const date = parseTypedDate(next);
    if (date) onChange(date);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        value={text}
        placeholder="DD/MM/YYYY"
        inputMode="numeric"
        maxLength={10}
        aria-invalid={invalid}
        className={cn("h-10 pr-11", invalid && "border-destructive focus-visible:ring-destructive")}
        onChange={(e) => handleType(e.target.value)}
        onBlur={() => setText(formatted)}
        onKeyDown={(e) => { if (e.key === "Enter") setText(formatted); }}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 text-muted-foreground hover:text-[#0D7C8F]"
            aria-label="Open date picker"
          >
            <Calendar className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <DatePicker
            mode="single"
            selected={value}
            defaultMonth={value}
            onSelect={(date) => {
              if (date) onChange(date);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
};

export default function ClassTimetablePage() {
  useAuth();
  const { currentBranch } = useBranch();

  const { data: allClasses, loading: classesLoading } = useFirestoreCollection<any>("classes", currentBranch);
  const { data: allSubjects, loading: subjectsLoading } = useFirestoreCollection<any>("subjects", currentBranch);
  const { data: allStaff } = useFirestoreCollection<any>("staff", currentBranch);
  const { data: allEntries, loading: ttLoading } = useFirestoreCollection<TimetableEntry>("timetable", currentBranch);

  // A class is picked by name ("10") and its board separately; together they
  // name the batches whose timetable is shown.
  const [selectedClassNo, setSelectedClassNo] = useState("");
  const [selectedBoard, setSelectedBoard] = useState("");
  const [modeFilter, setModeFilter] = useState("All");
  // Standard = the fixed Day | Time | Subject chart per class + board; Detailed = the slot grid.
  const [view, setView] = useState<"standard" | "detailed">("standard");
  // Class 10: which standard timetable — the common one or a batch's.
  const [stdTab, setStdTab] = useState<string>("common");
  // Weekly grid: one batch of a class split into batches ("All" = every batch).
  const [batchFilter, setBatchFilter] = useState("All");
  const [selectedDate, setSelectedDate] = useState(() => startOfDay(new Date()));
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [deleteEntryId, setDeleteEntryId] = useState<string | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);

  // Form state for new slot. Day and time are pickable, so they live here
  // rather than being fixed by whichever cell was clicked.
  const [slotDay, setSlotDay] = useState<TimetableEntry["day"]>(DAYS[0]);
  const [slotStart, setSlotStart] = useState(DEFAULT_TIMES.start);
  const [slotEnd, setSlotEnd] = useState(DEFAULT_TIMES.end);
  const [slotSubjectId, setSlotSubjectId] = useState("");
  const [slotTeacherId, setSlotTeacherId] = useState("");
  const [slotMode, setSlotMode] = useState<"Offline" | "Online">("Offline");
  const [saving, setSaving] = useState(false);

  // Board is compared case-insensitively: older class records were not
  // always saved in the canonical upper-case spelling. A Class 1–5 batch is
  // saved as "All Boards" and belongs under every board.
  const sameBoard = (c: any, board: string) => {
    const cb = String(c.board ?? "").toUpperCase();
    return cb === board.toUpperCase() || cb === ALL_BOARDS.toUpperCase();
  };
  const sameMode = (c: any, mode: string) =>
    String(c.mode ?? "").toLowerCase() === mode.toLowerCase();

  // Only boards that have at least one class, so every choice leads somewhere.
  const boardOptions = useMemo(
    () => BOARDS.filter((b) => allClasses.some((c: any) => sameBoard(c, b))),
    [allClasses]
  );

  // Keep a valid board selected: the first one on load.
  useEffect(() => {
    if (!boardOptions.includes(selectedBoard)) setSelectedBoard(boardOptions[0] ?? "");
  }, [boardOptions, selectedBoard]);

  // The class list is always Class 1–12. On load, start on the first class
  // that has a batch for the board so the grid opens on a real timetable.
  useEffect(() => {
    if (selectedClassNo || !selectedBoard) return;
    const first = CLASSES.find((n) =>
      allClasses.some((c: any) => batchClassNumber(c) === n && sameBoard(c, selectedBoard))
    );
    setSelectedClassNo(first ?? CLASSES[0]);
  }, [allClasses, selectedBoard, selectedClassNo]);

  // Batches for the chosen class and board, one per mode (Offline, Online,
  // One to One).
  const classBatches = useMemo(
    () => allClasses.filter((c: any) =>
      !!selectedClassNo && batchClassNumber(c) === selectedClassNo && sameBoard(c, selectedBoard)
    ),
    [allClasses, selectedClassNo, selectedBoard]
  );

  // Every mode is always listed; a mode with no batch for this class and
  // board shows a "not set up" message instead of the grid.
  const modeOptions = MODE_FILTER_OPTIONS;

  /**
   * Batches whose slots the grid shows. With "All Modes" they are shown
   * together; each slot keeps its own mode badge.
   */
  // Batch numbers of the chosen class + board (records on Classes & Subjects; Class 10 always 1–3).
  const { subjectsFor: batchSubjectsFor } = useBatchSubjects(currentBranch);
  const stdBatches = useMemo(() => batchNumbersFor(allClasses, selectedClassNo, selectedBoard), [allClasses, selectedClassNo, selectedBoard]);
  // Batch numbers that have their own class record (weekly grid).
  const recordBatches = useMemo(() => [...new Set(classBatches.map((c: any) => String(c.batchNo ?? "")).filter(Boolean))]
    .sort((a, b) => Number(a) - Number(b)), [classBatches]);
  useEffect(() => { setBatchFilter("All"); setStdTab("common"); }, [selectedClassNo, selectedBoard]);
  const selectedBatches = useMemo(
    () => classBatches
      .filter((c: any) => modeFilter === "All" || sameMode(c, modeFilter))
      .filter((c: any) => batchFilter === "All" || String(c.batchNo ?? "") === batchFilter),
    [classBatches, modeFilter, batchFilter]
  );
  const selectedBatchIds = useMemo(
    () => new Set<string>(selectedBatches.map((c: any) => c.id)),
    [selectedBatches]
  );

  // The timetable repeats weekly, so a date picks the Monday-start week it
  // falls in: each day column shows its date and the chosen day is marked.
  const weekDates = useMemo(() => {
    const monday = startOfWeek(selectedDate, { weekStartsOn: 1 });
    return Object.fromEntries(DAYS.map((d, i) => [d, addDays(monday, i)])) as Record<TimetableEntry["day"], Date>;
  }, [selectedDate]);
  const selectedDay = dayKey(format(selectedDate, "EEE"));

  const timetableData = useMemo(
    () => allEntries.filter((t) => selectedBatchIds.has(t.classId)),
    [allEntries, selectedBatchIds]
  );

  /**
   * Subjects offered for the selected class, picked up from Subject Management
   * as they are saved. A subject that was never linked to a class would
   * otherwise be unreachable, so when this class has no linked subjects the
   * whole branch list is offered rather than an empty dropdown.
   */
  const subjectOptions = useMemo(() => {
    const byName = (a: any, b: any) => String(a.name ?? "").localeCompare(String(b.name ?? ""));
    // Every batch of this class + board (any mode), so the Mode filter never shrinks the list.
    const classIds = new Set<string>(classBatches.map((c: any) => c.id));
    const linked = allSubjects.filter((s: any) =>
      Array.isArray(s.classIds) && s.classIds.some((id: string) => classIds.has(id))
    );
    return (linked.length > 0 ? linked : allSubjects).slice().sort(byName);
  }, [allSubjects, classBatches]);

  const handleAddSlot = (day: TimetableEntry["day"], slot: string) => {
    const times = parseSlot(slot) ?? DEFAULT_TIMES;
    setEditingEntryId(null);
    setSlotDay(day);
    setSlotStart(times.start);
    setSlotEnd(times.end);
    setSlotSubjectId("");
    setSlotTeacherId("");
    setSlotMode("Offline");
    setIsAddModalOpen(true);
  };

  const handleEditSlot = (entry: TimetableEntry) => {
    const times = parseSlot(entry.timeSlot) ?? DEFAULT_TIMES;
    setEditingEntryId(entry.id ?? null);
    setSlotDay(entry.day);
    setSlotStart(times.start);
    setSlotEnd(times.end);
    setSlotSubjectId(entry.subjectId ?? "");
    setSlotTeacherId(entry.teacherId ?? "");
    setSlotMode(entry.mode === "Online" ? "Online" : "Offline");
    setIsAddModalOpen(true);
  };

  const handleSaveSlot = async () => {
    if (recordBatches.length > 0 && batchFilter === "All") {
      toast({ title: "Choose a batch", description: "This class is split into batches — pick the batch (Select Batch) to add the period to.", variant: "destructive" });
      return;
    }
    if (selectedBatches.length === 0) {
      toast({ variant: "destructive", title: "Required", description: "Choose a class and board first." });
      return;
    }
    if (!slotSubjectId || !slotTeacherId) {
      toast({ variant: "destructive", title: "Required", description: "Please select subject and faculty." });
      return;
    }
    const timeSlot = formatSlot(slotStart, slotEnd);
    if (!timeSlot) {
      toast({ variant: "destructive", title: "Check the time", description: "The end time must be later than the start time." });
      return;
    }
    const taken = timetableData.find((e) => e.id !== editingEntryId && e.day === slotDay && e.timeSlot === timeSlot);
    if (taken) {
      toast({
        variant: "destructive",
        title: "Slot already booked",
        description: `${DAY_LABELS[slotDay]} ${timeSlot} is taken by ${taken.subjectName}. Remove it first.`,
      });
      return;
    }
    setSaving(true);
    try {
      const subject = allSubjects.find((s: any) => s.id === slotSubjectId);
      const teacher = allStaff.find((s: any) => s.id === slotTeacherId);
      const existing = editingEntryId ? timetableData.find((e) => e.id === editingEntryId) : null;
      // A filtered mode names the batch. Otherwise save against the batch
      // taught in the chosen delivery mode, when there is one.
      const batch = existing ? selectedBatches.find((c: any) => c.id === existing.classId) :
        selectedBatches.find((c: any) => sameMode(c, slotMode)) ?? selectedBatches[0];
      const data = {
        classId: batch.id,
        day: slotDay,
        timeSlot,
        subjectId: slotSubjectId,
        subjectName: subject?.name ?? slotSubjectId,
        teacherId: slotTeacherId,
        teacherName: teacher?.name ?? slotTeacherId,
        mode: slotMode,
      };
      if (editingEntryId) {
        await updateDocument("timetable", editingEntryId, data);
        toast({ title: "Slot Updated", description: "Timetable updated successfully." });
      } else {
        await addDocument("timetable", { ...data, branchId: currentBranch });
        toast({ title: "Slot Added", description: "Timetable updated successfully." });
      }
      setIsAddModalOpen(false);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not save slot." });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSlot = async () => {
    if (!deleteEntryId) return;
    try {
      await deleteDocument("timetable", deleteEntryId);
      toast({ title: "Slot Removed" });
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not remove slot." });
    } finally {
      setDeleteEntryId(null);
    }
  };

  // Rows are the seeded slots plus any this class actually uses, in clock
  // order. Without this a slot picked outside the presets would be saved and
  // then have no row to appear in.
  // The time rows are the same saved list as the Teacher Timetable (edited there).
  const { rows: timeRows, replaceRow, addRow, removeRow } = useTimeSlotRows(currentBranch);
  const visibleSlots = useMemo(() => {
    const slots = new Set<string>(timeRows);
    timetableData.forEach((e) => { if (e.timeSlot) slots.add(e.timeSlot); });
    return [...slots].sort((a, b) => slotStartMinutes(a) - slotStartMinutes(b) || a.localeCompare(b));
  }, [timetableData, timeRows]);

  const [rowEdit, setRowEdit] = useState<{ slot: string; start: string; end: string } | null>(null);
  const [rowSaving, setRowSaving] = useState(false);
  const openRowAdd = () => setRowEdit({ slot: "", start: "17:00", end: "18:00" });
  const openRowEdit = (slot: string) => {
    const times = parseSlot(slot) ?? DEFAULT_TIMES;
    setRowEdit({ slot, start: times.start, end: times.end });
  };
  const rowClasses = rowEdit?.slot ? timetableData.filter((e) => e.timeSlot === rowEdit.slot) : [];

  const saveRowEdit = async () => {
    if (!rowEdit) return;
    const next = formatSlot(rowEdit.start, rowEdit.end);
    if (!next || rowEdit.end <= rowEdit.start) {
      toast({ title: "Check the time", description: "End time must be after the start time.", variant: "destructive" });
      return;
    }
    if (next === rowEdit.slot) {
      setRowEdit(null);
      return;
    }
    if (!rowEdit.slot) {
      if (visibleSlots.includes(next)) {
        toast({ title: "Already there", description: `${next} is already a row.` });
        return;
      }
      setRowSaving(true);
      try {
        await addRow(next);
        toast({ title: "Time row added", description: next });
        setRowEdit(null);
      } catch (err: any) {
        toast({ title: "Could not add the row", description: err?.message, variant: "destructive" });
      } finally {
        setRowSaving(false);
      }
      return;
    }
    setRowSaving(true);
    try {
      await Promise.all(rowClasses.map((e) => updateDocument("timetable", e.id, { timeSlot: next })));
      await replaceRow(rowEdit.slot, next);
      toast({
        title: "Time updated",
        description: rowClasses.length ? `${rowClasses.length} slot${rowClasses.length > 1 ? "s" : ""} moved to ${next}.` : `Row set to ${next}.`,
      });
      setRowEdit(null);
    } catch (err: any) {
      toast({ title: "Could not update the time", description: err?.message, variant: "destructive" });
    } finally {
      setRowSaving(false);
    }
  };

  const deleteRow = async () => {
    if (!rowEdit?.slot || rowClasses.length) return;
    setRowSaving(true);
    try {
      await removeRow(rowEdit.slot);
      toast({ title: "Time row removed", description: rowEdit.slot });
      setRowEdit(null);
    } catch (err: any) {
      toast({ title: "Could not remove the row", description: err?.message, variant: "destructive" });
    } finally {
      setRowSaving(false);
    }
  };

  const loading = classesLoading || ttLoading;

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Class Timetable" />

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden print:p-0 print:bg-white">
        {/* Breadcrumbs & Header */}
        <div className="flex flex-col gap-1 mb-2 print:hidden">
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/admin/academics/classes" className="hover:text-[#0D7C8F]">Academics</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">Class Timetable</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex rounded-lg border bg-white p-1">
              {([["standard", "Standard Timetable"], ["detailed", "Detailed Timetable"]] as const).map(([v, label]) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={cn(
                    "px-4 py-1.5 text-sm rounded-md transition-colors",
                    view === v ? "bg-[#0D7C8F] text-white font-semibold" : "text-[#1E2A4A] hover:bg-slate-50"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {view === "detailed" && (
              <Button
                className="gap-2 bg-[#0D7C8F] hover:bg-[#0D7C8F]/90"
                disabled={selectedBatches.length === 0}
                onClick={() => handleAddSlot(DAYS[0], timeRows[0] ?? TIME_SLOTS[0])}
              >
                <Plus className="h-4 w-4" /> Add Slot
              </Button>
              )}
              <Button variant="outline" className="gap-2" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Timetable
              </Button>
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <Card className="border-none shadow-sm print:hidden">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
              <div className="grid gap-2">
                <Label htmlFor="tt-class" className="text-xs font-bold uppercase text-muted-foreground">Select Class</Label>
                {classesLoading ? (
                  <Skeleton className="h-10 w-full" />
                ) : (
                  <Select value={selectedClassNo} onValueChange={setSelectedClassNo}>
                    <SelectTrigger id="tt-class" className="h-10">
                      <SelectValue placeholder="Choose Class" />
                    </SelectTrigger>
                    <SelectContent>
                      {CLASSES.map((n) => (
                        <SelectItem key={n} value={n}>{classLabel(n)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="tt-board" className="text-xs font-bold uppercase text-muted-foreground">Select Board</Label>
                {classesLoading ? (
                  <Skeleton className="h-10 w-full" />
                ) : (
                  <Select
                    value={selectedBoard}
                    onValueChange={setSelectedBoard}
                    disabled={boardOptions.length === 0}
                  >
                    <SelectTrigger id="tt-board" className="h-10">
                      <SelectValue placeholder="Choose Board" />
                    </SelectTrigger>
                    <SelectContent>
                      {boardOptions.map((b) => (
                        <SelectItem key={b} value={b}>{b}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              {view === "detailed" && (<>
              <div className="grid gap-2">
                <Label htmlFor="tt-mode" className="text-xs font-bold uppercase text-muted-foreground">Select Mode</Label>
                <Select value={modeFilter} onValueChange={setModeFilter} disabled={classBatches.length === 0}>
                  <SelectTrigger id="tt-mode" className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {modeOptions.map((m) => (
                      <SelectItem key={m} value={m}>{m === "All" ? "All Modes" : m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {recordBatches.length > 0 && (
                <div className="grid gap-2">
                  <Label htmlFor="tt-batch" className="text-xs font-bold uppercase text-muted-foreground">Select Batch</Label>
                  <Select value={batchFilter} onValueChange={setBatchFilter}>
                    <SelectTrigger id="tt-batch" className="h-10"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="All">All Batches</SelectItem>
                      {recordBatches.map(b => <SelectItem key={b} value={b}>{classBatchLabel(b)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="tt-date" className="text-xs font-bold uppercase text-muted-foreground">Select Date</Label>
                <DateField id="tt-date" value={selectedDate} onChange={setSelectedDate} />
              </div>
              </>)}
            </div>
          </CardContent>
        </Card>

        {/* Standard timetable (Day | Time | Subject) */}
        {view === "standard" ? (
          classesLoading ? (
            <Skeleton className="h-96 w-full" />
          ) : selectedClassNo && selectedBoard ? (
            <div className="space-y-3">
              {/* Class 10: the common timetable, plus each batch's own Science / Maths timetable */}
              {stdBatches.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <div className="flex rounded-md border bg-white p-0.5">
                    {["common", ...stdBatches].map(t => (
                      <button key={t} type="button" onClick={() => setStdTab(t)}
                        className={`rounded px-3 py-1.5 text-sm ${stdTab === t ? "bg-[#0D7C8F] text-white font-semibold" : "text-[#1E2A4A] hover:bg-slate-50"}`}>
                        {t === "common" ? "Common" : classBatchLabel(t)}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {stdTab === "common"
                      ? "Timetable for every Class 10 student."
                      : batchSubjectsFor(selectedClassNo, selectedBoard).subjects
                        ? `${batchSubjectsFor(selectedClassNo, selectedBoard).subjects!.join(" & ")} classes and tests for ${classBatchLabel(stdTab)} students only.`
                        : `Timetable for ${classBatchLabel(stdTab)} students only (every subject).`}
                  </p>
                </div>
              )}
              <StandardTimetable classNumber={selectedClassNo} board={selectedBoard} branchId={currentBranch} editable
                batch={stdBatches.length > 0 && stdTab !== "common" && stdBatches.includes(stdTab) ? stdTab : undefined} />
            </div>
          ) : (
            <Card className="border-none shadow-sm">
              <CardContent className="py-16 text-center text-muted-foreground">Choose a class and board.</CardContent>
            </Card>
          )
        ) : /* Timetable Grid */ loading ? (
          <Skeleton className="h-96 w-full" />
        ) : allClasses.length === 0 ? (
          <Card className="border-none shadow-sm">
            <CardContent className="py-16 text-center text-muted-foreground">
              No classes found. Add classes in <Link href="/admin/academics/classes" className="text-[#0D7C8F] underline">Academics → Classes</Link> first.
            </CardContent>
          </Card>
        ) : classBatches.length === 0 ? (
          <Card className="border-none shadow-sm">
            <CardContent className="py-16 text-center text-muted-foreground">
              {classLabel(selectedClassNo)} has not been set up{selectedBoard ? ` for ${selectedBoard}` : ""} yet.
              Choose another class or board, or add it in{" "}
              <Link href="/admin/academics/classes" className="text-[#0D7C8F] underline">Academics → Classes</Link>.
            </CardContent>
          </Card>
        ) : selectedBatches.length === 0 ? (
          <Card className="border-none shadow-sm">
            <CardContent className="py-16 text-center text-muted-foreground">
              {classLabel(selectedClassNo)}{selectedBoard ? ` (${selectedBoard})` : ""} has no {modeFilter} batch yet.
              Choose another mode, or add one in{" "}
              <Link href="/admin/academics/classes" className="text-[#0D7C8F] underline">Academics → Classes</Link>.
            </CardContent>
          </Card>
        ) : (
          <Card className="border-none shadow-sm overflow-hidden print:shadow-none print:border">
            <div className="bg-[#1E2A4A] text-white p-4 flex justify-between items-center gap-3">
              <div className="flex items-center gap-3">
                <Calendar className="h-5 w-5 text-[#0D7C8F]" />
                <div>
                  <h3 className="font-bold">{classLabel(selectedClassNo)}</h3>
                  <p className="text-xs text-white/70">
                    Week of {format(weekDates[DAYS[0]], "d MMM")} – {format(weekDates[DAYS[DAYS.length - 1]], "d MMM yyyy")}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {selectedBoard && (
                  <Badge className="bg-white/20 text-white border-white/30">{selectedBoard}</Badge>
                )}
                {modeFilter !== "All" && (
                  <Badge className="bg-white/20 text-white border-white/30">{modeFilter}</Badge>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border p-3 text-xs font-bold text-muted-foreground uppercase w-32">Time Slot</th>
                    {DAYS.map((day) => (
                      <th
                        key={day}
                        className={cn(
                          "border p-3 text-xs font-bold text-[#1E2A4A] uppercase w-40",
                          day === selectedDay && "bg-[#0D7C8F]/10 text-[#0D7C8F]"
                        )}
                      >
                        {day}
                        <span className="block text-[10px] font-medium normal-case text-muted-foreground">
                          {format(weekDates[day], "dd MMM")}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleSlots.map((slot) => (
                    <tr key={slot} className="group">
                      <td className="border p-3 text-center bg-slate-50/50">
                        <button type="button" title="Edit this time row" onClick={() => openRowEdit(slot)}
                          className="group w-full rounded-md p-1 flex flex-col items-center gap-1 hover:bg-white hover:ring-1 hover:ring-[#0D7C8F]/30 transition-colors print:pointer-events-none">
                          <Clock className="h-3 w-3 text-muted-foreground" />
                          <span className="text-[10px] font-bold text-slate-600">{slot}</span>
                          <span className="flex items-center gap-0.5 text-[9px] font-semibold text-[#0D7C8F] opacity-60 group-hover:opacity-100 print:hidden">
                            <Pencil className="h-2.5 w-2.5" /> Edit
                          </span>
                        </button>
                      </td>
                      {DAYS.map((day) => {
                        const entry = timetableData.find((e) => e.day === day && e.timeSlot === slot);
                        return (
                          <td
                            key={`${day}-${slot}`}
                            className={cn("border p-2 group/cell h-24", day === selectedDay && "bg-[#0D7C8F]/5")}
                          >
                            {entry ? (
                              <div className="relative h-full flex flex-col justify-between p-2 rounded-lg bg-white shadow-sm border border-slate-100 group-hover/cell:border-[#0D7C8F]/30 transition-all">
                                <div className="flex justify-between items-start">
                                  <Badge variant="secondary" className="text-[9px] font-bold bg-[#1E2A4A]/5 text-[#1E2A4A] px-1.5 py-0 border-none">
                                    {entry.subjectName}
                                  </Badge>
                                  <div className="flex items-center gap-0.5 print:hidden">
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      title="Edit slot"
                                      className="h-5 w-5 rounded-full opacity-0 group-hover/cell:opacity-100 text-[#0D7C8F]"
                                      onClick={() => handleEditSlot(entry)}
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      title="Delete slot"
                                      className="h-5 w-5 rounded-full opacity-0 group-hover/cell:opacity-100 text-red-500"
                                      onClick={() => setDeleteEntryId(entry.id!)}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                </div>
                                <div className="space-y-1">
                                  <p className="text-[10px] font-medium text-slate-500 truncate">{entry.teacherName}</p>
                                  <div className="flex items-center gap-1">
                                    {entry.mode === "Online" ? (
                                      <Badge className="bg-[#0D7C8F] text-[8px] h-3.5 px-1 flex items-center gap-0.5">
                                        <Video className="h-2 w-2" /> Online
                                      </Badge>
                                    ) : (
                                      <Badge className="bg-[#1E2A4A] text-[8px] h-3.5 px-1 flex items-center gap-0.5">
                                        <MapPin className="h-2 w-2" /> Offline
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <button
                                onClick={() => handleAddSlot(day, slot)}
                                className="w-full h-full flex items-center justify-center opacity-0 group-hover/cell:opacity-100 bg-slate-50/50 rounded-lg border-2 border-dashed border-slate-200 text-slate-400 hover:text-[#0D7C8F] hover:border-[#0D7C8F] transition-all print:hidden"
                              >
                                <Plus className="h-5 w-5" />
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-2 border-t bg-slate-50/60 px-4 py-2 print:hidden">
              <span className="text-xs text-muted-foreground">{visibleSlots.length} time row{visibleSlots.length !== 1 ? "s" : ""} · click a time to edit or remove it</span>
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={openRowAdd}>
                <Plus className="h-3.5 w-3.5" /> Add Time Row
              </Button>
            </div>
          </Card>
        )}

        {/* Confirm Delete Dialog */}
        <Dialog open={!!deleteEntryId} onOpenChange={(open) => { if (!open) setDeleteEntryId(null); }}>
          <DialogContent className="sm:max-w-[360px]">
            <DialogHeader>
              <DialogTitle>Remove Slot</DialogTitle>
              <DialogDescription>
                Are you sure you want to remove this timetable slot? This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" onClick={() => setDeleteEntryId(null)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDeleteSlot}>Remove</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Edit a time row */}
        <Dialog open={!!rowEdit} onOpenChange={(v) => { if (!v && !rowSaving) setRowEdit(null); }}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle className="text-[#1E2A4A]">{rowEdit?.slot ? "Edit Time" : "Add Time Row"}</DialogTitle>
              <DialogDescription>
                {rowEdit?.slot
                  ? <>This changes the row and moves {rowClasses.length} slot{rowClasses.length !== 1 ? "s" : ""} in it to the new time.</>
                  : <>A new time row for the detailed timetable grid.</>}
              </DialogDescription>
            </DialogHeader>
            {rowEdit && (
              <div className="flex flex-wrap gap-4 py-2">
                <TimeField id="class-row-start" label="Start" value={rowEdit.start} onChange={v => setRowEdit(r => r && { ...r, start: v })} />
                <TimeField id="class-row-end" label="End" value={rowEdit.end} onChange={v => setRowEdit(r => r && { ...r, end: v })} />
              </div>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              {rowEdit?.slot ? (
                <Button variant="ghost" className="text-red-600 hover:text-red-700 hover:bg-red-50 gap-1.5" onClick={deleteRow}
                  disabled={rowSaving || rowClasses.length > 0}
                  title={rowClasses.length ? "Move or remove the slots in this row first" : "Remove this time row"}>
                  <Trash2 className="h-4 w-4" /> Remove this row
                </Button>
              ) : <span />}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setRowEdit(null)} disabled={rowSaving}>Cancel</Button>
                <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={saveRowEdit} disabled={rowSaving}>
                  {rowSaving ? "Saving..." : rowEdit?.slot ? "Save Time" : "Add Row"}
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Add Slot Modal */}
        <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
          <DialogContent className="sm:max-w-[425px] max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingEntryId ? "Edit Schedule Slot" : "Add Schedule Slot"}</DialogTitle>
              <DialogDescription>
                {DAY_LABELS[slotDay]}, {formatSlot(slotStart, slotEnd) ?? "set a valid time"}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label>Day *</Label>
                <Select value={slotDay} onValueChange={(v) => setSlotDay(v as TimetableEntry["day"])}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DAYS.map((d) => (
                      <SelectItem key={d} value={d}>{DAY_LABELS[d]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <TimeField id="slot-from" label="From *" value={slotStart} onChange={setSlotStart} />
              <TimeField id="slot-to" label="To *" value={slotEnd} onChange={setSlotEnd} />
              <div className="grid gap-2">
                <Label>Subject *</Label>
                {subjectsLoading ? (
                  <Skeleton className="h-10 w-full" />
                ) : subjectOptions.length === 0 ? (
                  <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                    No subjects yet.{" "}
                    <Link href="/admin/academics/classes?tab=subjects" className="font-medium text-[#0D7C8F] hover:underline">
                      Add subjects
                    </Link>{" "}
                    to fill this list.
                  </p>
                ) : (
                  <Select value={slotSubjectId} onValueChange={setSlotSubjectId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select Subject" />
                    </SelectTrigger>
                    <SelectContent>
                      {subjectOptions.map((s: any) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}{s.type && s.type !== "Theory" ? ` (${s.type})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="grid gap-2">
                <Label>Faculty *</Label>
                <Select value={slotTeacherId} onValueChange={setSlotTeacherId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select Faculty" />
                  </SelectTrigger>
                  <SelectContent>
                    {(() => {
                      // Teachers who teach the chosen subject first; the rest
                      // stay pickable underneath (e.g. a substitute).
                      const teachers = allStaff.filter((s: any) => s.role === "Teacher");
                      const subjectName = allSubjects.find((s: any) => s.id === slotSubjectId)?.name;
                      const match = subjectName ? teachers.filter((t: any) => teaches(t, subjectName)) : [];
                      if (!subjectName || match.length === 0) {
                        return (
                          <>
                            {subjectName && (
                              <SelectGroup>
                                <SelectLabel className="text-xs font-normal text-amber-700">No teacher has {subjectName} in their profile</SelectLabel>
                              </SelectGroup>
                            )}
                            {teachers.map((t: any) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                          </>
                        );
                      }
                      const others = teachers.filter((t: any) => !match.includes(t));
                      return (
                        <>
                          <SelectGroup>
                            <SelectLabel className="text-xs">Teaches {subjectName}</SelectLabel>
                            {match.map((t: any) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                          </SelectGroup>
                          {others.length > 0 && (
                            <>
                              <SelectSeparator />
                              <SelectGroup>
                                <SelectLabel className="text-xs text-muted-foreground">Other teachers</SelectLabel>
                                {others.map((t: any) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                              </SelectGroup>
                            </>
                          )}
                        </>
                      );
                    })()}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Delivery Mode</Label>
                <RadioGroup
                  value={slotMode}
                  onValueChange={(v) => setSlotMode(v as "Offline" | "Online")}
                  className="flex gap-4 pt-1"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="Offline" id="m-offline" />
                    <Label htmlFor="m-offline" className="cursor-pointer">Offline</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="Online" id="m-online" />
                    <Label htmlFor="m-online" className="cursor-pointer">Online</Label>
                  </div>
                </RadioGroup>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              {editingEntryId ? (
                <Button variant="ghost" className="text-red-600 hover:text-red-700 hover:bg-red-50 gap-1.5"
                  onClick={() => { setDeleteEntryId(editingEntryId); setIsAddModalOpen(false); }}>
                  <Trash2 className="h-4 w-4" /> Remove
                </Button>
              ) : <span />}
              <Button
                type="button"
                className="bg-[#0D7C8F]"
                onClick={handleSaveSlot}
                disabled={saving}
              >
                {saving ? "Saving..." : editingEntryId ? "Save Changes" : "Update Timetable"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>

      <style jsx global>{`
        @media print {
          body { background-color: white !important; }
          aside, header, .print\\:hidden { display: none !important; }
          main { padding: 0 !important; margin: 0 !important; }
          .overflow-x-auto { overflow: visible !important; }
        }
      `}</style>
    </div>
  );
}
