
"use client";

import { BOARDS } from "@/config/boards";
import { ALL_BOARDS, CLASSES, classLabel, classNumberOf, isCommonBoardClass } from "@/config/academics";
import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronRight, Save, ArrowLeft, User, IndianRupee,
  Plus, Trash2, BookOpen,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { addDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { FEE_FOR, feeRecordYear, isCourseFee, newBillNo, nextDueDate, type CourseFeeCheck, type FeeFor } from "@/lib/studentFees";
import { academicYearOf } from "@/config/academicYear";

interface StudentDoc {
  id: string;
  name: string;
  class?: string;
  board?: string;
  subjects?: string[];
  status?: string;
  branchId: string;
}


interface InstallmentForm {
  amount: string;
  date: string;
}

const EMPTY_INSTALLMENT: InstallmentForm = { amount: "", date: "" };

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function AddFeeRecordPage() {
  const router = useRouter();
  const { currentBranch } = useBranch();
  const { data: students } = useFirestoreCollection<StudentDoc>("students", currentBranch);
  const { data: feeRecords } = useFirestoreCollection<CourseFeeCheck & { id: string; studentId?: string; totalFee?: number; balance?: number }>("fees", currentBranch);

  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [studentName, setStudentName] = useState("");
  const [studentClass, setStudentClass] = useState("");
  const [studentBoard, setStudentBoard] = useState("");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [subjectInput, setSubjectInput] = useState("");
  const [feeType, setFeeType] = useState("Standard");
  const [feeFor, setFeeFor] = useState<FeeFor | "">("");
  const [description, setDescription] = useState("");
  const [totalFee, setTotalFee] = useState("");
  const [installments, setInstallments] = useState<InstallmentForm[]>([{ ...EMPTY_INSTALLMENT }]);
  const [saving, setSaving] = useState(false);

  /**
   * The picked student's course fee for this academic year, if one exists —
   * then "Course Fee" is disabled so it can't be charged twice. A new year
   * (or a student with no course fee yet) can have one added.
   */
  const existingCourseFee = useMemo(() => {
    if (!selectedStudentId) return null;
    const st = students.find(x => x.id === selectedStudentId) as (StudentDoc & { academicYear?: string }) | undefined;
    const year = st?.academicYear || academicYearOf();
    const rec = feeRecords.find(r => r.studentId === selectedStudentId && isCourseFee(r) && feeRecordYear(r) === year);
    return rec ? { year, total: rec.totalFee ?? 0, balance: rec.balance ?? 0 } : null;
  }, [selectedStudentId, students, feeRecords]);
  // Switching to a student who already has one clears a chosen "Course Fee".
  useEffect(() => {
    if (existingCourseFee && feeFor === "Course Fee") setFeeFor("");
  }, [existingCourseFee, feeFor]);

  // Classes 1–5 are taught to every board together, so their board is fixed.
  const commonBoard = isCommonBoardClass(studentClass);

  // Pick the class first; the student list then only shows that class
  // (and that board, once one is chosen for classes 6–12).
  const classStudents = useMemo(() => {
    if (!studentClass) return [];
    return students
      .filter(s => (!s.status || s.status === "Active") && classNumberOf(s.class) === studentClass)
      .filter(s => commonBoard || !studentBoard || s.board === studentBoard)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, studentClass, studentBoard, commonBoard]);

  const clearStudent = () => { setSelectedStudentId(""); setStudentName(""); setSubjects([]); };

  const handleClassChange = (cls: string) => {
    setStudentClass(cls);
    setStudentBoard(isCommonBoardClass(cls) ? ALL_BOARDS : "");
    clearStudent();
  };

  const handleBoardChange = (board: string) => {
    setStudentBoard(board);
    // A student already picked from another board no longer fits.
    const s = students.find(s => s.id === selectedStudentId);
    if (s && s.board !== board) clearStudent();
  };

  const handleStudentSelect = (id: string) => {
    setSelectedStudentId(id);
    const s = students.find(s => s.id === id);
    if (s) {
      setStudentName(s.name);
      if (!commonBoard && s.board) setStudentBoard(s.board);
      setSubjects(s.subjects ?? []);
    }
  };

  const addSubject = () => {
    const s = subjectInput.trim();
    if (s && !subjects.includes(s)) setSubjects(prev => [...prev, s]);
    setSubjectInput("");
  };

  const addInstallment = () => {
    if (installments.length < 6) setInstallments(prev => [...prev, { ...EMPTY_INSTALLMENT }]);
  };

  const removeInstallment = (i: number) =>
    setInstallments(prev => prev.filter((_, idx) => idx !== i));

  const updateInstallment = (i: number, field: keyof InstallmentForm, value: string) =>
    setInstallments(prev => prev.map((inst, idx) => idx === i ? { ...inst, [field]: value } : inst));

  const installmentTotal = installments.reduce((sum, i) => sum + (parseFloat(i.amount) || 0), 0);
  const total = parseFloat(totalFee) || 0;
  const balance = total - installmentTotal;

  const handleSave = async () => {
    if (!studentClass) {
      toast({ title: "Missing Class", description: "Please choose the class first.", variant: "destructive" });
      return;
    }
    // Fees are only for students on the list, so every record links to its student.
    if (!selectedStudentId || !studentName.trim()) {
      toast({ title: "Missing Student", description: "Please choose the student from the list.", variant: "destructive" });
      return;
    }
    if (!feeFor) {
      toast({ title: "Missing Fee For", description: "Choose what this fee is for (Course Fee, Exam Fee …).", variant: "destructive" });
      return;
    }
    if (feeFor === "Course Fee" && existingCourseFee) {
      toast({ title: "Course fee already added", description: `This student already has a course fee for ${existingCourseFee.year}.`, variant: "destructive" });
      return;
    }
    if (feeFor === "Other" && !description.trim()) {
      toast({ title: "Missing Description", description: "Describe the fee when choosing Other.", variant: "destructive" });
      return;
    }
    if (!totalFee || total <= 0) {
      toast({ title: "Missing Total Fee", description: "Enter a valid total fee amount.", variant: "destructive" });
      return;
    }
    if (installments.some(i => !i.amount || !i.date)) {
      toast({ title: "Incomplete Installments", description: "Each installment needs an amount and due date.", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const billNo = newBillNo();
      // Every installment is kept (amount + date), not just the first date.
      const schedule = installments.map(i => ({ amount: parseFloat(i.amount) || 0, date: i.date }));

      await addDocument("fees", {
        billNo,
        installments: schedule,
        studentId: selectedStudentId,
        studentName: studentName.trim(),
        class: studentClass,
        board: studentBoard,
        subjects,
        feeType,
        feeFor,
        description: description.trim(),
        totalFee: total,
        amountPaid: 0,
        balance: total,
        status: "Unpaid",
        dueDate: nextDueDate(schedule, 0) || (schedule[0]?.date ?? ""),
        paymentDate: null,
        mode: null,
        branchId: currentBranch,
      });

      toast({ title: "Fee Record Added", description: `${studentName} — Bill: ${billNo}` });
      router.push("/admin/fees/collect");
    } catch {
      toast({ title: "Error", description: "Could not save fee record.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Add Fee Record" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">

        <div className="flex flex-col gap-1">
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/admin/fees/collect" className="hover:text-[#0D7C8F]">Collect Fees</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">Add Fee Record</span>
          </div>
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold text-[#1E2A4A]">Add Fee Record</h2>
            <Button variant="outline" size="sm" asChild>
              <Link href="/admin/fees/collect"><ArrowLeft className="mr-2 h-4 w-4" /> Back</Link>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* Student Details */}
          <Card className="border-none shadow-sm h-fit">
            <CardContent className="p-6 space-y-5">
              <div className="border-b pb-2">
                <h3 className="font-bold text-[#1E2A4A] flex items-center gap-2">
                  <User className="h-4 w-4 text-[#0D7C8F]" /> Student Details
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Class *</Label>
                  <Select value={studentClass} onValueChange={handleClassChange}>
                    <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                    <SelectContent>
                      {CLASSES.map(c => <SelectItem key={c} value={c}>{classLabel(c)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Board</Label>
                  {commonBoard ? (
                    <div className="flex h-10 items-center rounded-md border bg-slate-50 px-3 text-sm font-medium text-[#1E2A4A]">{ALL_BOARDS}</div>
                  ) : (
                    <Select value={studentBoard} onValueChange={handleBoardChange} disabled={!studentClass}>
                      <SelectTrigger><SelectValue placeholder={studentClass ? "All boards" : "Select class first"} /></SelectTrigger>
                      <SelectContent>
                        {BOARDS.map(b => (
                          <SelectItem key={b} value={b}>{b}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Student *</Label>
                <Select value={selectedStudentId} onValueChange={handleStudentSelect} disabled={!studentClass}>
                  <SelectTrigger>
                    <SelectValue placeholder={
                      !studentClass ? "Select class first"
                        : classStudents.length === 0 ? "No students in this class"
                        : `Choose student (${classStudents.length})`
                    } />
                  </SelectTrigger>
                  <SelectContent>
                    {classStudents.map(s => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}{!commonBoard && !studentBoard && s.board ? ` · ${s.board}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {studentClass && classStudents.length === 0 && (
                <p className="text-xs text-amber-700">
                  No students in this class. Add the student first from{" "}
                  <Link href="/admin/students/add" className="font-semibold underline">Add Student</Link>, then add the fee here.
                </p>
              )}

              <div className="space-y-2">
                <Label>Subjects</Label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Add subject..."
                    value={subjectInput}
                    onChange={e => setSubjectInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && (e.preventDefault(), addSubject())}
                  />
                  <Button type="button" variant="secondary" size="icon" onClick={addSubject}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {subjects.map(s => (
                    <Badge
                      key={s} className="bg-[#1E2A4A] gap-1 px-2 py-1 cursor-pointer"
                      onClick={() => setSubjects(prev => prev.filter(x => x !== s))}
                    >
                      {s} ×
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Fee Type</Label>
                <Select value={feeType} onValueChange={setFeeType}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["Standard", "One-to-One", "Group", "Online", "Special"].map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* What this charge is, so several records for one student can be told apart */}
              <div className="space-y-2">
                <Label>Fee For *</Label>
                <Select value={feeFor} onValueChange={v => setFeeFor(v as FeeFor)}>
                  <SelectTrigger><SelectValue placeholder="Select what this fee is for" /></SelectTrigger>
                  <SelectContent>
                    {FEE_FOR.map(t => {
                      const locked = t === "Course Fee" && !!existingCourseFee;
                      return (
                        <SelectItem key={t} value={t} disabled={locked}>
                          {t}{locked ? " — already added" : ""}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                {existingCourseFee && (
                  <p className="text-xs text-amber-700">
                    Course fee for {existingCourseFee.year} is already added
                    (₹{existingCourseFee.total.toLocaleString("en-IN")}, balance ₹{existingCourseFee.balance.toLocaleString("en-IN")}).
                    Collect it from Collect Fees. Other fee types can still be added here.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Description{feeFor === "Other" ? " *" : ""}</Label>
                <Input
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  maxLength={80}
                  placeholder={feeFor === "Exam Fee" ? "e.g. Board exam fee – March 2027"
                    : feeFor === "Study Material" ? "e.g. Physics book set"
                    : "Short note shown on Collect Fees and the receipt"}
                />
              </div>
            </CardContent>
          </Card>

          {/* Fee & Installments */}
          <Card className="border-none shadow-sm h-fit">
            <CardContent className="p-6 space-y-5">
              <div className="border-b pb-2">
                <h3 className="font-bold text-[#1E2A4A] flex items-center gap-2">
                  <IndianRupee className="h-4 w-4 text-[#0D7C8F]" /> Fee Structure
                </h3>
              </div>

              <div className="space-y-2">
                <Label>Total Fee Amount *</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-muted-foreground text-sm">₹</span>
                  <Input
                    className="pl-7"
                    type="number"
                    placeholder="0"
                    value={totalFee}
                    onChange={e => setTotalFee(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Installments *</Label>
                  {installments.length < 6 && (
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={addInstallment}>
                      <Plus className="h-3 w-3" /> Add
                    </Button>
                  )}
                </div>

                {installments.map((inst, i) => (
                  <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Installment {i + 1} Amount</p>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-muted-foreground text-xs">₹</span>
                        <Input
                          className="pl-6 h-9 text-sm"
                          type="number"
                          placeholder="0"
                          value={inst.amount}
                          onChange={e => updateInstallment(i, "amount", e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Due Date</p>
                      <Input
                        className="h-9 text-sm"
                        type="date"
                        value={inst.date}
                        onChange={e => updateInstallment(i, "date", e.target.value)}
                      />
                    </div>
                    {installments.length > 1 && (
                      <Button
                        type="button" variant="ghost" size="icon"
                        className="h-9 w-9 text-red-500 hover:bg-red-50 hover:text-red-600"
                        onClick={() => removeInstallment(i)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>

              {/* Summary */}
              <div className="bg-slate-50 rounded-lg p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Fee</span>
                  <span className="font-semibold">₹{total.toLocaleString("en-IN")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Installment Total</span>
                  <span className={installmentTotal > total ? "text-red-600 font-semibold" : "font-semibold"}>
                    ₹{installmentTotal.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="font-medium">Balance</span>
                  <span className={`font-bold ${balance < 0 ? "text-red-600" : balance === 0 ? "text-green-600" : "text-amber-600"}`}>
                    ₹{balance.toLocaleString("en-IN")}
                  </span>
                </div>
                {installmentTotal > total && (
                  <p className="text-xs text-red-600">⚠ Installment total exceeds the total fee.</p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex justify-end gap-4 border-t pt-6">
          <Button variant="ghost" onClick={() => router.back()}>Cancel</Button>
          <Button className="bg-[#0D7C8F] hover:bg-[#0a6275] px-8 gap-2" onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : <><Save className="h-4 w-4" /> Save Fee Record</>}
          </Button>
        </div>
      </main>
    </div>
  );
}
