
"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import {
  ChevronRight,
  Printer,
  Clock,
  User,
  BookOpen,
  MapPin,
  Video,
  Pencil,
  Plus,
  Trash2,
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
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { TimeField } from "@/components/timetable/time-field";
import { batchClassNumber, batchLabel } from "@/config/academics";
import { formatSlot, parseSlot, slotStartMinutes } from "@/lib/timeSlot";
import { DAY_LABELS, dayKey } from "@/lib/timetableDay";
import { teaches } from "@/lib/subjects";
import { addDocument, deleteDocument, updateDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { DAYS, type TimetableEntry } from "@/data/academicsData";
import { useTimeSlotRows } from "@/hooks/useTimeSlotRows";
import { PrintPortal } from "@/components/print-portal";
import { useSettings } from "@/context/SettingsContext";

type Day = TimetableEntry["day"];
const DEFAULT_TIMES = { start: "10:00", end: "11:00" };

/** The slot being edited (id set) or added (no id). */
interface SlotForm {
  id?: string;
  day: Day;
  start: string;
  end: string;
  classId: string;
  subjectId: string;
  teacherId: string;
  mode: "Offline" | "Online";
  /** Added with the cell's "+" (or editing such a class): may share the teacher's time with the class already there */
  shared?: boolean;
}
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";

export default function TeacherTimetablePage() {
  useAuth();
  const { currentBranch } = useBranch();
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>("");

  const { data: allStaff, loading: staffLoading } = useFirestoreCollection<any>("staff", currentBranch);
  const { data: allClasses } = useFirestoreCollection<any>("classes", currentBranch);
  const { data: allEntries, loading: ttLoading } = useFirestoreCollection<any>("timetable", currentBranch);
  const { data: allSubjects } = useFirestoreCollection<any>("subjects", currentBranch);

  const [form, setForm] = useState<SlotForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const teachers = useMemo(() => allStaff.filter((s: any) => s.role === "Teacher"), [allStaff]);

  // Auto-select first teacher when data loads
  useEffect(() => {
    if (!selectedTeacherId && teachers.length > 0) {
      setSelectedTeacherId(teachers[0].id);
    }
  }, [teachers, selectedTeacherId]);

  const selectedTeacher = useMemo(
    () => teachers.find((t: any) => t.id === selectedTeacherId),
    [teachers, selectedTeacherId]
  );

  const teacherSchedule = useMemo(
    () => allEntries.filter((t: any) => t.teacherId === selectedTeacherId),
    [allEntries, selectedTeacherId]
  );

  const getClassName = (classId: string) =>
    allClasses.find((c: any) => c.id === classId)?.name || classId;

  // Preset rows plus any time this teacher actually uses, in clock order, so a
  // slot saved at a custom time still has a row to show in.
  // Time rows are editable (click a time) and saved for the branch; see useTimeSlotRows.
  const { rows: timeRows, replaceRow, addRow, removeRow } = useTimeSlotRows(currentBranch);
  // Every saved class must show in the grid, so the grid always matches "Total Sessions":
  //  · a day saved as "Monday" (older entries) is read as "Mon";
  //  · a Sunday class gets a Sunday column;
  //  · two classes at the same day and time both show (marked as a clash).
  // A class with no readable day or time is listed under the grid instead.
  const gridDays = useMemo<string[]>(
    () => (teacherSchedule.some((e: any) => dayKey(e.day) === "Sun") ? [...DAYS, "Sun"] : [...DAYS]),
    [teacherSchedule]);
  const unplaced = useMemo(
    () => teacherSchedule.filter((e: any) => !dayKey(e.day) || !e.timeSlot),
    [teacherSchedule]);

  const visibleSlots = useMemo(() => {
    const slots = new Set<string>(timeRows);
    teacherSchedule.forEach((e: any) => { if (e.timeSlot) slots.add(e.timeSlot); });
    return [...slots].sort((a, b) => slotStartMinutes(a) - slotStartMinutes(b) || a.localeCompare(b));
  }, [teacherSchedule, timeRows]);

  // ── Edit a time row ────────────────────────────────────────────────────────
  // Moves this teacher's classes in that row (every day) to the new time, and
  // changes the row's time in the saved list. Other teachers' classes keep theirs.
  // slot "" = adding a new row
  const [rowEdit, setRowEdit] = useState<{ slot: string; start: string; end: string } | null>(null);
  const openRowAdd = () => setRowEdit({ slot: "", start: "17:00", end: "18:00" });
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
  const [rowSaving, setRowSaving] = useState(false);
  const openRowEdit = (slot: string) => {
    const t = parseSlot(slot) ?? DEFAULT_TIMES;
    setRowEdit({ slot, start: t.start, end: t.end });
  };
  const rowClasses = rowEdit?.slot ? teacherSchedule.filter((e: any) => e.timeSlot === rowEdit.slot) : [];
  const saveRowEdit = async () => {
    if (!rowEdit) return;
    const next = formatSlot(rowEdit.start, rowEdit.end);
    if (!next || rowEdit.end <= rowEdit.start) {
      toast({ title: "Check the time", description: "End time must be after the start time.", variant: "destructive" });
      return;
    }
    if (next === rowEdit.slot) { setRowEdit(null); return; }
    if (!rowEdit.slot) {
      // Adding a row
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
    // The teacher can't have two classes at the same time on one day.
    const clash = rowClasses.find((e: any) => teacherSchedule.some((o: any) => o.id !== e.id && dayKey(o.day) === dayKey(e.day) && o.timeSlot === next));
    if (clash) {
      toast({ title: "Time clash", description: `${selectedTeacher?.name ?? "This teacher"} already has a class at ${next} on ${DAY_LABELS[clash.day as keyof typeof DAY_LABELS] ?? clash.day}.`, variant: "destructive" });
      return;
    }
    setRowSaving(true);
    try {
      await Promise.all(rowClasses.map((e: any) => updateDocument("timetable", e.id, { timeSlot: next })));
      await replaceRow(rowEdit.slot, next);
      toast({ title: "Time updated", description: rowClasses.length
        ? `${rowClasses.length} class${rowClasses.length > 1 ? "es" : ""} moved to ${next}.`
        : `Row set to ${next}.` });
      setRowEdit(null);
    } catch (err: any) {
      toast({ title: "Could not update the time", description: err?.message, variant: "destructive" });
    } finally {
      setRowSaving(false);
    }
  };

  // ── Add / edit a slot ──────────────────────────────────────────────────────
  const batchOptions = useMemo(
    () => [...allClasses].sort((a: any, b: any) =>
      Number(batchClassNumber(a) || 99) - Number(batchClassNumber(b) || 99) || batchLabel(a).localeCompare(batchLabel(b))),
    [allClasses]
  );

  /**
   * Every subject added for the chosen class — linked to any batch of the same
   * class and board (Offline, Online, One to One), not only this one batch, so
   * the list is the same whichever batch / day is picked. Every subject when the
   * class has none linked.
   */
  const subjectOptions = useMemo(() => {
    const byName = (a: any, b: any) => String(a.name ?? "").localeCompare(String(b.name ?? ""));
    const batch = form?.classId ? allClasses.find((c: any) => c.id === form.classId) : null;
    const sameClassIds = batch
      ? new Set(allClasses
          .filter((c: any) => batchClassNumber(c) === batchClassNumber(batch) && (c.board ?? "") === (batch.board ?? ""))
          .map((c: any) => c.id))
      : new Set<string>();
    const linked = allSubjects.filter((s: any) => Array.isArray(s.classIds) && s.classIds.some((id: string) => sameClassIds.has(id)));
    return (linked.length > 0 ? linked : allSubjects).slice().sort(byName);
  }, [allSubjects, allClasses, form?.classId]);

  const update = (patch: Partial<SlotForm>) => setForm(f => f ? { ...f, ...patch } : f);

  const openEdit = (entry: any) => {
    const times = parseSlot(entry.timeSlot) ?? DEFAULT_TIMES;
    setForm({
      id: entry.id, day: (dayKey(entry.day) ?? entry.day) as Day, start: times.start, end: times.end,
      classId: entry.classId ?? "", subjectId: entry.subjectId ?? "",
      teacherId: entry.teacherId ?? selectedTeacherId,
      mode: entry.mode === "Online" ? "Online" : "Offline",
      // Already sharing its time with another of this teacher's classes → keep allowing it.
      shared: teacherSchedule.some((o: any) => o.id !== entry.id && dayKey(o.day) === dayKey(entry.day) && o.timeSlot === entry.timeSlot),
    });
  };

  const openAdd = (day: Day, slot: string, shared = false) => {
    const times = parseSlot(slot) ?? DEFAULT_TIMES;
    setForm({ day, start: times.start, end: times.end, classId: "", subjectId: "", teacherId: selectedTeacherId, mode: "Offline", shared });
  };

  const handleClassChange = (classId: string) => {
    const batch = allClasses.find((c: any) => c.id === classId);
    const keepSubject = allSubjects.some((s: any) => s.id === form?.subjectId &&
      (!Array.isArray(s.classIds) || s.classIds.length === 0 || s.classIds.includes(classId)));
    update({
      classId,
      subjectId: keepSubject ? form!.subjectId : "",
      mode: String(batch?.mode ?? "").toLowerCase() === "online" ? "Online" : "Offline",
    });
  };

  const handleSave = async () => {
    if (!form) return;
    if (!form.classId || !form.subjectId || !form.teacherId) {
      toast({ variant: "destructive", title: "Required", description: "Choose the class, subject and teacher." });
      return;
    }
    const timeSlot = formatSlot(form.start, form.end);
    if (!timeSlot) {
      toast({ variant: "destructive", title: "Check the time", description: "The end time must be later than the start time." });
      return;
    }
    const others = allEntries.filter((e: any) => e.id !== form.id && dayKey(e.day) === dayKey(form.day) && e.timeSlot === timeSlot);
    const teacherClash = others.find((e: any) => e.teacherId === form.teacherId);
    if (teacherClash && !form.shared) {
      toast({
        variant: "destructive", title: "Teacher already booked",
        description: `${DAY_LABELS[form.day]} ${timeSlot}: already teaching ${teacherClash.subjectName} in ${getClassName(teacherClash.classId)}.`,
      });
      return;
    }
    const classClash = others.find((e: any) => e.classId === form.classId);
    if (classClash) {
      toast({
        variant: "destructive", title: "Class already has a slot",
        description: `${getClassName(form.classId)} has ${classClash.subjectName} (${classClash.teacherName}) on ${DAY_LABELS[form.day]} ${timeSlot}.`,
      });
      return;
    }

    const subject = allSubjects.find((s: any) => s.id === form.subjectId);
    const teacher = allStaff.find((s: any) => s.id === form.teacherId);
    const data = {
      classId: form.classId,
      day: form.day,
      timeSlot,
      subjectId: form.subjectId,
      subjectName: subject?.name ?? form.subjectId,
      teacherId: form.teacherId,
      teacherName: teacher?.name ?? form.teacherId,
      mode: form.mode,
    };
    setSaving(true);
    try {
      if (form.id) {
        await updateDocument("timetable", form.id, data);
        toast({ title: "Slot Updated", description: `${data.subjectName} · ${DAY_LABELS[form.day]} ${timeSlot}` });
      } else {
        await addDocument("timetable", { ...data, branchId: currentBranch });
        toast({ title: "Slot Added", description: `${data.subjectName} · ${DAY_LABELS[form.day]} ${timeSlot}` });
      }
      setForm(null);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not save the slot." });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form?.id) return;
    setSaving(true);
    try {
      await deleteDocument("timetable", form.id);
      toast({ title: "Slot Removed" });
      setForm(null);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not remove the slot." });
    } finally {
      setSaving(false);
      setConfirmDelete(false);
    }
  };

  const loading = staffLoading || ttLoading;

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Teacher Timetable" />
      
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden print:p-0 print:bg-white">
        {/* Breadcrumbs & Header */}
        <div className="flex flex-col gap-1 mb-2 print:hidden">
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/admin/academics/classes" className="hover:text-[#0D7C8F]">Academics</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">Teacher Timetable</span>
          </div>
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold text-[#1E2A4A]">Faculty Schedule</h2>
            <div className="flex flex-wrap gap-2">
              {/* Add a class at any day / time (the form lets you pick both) */}
              <Button className="gap-2 bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 print:hidden"
                onClick={() => openAdd(DAYS[0], visibleSlots[0] ?? "")} disabled={!selectedTeacherId}>
                <Plus className="h-4 w-4" /> Add Class
              </Button>
              <Button variant="outline" className="gap-2" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Schedule
              </Button>
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <Card className="border-none shadow-sm print:hidden">
          <CardContent className="p-4">
            <div className="flex flex-col md:flex-row gap-4 items-end">
              <div className="grid gap-2 flex-1">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Select Teacher</Label>
                {staffLoading ? (
                  <Skeleton className="h-10 w-full" />
                ) : (
                  <Select value={selectedTeacherId} onValueChange={setSelectedTeacherId}>
                    <SelectTrigger className="h-10">
                      <SelectValue placeholder="Choose Faculty" />
                    </SelectTrigger>
                    <SelectContent>
                      {teachers.map((t: any) => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="bg-slate-50 px-4 py-2 rounded-lg border flex items-center gap-3">
                <div className="flex flex-col">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold">Total Sessions</span>
                  <span className="text-sm font-bold text-[#0D7C8F]">{teacherSchedule.length} per week</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Timetable Grid */}
        {loading && <Skeleton className="h-96 w-full" />}
        {!loading && teachers.length === 0 && (
          <Card className="border-none shadow-sm">
            <CardContent className="py-16 text-center text-muted-foreground">
              No teachers found. Add staff with role "Teacher" in{" "}
              <Link href="/admin/hr" className="text-[#0D7C8F] underline">HR → Staff</Link>.
            </CardContent>
          </Card>
        )}
        {!loading && teachers.length > 0 && (
        <Card className="border-none shadow-sm overflow-hidden print:shadow-none print:border">
          <div className="bg-[#1E2A4A] text-white p-4 flex justify-between items-center">
            <div className="flex items-center gap-3">
              <User className="h-5 w-5 text-[#0D7C8F]" />
              <h3 className="font-bold">{selectedTeacher?.name}</h3>
            </div>
            <Badge className="bg-white/20 text-white border-white/30">{selectedTeacher?.role ?? "Teacher"}</Badge>
          </div>
          
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-slate-50">
                  <th className="border p-3 text-xs font-bold text-muted-foreground uppercase w-32">Time Slot</th>
                  {gridDays.map(day => (
                    <th key={day} className="border p-3 text-xs font-bold text-[#1E2A4A] uppercase w-40">
                      {day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleSlots.map(slot => (
                  <tr key={slot}>
                    <td className="border p-1 text-center bg-slate-50/50">
                      {/* Click to change this row's time */}
                      <button type="button" title="Edit this time" onClick={() => openRowEdit(slot)}
                        className="group w-full rounded-md p-2 flex flex-col items-center gap-1 hover:bg-white hover:ring-1 hover:ring-[#0D7C8F]/30 transition-colors print:pointer-events-none">
                        <Clock className="h-3 w-3 text-muted-foreground" />
                        <span className="text-[10px] font-bold text-slate-600">{slot}</span>
                        <span className="flex items-center gap-0.5 text-[9px] font-semibold text-[#0D7C8F] opacity-60 group-hover:opacity-100 print:hidden">
                          <Pencil className="h-2.5 w-2.5" /> Edit
                        </span>
                      </button>
                    </td>
                    {gridDays.map(day => {
                      const cellEntries = teacherSchedule.filter((e: any) => dayKey(e.day) === day && e.timeSlot === slot);
                      const clash = cellEntries.length > 1;
                      return (
                        <td key={`${day}-${slot}`} className="border p-2 h-24 align-top">
                          {clash && (
                            <p className="mb-1 text-[9px] font-bold text-[#0D7C8F]">
                              {cellEntries.length} classes at this time
                            </p>
                          )}
                          {cellEntries.length ? cellEntries.map((entry: any) => (
                            <button
                              key={entry.id}
                              type="button"
                              title="Edit this slot"
                              onClick={() => openEdit(entry)}
                              className={`group w-full text-left flex flex-col justify-between p-2 rounded-lg border transition-colors hover:border-[#0D7C8F] hover:bg-teal-50 ${clash ? "mb-1 bg-teal-50/30 border-teal-100" : "bg-teal-50/30 border-teal-100"}`}
                            >
                              <div className="flex justify-between items-start gap-1">
                                <Badge className="text-[9px] font-bold bg-[#0D7C8F] text-white px-1.5 py-0 border-none">
                                  {entry.subjectName}
                                </Badge>
                                <span className="flex items-center gap-0.5 rounded px-1 text-[9px] font-semibold text-[#0D7C8F] opacity-70 group-hover:opacity-100 group-hover:bg-white transition-opacity print:hidden">
                                  <Pencil className="h-3 w-3" /> Edit
                                </span>
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center gap-1 text-[#1E2A4A]">
                                  <BookOpen className="h-3 w-3 opacity-70" />
                                  <span className="text-[10px] font-bold">{getClassName(entry.classId)}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  {entry.mode === 'Online' ? (
                                    <span className="text-[8px] flex items-center gap-0.5 text-[#0D7C8F] font-bold">
                                      <Video className="h-2 w-2" /> ONLINE
                                    </span>
                                  ) : (
                                    <span className="text-[8px] flex items-center gap-0.5 text-slate-500 font-bold">
                                      <MapPin className="h-2 w-2" /> OFFLINE
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          )) : (
                            <button
                              type="button"
                              title="Add a class here"
                              onClick={() => openAdd(day as Day, slot)}
                              className="group w-full h-full flex items-center justify-center rounded-lg hover:bg-slate-50 transition-colors"
                            >
                              <span className="flex flex-col items-center gap-0.5">
                                <span className="text-[10px] text-slate-300 italic">No Class</span>
                                <span className="flex items-center gap-1 text-[10px] font-semibold text-[#0D7C8F] opacity-50 group-hover:opacity-100 transition-opacity print:hidden">
                                  <Plus className="h-3 w-3" /> Add
                                </span>
                              </span>
                            </button>
                          )}
                          {/* "+" under the class(es) already here: add another class at this same time */}
                          {cellEntries.length > 0 && (
                            <button
                              type="button"
                              title="Add another class at this time"
                              onClick={() => openAdd(day as Day, slot, true)}
                              className="mt-1 w-full flex items-center justify-center gap-1 rounded-md border border-dashed border-[#0D7C8F]/30 py-0.5 text-[10px] font-semibold text-[#0D7C8F] opacity-60 hover:opacity-100 hover:bg-teal-50 transition-opacity print:hidden"
                            >
                              <Plus className="h-3 w-3" /> Add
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
          {/* Classes the grid can't place (no readable day or time) — so none goes missing */}
          {unplaced.length > 0 && (
            <div className="border-t bg-amber-50 px-4 py-3 space-y-2 print:hidden">
              <p className="text-xs font-semibold text-amber-900">
                {unplaced.length} class{unplaced.length !== 1 ? "es have" : " has"} no day or time set — click to fix:
              </p>
              <div className="flex flex-wrap gap-2">
                {unplaced.map((e: any) => (
                  <Button key={e.id} variant="outline" size="sm" className="h-7 text-xs gap-1 border-amber-300 bg-white" onClick={() => openEdit(e)}>
                    <Pencil className="h-3 w-3" /> {e.subjectName || "Class"} · {getClassName(e.classId)}{e.day ? ` · ${e.day}` : ""}{e.timeSlot ? ` · ${e.timeSlot}` : ""}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {/* More or fewer time rows: add one here; remove one from its Edit Time window */}
          <div className="flex items-center justify-between gap-2 border-t bg-slate-50/60 px-4 py-2 print:hidden">
            <span className="text-xs text-muted-foreground">{visibleSlots.length} time row{visibleSlots.length !== 1 ? "s" : ""} · click a time to edit or remove it</span>
            <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={openRowAdd}>
              <Plus className="h-3.5 w-3.5" /> Add Time Row
            </Button>
          </div>
        </Card>
        )}

        {/* Edit a time row */}
        <Dialog open={!!rowEdit} onOpenChange={(v) => { if (!v && !rowSaving) setRowEdit(null); }}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle className="text-[#1E2A4A]">{rowEdit?.slot ? "Edit Time" : "Add Time Row"}</DialogTitle>
              <DialogDescription>
                {rowEdit && !rowEdit.slot ? <>A new time row for the timetable grid — then add classes in it.</> : rowEdit && (rowClasses.length
                  ? <>{selectedTeacher?.name}&apos;s {rowClasses.length} class{rowClasses.length > 1 ? "es" : ""} at {rowEdit.slot} move to the new time (every day).</>
                  : <>No classes for {selectedTeacher?.name ?? "this teacher"} at {rowEdit.slot} — this changes the row&apos;s time.</>)}
              </DialogDescription>
            </DialogHeader>
            {rowEdit && (
              <div className="flex flex-wrap gap-4 py-2">
                <TimeField id="row-start" label="Start" value={rowEdit.start} onChange={v => setRowEdit(r => r && { ...r, start: v })} />
                <TimeField id="row-end" label="End" value={rowEdit.end} onChange={v => setRowEdit(r => r && { ...r, end: v })} />
              </div>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              {rowEdit?.slot ? (
                <Button variant="ghost" className="text-red-600 hover:text-red-700 hover:bg-red-50 gap-1.5" onClick={deleteRow}
                  disabled={rowSaving || rowClasses.length > 0}
                  title={rowClasses.length ? "Move or remove this teacher's classes in this row first" : "Remove this time row"}>
                  <Trash2 className="h-4 w-4" /> Remove this row
                </Button>
              ) : <span />}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setRowEdit(null)} disabled={rowSaving}>Cancel</Button>
                <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={saveRowEdit} disabled={rowSaving}>
                  {rowSaving ? "Saving…" : rowEdit?.slot ? "Save Time" : "Add Row"}
                </Button>
              </div>
            </DialogFooter>
            {rowEdit?.slot && rowClasses.length > 0 && (
              <p className="text-[11px] text-muted-foreground">To remove this row, first move or remove {selectedTeacher?.name}&apos;s classes in it.</p>
            )}
          </DialogContent>
        </Dialog>

        {/* Add / Edit slot */}
        <Dialog open={!!form} onOpenChange={(v) => { if (!v) { setForm(null); setConfirmDelete(false); } }}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle className="text-[#1E2A4A]">{form?.id ? "Edit Slot" : "Add Slot"}</DialogTitle>
              <DialogDescription>
                Changes show on the Class Timetable and the student portal too.
              </DialogDescription>
            </DialogHeader>
            {form?.shared && !form.id && (
              <p className="rounded-md bg-teal-50 px-3 py-2 text-xs text-[#1E2A4A]">
                Adding another class at the same time as{" "}
                {teacherSchedule
                  .filter((e: any) => dayKey(e.day) === dayKey(form.day) && e.timeSlot === formatSlot(form.start, form.end))
                  .map((e: any) => `${e.subjectName} – ${getClassName(e.classId)}`).join(", ") || "the class already there"}.
              </p>
            )}
            {form && (
              <div className="grid grid-cols-2 gap-4 py-2">
                <div className="col-span-2 grid gap-2">
                  <Label>Teacher *</Label>
                  <Select value={form.teacherId} onValueChange={(v) => update({ teacherId: v })}>
                    <SelectTrigger><SelectValue placeholder="Choose teacher" /></SelectTrigger>
                    <SelectContent>
                      {teachers.map((t: any) => {
                        const subject = allSubjects.find((s: any) => s.id === form.subjectId);
                        return (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name}{subject && teaches(t, subject.name) ? " ✓" : ""}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 grid gap-2">
                  <Label>Class *</Label>
                  <Select value={form.classId} onValueChange={handleClassChange}>
                    <SelectTrigger><SelectValue placeholder="Choose class" /></SelectTrigger>
                    <SelectContent>
                      {batchOptions.map((c: any) => (
                        <SelectItem key={c.id} value={c.id}>{batchLabel(c)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 grid gap-2">
                  <Label>Subject *</Label>
                  <Select value={form.subjectId} onValueChange={(v) => update({ subjectId: v })}>
                    <SelectTrigger><SelectValue placeholder="Choose subject" /></SelectTrigger>
                    <SelectContent>
                      {subjectOptions.map((s: any) => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 grid gap-2">
                  <Label>Day *</Label>
                  <Select value={form.day} onValueChange={(v) => update({ day: v as Day })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[...DAYS, ...((form?.day as string) === "Sun" || gridDays.includes("Sun") ? ["Sun" as unknown as Day] : [])].map((d) => <SelectItem key={d} value={d}>{DAY_LABELS[d]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {/* The time is one of the grid's time rows — times are added / changed in the time column. */}
                <div className="col-span-2 grid gap-2">
                  <Label>Time *</Label>
                  {visibleSlots.length === 0 ? (
                    <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                      No time rows yet — use &ldquo;Add Time Row&rdquo; under the timetable first.
                    </p>
                  ) : (
                    <Select value={formatSlot(form.start, form.end) ?? undefined}
                      onValueChange={(v) => { const t = parseSlot(v); if (t) update({ start: t.start, end: t.end }); }}>
                      <SelectTrigger><SelectValue placeholder="Choose time" /></SelectTrigger>
                      <SelectContent>
                        {visibleSlots.map(sl => <SelectItem key={sl} value={sl}>{sl}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <div className="col-span-2 grid gap-2">
                  <Label>Mode</Label>
                  <RadioGroup value={form.mode} onValueChange={(v) => update({ mode: v as SlotForm["mode"] })} className="flex gap-6">
                    {(["Offline", "Online"] as const).map((m) => (
                      <div key={m} className="flex items-center gap-2">
                        <RadioGroupItem value={m} id={`tt-mode-${m}`} />
                        <Label htmlFor={`tt-mode-${m}`} className="font-normal cursor-pointer">{m}</Label>
                      </div>
                    ))}
                  </RadioGroup>
                </div>
              </div>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              {form?.id ? (
                confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-red-600">Remove this slot?</span>
                    <Button variant="destructive" size="sm" onClick={handleDelete} disabled={saving}>Yes, remove</Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>No</Button>
                  </div>
                ) : (
                  <Button variant="ghost" className="text-red-600 hover:text-red-700 hover:bg-red-50 gap-1.5" onClick={() => setConfirmDelete(true)}>
                    <Trash2 className="h-4 w-4" /> Remove
                  </Button>
                )
              ) : <span />}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setForm(null)}>Cancel</Button>
                <Button className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90" onClick={handleSave} disabled={saving}>
                  {saving ? "Saving…" : form?.id ? "Save Changes" : "Add Slot"}
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>

      {/* What "Print Schedule" prints: a clean copy of the grid on one A4 landscape sheet. */}
      {!loading && selectedTeacher && (
        // margin 0: no room for the browser's own header/footer (URL, date, page numbers)
        <PrintPortal landscape margin="0">
          <TeacherTimetablePrint
            teacherName={selectedTeacher.name}
            days={gridDays}
            slots={visibleSlots}
            entries={teacherSchedule}
            className={getClassName}
          />
        </PrintPortal>
      )}
    </div>
  );
}

// ─── Printed timetable ──────────────────────────────────────────────────────
// Letterhead (logo, address, title), details strip, the grid and a signature
// footer, all on one A4 landscape sheet. Inline styles so the print looks the
// same whatever the screen styles are.

const NAVY = "#1E2A4A";
const TEAL = "#0D7C8F";
const GOLD = "#E8A020";
const LINE = "#CBD5E1";

/**
 * The font shrinks as the number of rows (and classes stacked in one cell)
 * grows, so the grid always fits under the letterhead on one sheet. Every
 * class placed in the grid is printed — nothing is cut to fit.
 */
function TeacherTimetablePrint({ teacherName, days, slots, entries, className }: {
  teacherName: string;
  days: string[];
  slots: string[];
  entries: any[];
  className: (classId: string) => string;
}) {
  const { settings } = useSettings();
  const cell = (day: string, slot: string) =>
    entries.filter((e: any) => dayKey(e.day) === day && e.timeSlot === slot);

  const placed = entries.filter((e: any) => dayKey(e.day) && e.timeSlot);
  const subjects = [...new Set(placed.map((e: any) => e.subjectName).filter(Boolean))].sort();
  const classCount = new Set(placed.map((e: any) => e.classId)).size;
  const onlineCount = placed.filter((e: any) => e.mode === "Online").length;
  const contacts = [settings.contactPhone, settings.contactEmail].filter(Boolean).join("  ·  ");
  const printedOn = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

  // Height left for the grid on A4 landscape (210mm − 2×8mm padding − letterhead,
  // details and footer ≈ 60mm) ≈ 500px at 96dpi. A class takes ~2 lines; a row
  // is as tall as its fullest cell.
  const units = slots.reduce((sum, slot) => sum + Math.max(1, ...days.map(d => cell(d, slot).length)), 0);
  const font = Math.max(7, Math.min(12, Math.floor(((500 - 28 - slots.length * 10) / Math.max(1, units) - 4) / 2.6)));
  const cellPad = font >= 10 ? "6px 7px" : "3px 5px";

  const details = [
    { label: "Teacher", value: teacherName },
    { label: "Subjects", value: subjects.join(", ") || "—" },
    { label: "Classes", value: String(classCount) },
    { label: "Sessions / Week", value: `${placed.length}${onlineCount ? ` (${onlineCount} online)` : ""}` },
    { label: "Printed On", value: printedOn },
  ];

  return (
    <div style={{ padding: "8mm", fontFamily: "Arial, Helvetica, sans-serif", color: NAVY, breakInside: "avoid" }}>
      {/* Brand band */}
      <div style={{ height: 5, borderRadius: "3px 3px 0 0", background: `linear-gradient(90deg, ${NAVY} 0%, ${TEAL} 70%, ${GOLD} 100%)` }} />

      {/* Letterhead: logo + contacts on the left, title on the right */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "10px 2px 8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/Logo-bcc.webp" alt={settings.appName || "Logo"} style={{ height: 54, width: "auto", objectFit: "contain", flexShrink: 0 }} />
          <div style={{ borderLeft: "1px solid #E2E8F0", paddingLeft: 14, minWidth: 0 }}>
            {settings.address && <div style={{ fontSize: 10.5, color: "#475569", lineHeight: 1.4 }}>{settings.address}</div>}
            {contacts && <div style={{ fontSize: 10.5, color: "#64748B", lineHeight: 1.4 }}>{contacts}</div>}
          </div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.18em", textTransform: "uppercase", color: TEAL }}>Weekly Schedule</div>
          <div style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.2 }}>Teacher Timetable</div>
          <div style={{ fontSize: 12, color: "#475569", marginTop: 1 }}>{teacherName}</div>
        </div>
      </div>

      {/* Details strip */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 2.4fr 0.7fr 1fr 0.9fr", gap: 1, background: "#E2E8F0", border: "1px solid #E2E8F0", borderRadius: 5, overflow: "hidden", marginBottom: 10 }}>
        {details.map(d => (
          <div key={d.label} style={{ background: "#F8FAFC", padding: "5px 9px", minWidth: 0 }}>
            <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#64748B" }}>{d.label}</div>
            <div style={{ fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{d.value}</div>
          </div>
        ))}
      </div>

      {/* The grid */}
      <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed", fontSize: font, border: `1px solid ${LINE}`, borderRadius: 6, overflow: "hidden" }}>
        <colgroup>
          <col style={{ width: "12%" }} />
          {days.map(d => <col key={d} />)}
        </colgroup>
        <thead>
          <tr>
            <th style={{ ...th, borderLeft: "none" }}>Time</th>
            {days.map(d => <th key={d} style={th}>{DAY_LABELS[d as keyof typeof DAY_LABELS] ?? d}</th>)}
          </tr>
        </thead>
        <tbody>
          {slots.map((slot, r) => (
            <tr key={slot} style={{ breakInside: "avoid" }}>
              <td style={{ ...td, padding: cellPad, borderLeft: "none", background: "#EEF2F7", fontWeight: 700, textAlign: "center", verticalAlign: "middle", whiteSpace: "nowrap" }}>
                {slot}
              </td>
              {days.map(d => {
                const list = cell(d, slot);
                return (
                  <td key={d} style={{ ...td, padding: cellPad, background: r % 2 ? "#FAFBFC" : "#FFFFFF" }}>
                    {list.map((e: any, i: number) => (
                      <div key={e.id} style={{
                        borderLeft: `3px solid ${e.mode === "Online" ? GOLD : TEAL}`, paddingLeft: 5,
                        marginTop: i ? 4 : 0,
                      }}>
                        <div style={{ fontWeight: 700, color: TEAL, lineHeight: 1.25 }}>{e.subjectName}</div>
                        <div style={{ color: NAVY, lineHeight: 1.25 }}>
                          {className(e.classId)}
                          {e.mode === "Online" && <span style={{ color: "#B7791F", fontWeight: 700 }}> · Online</span>}
                        </div>
                      </div>
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Legend + signatures */}
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 24, marginTop: 12 }}>
        <div style={{ display: "flex", gap: 14, fontSize: 9.5, color: "#64748B" }}>
          <span><span style={{ display: "inline-block", width: 9, height: 9, background: TEAL, borderRadius: 2, verticalAlign: "middle", marginRight: 4 }} />Offline class</span>
          <span><span style={{ display: "inline-block", width: 9, height: 9, background: GOLD, borderRadius: 2, verticalAlign: "middle", marginRight: 4 }} />Online class</span>
        </div>
        <div style={{ display: "flex", gap: 36 }}>
          {["Teacher", "Principal / Director"].map(l => (
            <div key={l} style={{ textAlign: "center", width: 150 }}>
              <div style={{ height: 22, borderBottom: "1px solid #94A3B8" }} />
              <div style={{ fontSize: 9.5, color: "#64748B", marginTop: 3 }}>{l}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ marginTop: 8, paddingTop: 4, borderTop: "1px solid #E2E8F0", fontSize: 8.5, color: "#94A3B8", textAlign: "center" }}>
        {settings.appName}
      </div>
    </div>
  );
}

const th: React.CSSProperties = {
  background: NAVY, color: "#fff", padding: "6px 4px", fontWeight: 700, textAlign: "center",
  fontSize: "0.92em", letterSpacing: "0.06em", textTransform: "uppercase",
  borderLeft: "1px solid #33406A",
};
const td: React.CSSProperties = {
  borderTop: `1px solid ${LINE}`, borderLeft: `1px solid ${LINE}`,
  verticalAlign: "top", wordBreak: "break-word",
};
