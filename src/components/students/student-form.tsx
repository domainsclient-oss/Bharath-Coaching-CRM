
"use client";

import { CLASSES, classLabel, classNumberOf, batchTimingsFor } from "@/config/academics";
import { batchFieldLabel, useBatchSubjects } from "@/hooks/useBatchSubjects";
import { useClassSubjects } from "@/hooks/use-class-subjects";
import { BOARDS } from "@/config/boards";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  User,
  Phone,
  GraduationCap,
  BookOpen,
  CreditCard,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Save,
  Upload,
  Check,
  X,
  Smartphone,
  MapPin,
  Building2,
  Calendar as CalendarIcon
} from "lucide-react";
import { PhoneInput } from "@/components/ui/phone-input";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { useClassFees } from "@/hooks/useClassFees";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { cn } from "@/lib/utils";
import { updateDocument } from "@/services/firestoreService";
import { addStudentWithAppNo } from "@/lib/appNumber";
import { useRef } from "react";
import { academicYearOf } from "@/config/academicYear";
import { ensureFeeRecordForStudent, feeRecordsOf, syncFeeRecordFromStudent } from "@/lib/studentFees";
import { chargeAdmissionItem, useAdmissionItems, type AdmissionItemCharge } from "@/lib/admissionItems";
import { batchNumbersFor, classBatchLabel, cleanClassBatch, hasClassBatches } from "@/lib/classBatches";
import { STANDARD_TIMETABLES, WEEK_DAYS, batchTimetableDocId, timeRange, type StandardTimetableDoc } from "@/lib/standardTimetable";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";

/**
 * Shrinks a photo to fit within PHOTO_MAX_PX and returns it as a JPEG data URL.
 * The result (~20–30 KB) is stored directly on the student document, so no
 * Firebase Storage bucket is needed and it stays well under Firestore's 1 MB
 * document limit. 300 px prints a 35 mm passport photo at ~220 dpi — sharp enough.
 */
const PHOTO_MAX_PX = 300;
function compressPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale  = Math.min(1, PHOTO_MAX_PX / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width  = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) { URL.revokeObjectURL(objectUrl); reject(new Error("Canvas not supported")); return; }
      ctx.fillStyle = "#fff"; // transparent PNGs become white, not black, as JPEG
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error("Could not read image")); };
    img.src = objectUrl;
  });
}

const STEPS = [
  { id: 1, name: "Personal", icon: User },
  { id: 2, name: "Contact", icon: Phone },
  { id: 3, name: "Academic", icon: GraduationCap },
  { id: 4, name: "Enrollment", icon: BookOpen },
  { id: 5, name: "Fee Plan", icon: CreditCard },
];

interface StudentFormProps {
  initialData?: any;
  isEdit?: boolean;
  /** Add Student from a lead ("Convert to Student"): the lead's id — the student is linked to it and the lead marked Admitted */
  leadId?: string;
}

/** Today as local YYYY-MM-DD. */
const localDateKeyNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function StudentForm({ initialData, isEdit = false, leadId }: StudentFormProps) {
  const router = useRouter();
  useAuth();
  const { currentBranch } = useBranch();
  const [currentStep, setCurrentStep] = useState(1);
  const DEFAULT_FORM = {
    name: "", dob: "", gender: "Male",
    fatherName: "", fatherOccupation: "", motherName: "", motherOccupation: "",
    fatherMobile: "", motherMobile: "", whatsapp: "", isWhatsappSame: true,
    email: "", address: "", city: "", pincode: "",
    school: "", class: "", board: "CBSE", medium: "English",
    subjects: [] as string[], mode: "Offline",
    batchTimings: {} as Record<string, string>,
    /** Class 10 only: "1" | "2" | "3" */
    classBatch: "",
    feeType: "Standard", totalFee: "", installmentPlan: "Full", firstDueDate: "",
    installmentDates: [] as string[]
  };

  const [formData, setFormData] = useState(() => ({
    ...DEFAULT_FORM,
    ...(initialData || {}),
    // Legacy records stored one `phone`; surface it as the father's mobile
    fatherMobile: initialData?.fatherMobile ?? initialData?.phone ?? "",
    motherMobile: initialData?.motherMobile ?? "",
    // Ensure subjects is always an array
    subjects: Array.isArray(initialData?.subjects) ? initialData.subjects : [],
    batchTimings: { ...(initialData?.batchTimings ?? {}) },
    classBatch: cleanClassBatch(initialData?.classBatch),
    installmentPlan: initialData?.installmentPlan ?? initialData?.instalmentPlan ?? "Full",
    // Older records only kept the first due date
    installmentDates: Array.isArray(initialData?.installmentDates)
      ? initialData.installmentDates
      : [initialData?.firstDueDate ?? ""],
  }));

  // Standard Batch pays the class's fixed fee (Settings → Class Fees); One-to-One is typed in
  const { classFees } = useClassFees();
  const isStandardFee = formData.feeType === "Standard";
  // An enrolled Standard student keeps the fee they were enrolled at until their
  // class changes, so a later Settings change doesn't reprice them on every edit
  const keepsSavedFee = isEdit
    && initialData?.feeType === "Standard"
    && Number(initialData?.totalFee) > 0
    && classNumberOf(initialData?.class) === classNumberOf(formData.class);
  const classFee: number | undefined = keepsSavedFee
    ? Number(initialData.totalFee)
    : classFees[classNumberOf(formData.class)];
  // The Standard fee can be changed for this student on Add and Edit (e.g. a concession).
  // "" = use the fee above (saved / class fee); reset when the class changes.
  const [feeOverride, setFeeOverride] = useState("");
  const [lastClass, setLastClass] = useState(formData.class);
  if (lastClass !== formData.class) { setLastClass(formData.class); setFeeOverride(""); }
  const standardFee = feeOverride !== "" ? Number(feeOverride) || 0 : classFee;
  const totalFee = isStandardFee ? (standardFee ?? 0) : Number(formData.totalFee) || 0;

  // Items given on admission (Inventory → Add Item, "Give on admission"): each its own fee.
  const { items: admissionItems } = useAdmissionItems(currentBranch);
  // Unticked items (id → false). New student: all ticked; Edit: none, so nobody is charged by accident.
  const [itemPick, setItemPick] = useState<Record<string, boolean>>({});
  const isPicked = (id: string) => itemPick[id] ?? !isEdit;
  // Edit: items already charged to this student (by inventory item id) — never added twice.
  const [chargedItems, setChargedItems] = useState<Map<string, { total: number; paid: number }>>(new Map());
  const [chargedChecked, setChargedChecked] = useState(!isEdit);
  useEffect(() => {
    if (!isEdit || !initialData?.id || !currentBranch) return;
    feeRecordsOf(initialData.id, currentBranch)
      .then(recs => {
        const map = new Map<string, { total: number; paid: number }>();
        (recs as Array<{ inventoryItemId?: string; totalFee?: number; amountPaid?: number }>).forEach(r => {
          if (!r.inventoryItemId) return;
          const prev = map.get(r.inventoryItemId) ?? { total: 0, paid: 0 };
          map.set(r.inventoryItemId, { total: prev.total + (Number(r.totalFee) || 0), paid: prev.paid + (Number(r.amountPaid) || 0) });
        });
        setChargedItems(map);
      })
      .catch(() => setChargedItems(new Map()))
      .finally(() => setChargedChecked(true));
  }, [isEdit, initialData?.id, currentBranch]);
  // Ticked items not yet charged — added on save.
  const newItems = chargedChecked ? admissionItems.filter(i => isPicked(i.id) && !chargedItems.has(i.id)) : [];
  const itemsFee = newItems.reduce((s, i) => s + (Number(i.price) || 0), 0);
  const chargedFee = admissionItems.reduce((s, i) => s + (chargedItems.get(i.id)?.total ?? 0), 0);
  /** Charge the ticked items to a student; the names that failed. */
  const chargeNewItems = async (studentId: string, dueDate: string) => {
    const done: AdmissionItemCharge[] = [], failed: string[] = [];
    for (const item of newItems) {
      try {
        done.push(await chargeAdmissionItem({
          studentId, studentName: formData.name, class: formData.class, board: formData.board,
          subjects: formData.subjects, feeType: formData.feeType, dueDate, branchId: currentBranch ?? "",
        }, item));
      } catch (err) { console.error("[admission item]", item.name, err); failed.push(item.name); }
    }
    return { done, failed };
  };

  // "Full" is a single payment; "3 Installments" → 3 due dates
  const installmentCount = formData.installmentPlan === "Full"
    ? 1
    : parseInt(formData.installmentPlan, 10) || 1;
  // Dates beyond the plan stay in state (switching back keeps them) but aren't shown or saved
  const installmentDates = Array.from({ length: installmentCount }, (_, i) => formData.installmentDates[i] ?? "");

  const updateInstallmentDate = (index: number, value: string) => {
    const dates = [...formData.installmentDates];
    dates[index] = value;
    updateFormData({ installmentDates: dates });
  };


  // ── Photo upload state ──────────────────────────────────────────────────
  const fileInputRef = useRef<HTMLInputElement>(null);
  // The photo as saved on the student: a compressed data URL (or an older
  // Storage URL for students saved before). Also used as the preview.
  const [photo, setPhoto] = useState<string | null>(initialData?.photo || null);

  const acceptPhoto = async (file: File) => {
    // Validate: image only, max 20 MB (it is compressed to ~25 KB before saving)
    if (!file.type.startsWith("image/")) {
      toast({ variant: "destructive", title: "Invalid file", description: "Please select an image file (JPG, PNG, etc.)" });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast({ variant: "destructive", title: "File too large", description: "Photo must be under 20 MB." });
      return;
    }
    try {
      setPhoto(await compressPhoto(file));
    } catch {
      toast({ variant: "destructive", title: "Invalid photo", description: "This image could not be read. Please try another photo." });
    }
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // let the same file be picked again after removing it
    if (file) acceptPhoto(file);
  };

  const handlePhotoDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) acceptPhoto(file);
  };

  /** Required fields that were empty on the last validation — shown in red. */
  const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());

  const updateFormData = (fields: any) => {
    setFormData((prev: any) => ({ ...prev, ...fields }));
    // Editing a highlighted field clears its highlight
    if (Object.keys(fields).some((key) => invalidFields.has(key))) {
      setInvalidFields((prev) => {
        const next = new Set(prev);
        Object.keys(fields).forEach((key) => next.delete(key));
        return next;
      });
    }
  };

  /** Red border for a required field left empty. */
  const invalidClass = (key: string) =>
    invalidFields.has(key) && "border-destructive focus-visible:ring-destructive focus:ring-destructive";

  const handleNext = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(prev + 1, STEPS.length));
    }
  };

  const handleBack = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1));
  };

  const REQUIRED_PARENT_FIELDS = [
    ["fatherName",       "Father's Name"],
    ["fatherOccupation", "Father's Occupation"],
    ["motherName",       "Mother's Name"],
    ["motherOccupation", "Mother's Occupation"],
  ] as const;

  /** Required fields per step, highlighted in red when left empty. */
  const REQUIRED_BY_STEP: Record<number, readonly string[]> = {
    1: ["name", "dob", ...REQUIRED_PARENT_FIELDS.map(([key]) => key)],
    2: ["fatherMobile", "motherMobile"],
    3: ["class", "board"],
    4: ["subjects"],
  };

  const isBlank = (key: string) => !String(formData[key] ?? "").trim();

  /** Toasts the parent fields still empty, by name. True when all are filled. */
  const validateParentFields = () => {
    const missing = REQUIRED_PARENT_FIELDS
      .filter(([key]) => isBlank(key))
      .map(([, label]) => label);
    if (missing.length === 0) return true;
    toast({
      variant: "destructive",
      title: missing.length === 1 ? "Required field is empty" : "Required fields are empty",
      description: `Please fill in ${missing.join(", ")} before submitting.`,
    });
    return false;
  };

  const validateStep = (step: number) => {
    setInvalidFields(new Set((REQUIRED_BY_STEP[step] ?? []).filter(isBlank)));
    switch (step) {
      case 1:
        if (isBlank("name") || isBlank("dob")) {
          toast({ variant: "destructive", title: "Missing Fields", description: "Please fill in all required personal details." });
          return false;
        }
        if (!validateParentFields()) return false;
        break;
      case 2:
        if (isBlank("fatherMobile") || isBlank("motherMobile")) {
          toast({ variant: "destructive", title: "Missing Fields", description: "Please fill in both the father's and mother's mobile numbers." });
          return false;
        }
        break;
      case 3:
        if (isBlank("class") || isBlank("board")) {
          toast({ variant: "destructive", title: "Missing Fields", description: "Please select a class and board." });
          return false;
        }
        break;
      case 4:
        if (formData.subjects.length === 0) {
          toast({ variant: "destructive", title: "Missing Fields", description: "Please select at least one subject." });
          return false;
        }
        break;
      case 5:
        if (isStandardFee && feeOverride !== "" && !(Number(feeOverride) > 0)) {
          toast({ variant: "destructive", title: "Check the fee", description: "Please enter a fee amount above ₹0." });
          return false;
        }
        if (isStandardFee && standardFee == null) {
          toast({ variant: "destructive", title: "No Class Fee Set", description: `Type the fee, or set the Standard Batch fee for ${classLabel(classNumberOf(formData.class))} in Settings → Class Fees.` });
          return false;
        }
        if (!isStandardFee && !(Number(formData.totalFee) > 0)) {
          toast({ variant: "destructive", title: "Missing Fields", description: "Please enter the One-to-One fee amount." });
          return false;
        }
        break;
    }
    return true;
  };

  /** Subjects the chosen class offers — from Academics → Subjects (linked to this class/board). */
  const { options: classSubjects, optionsFor } = useClassSubjects(formData.class, formData.board, formData.subjects);

  /**
   * Subjects that offer a batch timing for the chosen class + board. Empty for
   * every other class, which keeps the timing selection hidden.
   */
  // Batches of the chosen class / board / mode (Classes & Subjects; Class 10 always has 1–3).
  // When there are any, the student picks one — and Class 10 uses it instead of the fixed timings.
  const { data: classRecords } = useFirestoreCollection<{ id: string; name?: string; classNumber?: string; board?: string; mode?: string; batchNo?: string }>("classes", currentBranch);
  const batchOptions = batchNumbersFor(classRecords, formData.class, formData.board, formData.mode);
  const usesBatches = batchOptions.length > 0;
  // What the batches are for (Classes & Subjects → Batch Subjects), for the label.
  const { subjectsFor: batchSubjectsFor } = useBatchSubjects(currentBranch);
  const batchSubjects = batchSubjectsFor(formData.class, formData.board).subjects;
  const timingChoices = usesBatches ? [] : Object.entries(batchTimingsFor(formData.class, formData.board));

  /** Each Class 10 batch's timings, from Academics → Class Timetable (Batch tabs), as short lines. */
  const { data: stdTimetables } = useFirestoreCollection<StandardTimetableDoc>(STANDARD_TIMETABLES, usesBatches ? currentBranch : null);
  const batchSummary = (batch: string): string[] => {
    const doc = stdTimetables.find(d => d.id === batchTimetableDocId(currentBranch ?? "", classNumberOf(formData.class), formData.board, batch));
    const groups = new Map<string, string[]>();
    (doc?.rows ?? []).forEach(r => {
      const key = `${r.subject}${r.kind === "Test" ? " Test" : ""} · ${timeRange(r)}`;
      groups.set(key, [...(groups.get(key) ?? []), r.day.slice(0, 3)]);
    });
    return [...groups.entries()].map(([k, days]) =>
      `${k} (${days.length === 7 ? "every day" : WEEK_DAYS.map(d => d.slice(0, 3)).filter(d => days.includes(d)).join(", ")})`);
  };

  const toggleSubject = (subject: string, checked: boolean) => {
    updateFormData({
      subjects: checked
        ? [...formData.subjects, subject]
        : formData.subjects.filter((s: string) => s !== subject),
    });
  };

  const removeSubject = (sub: string) => {
    updateFormData({ subjects: formData.subjects.filter((s: string) => s !== sub) });
  };

  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    // Older records can reach submit with personal fields empty — send the
    // user back to that step so the highlighted fields are in view.
    if (!validateStep(1)) {
      setCurrentStep(1);
      return;
    }
    // Older records can also lack subjects — send the user back to that step
    if (!validateStep(4)) {
      setCurrentStep(4);
      return;
    }
    if (!validateStep(5)) return;
    setSaving(true);

    try {
      const today = new Date().toISOString().split("T")[0];

      // Only the timings still on offer for this class + board get saved
      // (Class 10 keeps whatever was saved before — it uses Batch 1/2/3 now).
      const batchTimings: Record<string, string> = usesBatches ? { ...formData.batchTimings } : {};
      timingChoices.forEach(([subject]) => {
        const timing = formData.batchTimings[subject];
        if (timing) batchTimings[subject] = timing;
      });
      const classBatch = usesBatches ? cleanClassBatch(formData.classBatch) : "";

      if (isEdit && initialData?.id) {
        // ── UPDATE existing student ────────────────────────────────────────
        await updateDocument("students", initialData.id, {
          ...formData,
          totalFee,
          installmentDates,
          firstDueDate: installmentDates[0],
          branchId: currentBranch,
          whatsapp: formData.isWhatsappSame ? formData.fatherMobile : formData.whatsapp,
          batchTimings,
          classBatch,
          // Primary contact fields the rest of the CRM reads
          phone:      formData.fatherMobile || formData.motherMobile,
          parentName: formData.fatherName   || formData.motherName,
          photo:      photo ?? "",
        });

        // Keep the student's fee record in step (amounts only while nothing is paid).
        const feeSync = await syncFeeRecordFromStudent({
          id: initialData.id, name: formData.name, class: formData.class, board: formData.board,
          subjects: formData.subjects, feeType: formData.feeType, totalFee, installmentDates,
          firstDueDate: installmentDates[0], branchId: currentBranch ?? "",
        }).catch(err => { console.error("[fee record sync]", err); return "failed" as const; });

        // Items newly ticked on Edit: each its own fee record (reserved; given when fully paid).
        if (newItems.length) {
          const { done, failed } = await chargeNewItems(initialData.id, installmentDates[0] || localDateKeyNow());
          if (done.length) {
            const before: AdmissionItemCharge[] = Array.isArray(initialData?.admissionItems) ? initialData.admissionItems : [];
            await updateDocument("students", initialData.id, { admissionItems: [...before, ...done] }).catch(() => {});
            toast({ title: "Items added to fees", description: done.map(d => `${d.name} ₹${d.price.toLocaleString("en-IN")}`).join(", ") });
          }
          if (failed.length) toast({ variant: "destructive", title: "Not added", description: `${failed.join(", ")} — please try again.` });
        }

        toast({
          title: "Student Updated",
          description: feeSync === "below-paid"
            ? `${formData.name} has been updated, but the fee was not changed: the new fee is less than what has already been paid.`
            : feeSync === "updated-paid"
            ? `${formData.name} has been updated. Fee changed to ₹${totalFee.toLocaleString("en-IN")} — payments already made are kept and the balance is updated.`
            : feeSync === "failed"
            ? `${formData.name} has been updated, but their fee record could not be updated.`
            : `${formData.name} has been updated.`,
        });

      } else {
        // ── ADD new student ────────────────────────────────────────────────
        const rollNo = `ROLL-${Date.now().toString(36).toUpperCase()}`;

        // Save student to Firestore (photo included as a compressed data URL);
        // the next application number in sequence is assigned as it is saved
        const saved = await addStudentWithAppNo({
          rollNo,
          name:            formData.name,
          dob:             formData.dob,
          gender:          formData.gender,
          fatherName:      formData.fatherName,
          fatherOccupation: formData.fatherOccupation,
          motherName:      formData.motherName,
          motherOccupation: formData.motherOccupation,
          fatherMobile:    formData.fatherMobile,
          motherMobile:    formData.motherMobile,
          // Primary contact fields the rest of the CRM reads
          parentName:      formData.fatherName   || formData.motherName,
          phone:           formData.fatherMobile || formData.motherMobile,
          whatsapp:        formData.isWhatsappSame ? formData.fatherMobile : formData.whatsapp,
          email:           formData.email,
          address:         formData.address,
          city:            formData.city,
          pincode:         formData.pincode,
          school:          formData.school,
          class:           formData.class,
          board:           formData.board,
          medium:          formData.medium,
          subjects:        formData.subjects,
          mode:            formData.mode,
          batchTimings,
          classBatch,
          feeType:         formData.feeType,
          totalFee,
          installmentPlan:  formData.installmentPlan,
          installmentDates,
          firstDueDate:    installmentDates[0],
          branchId:        currentBranch,
          status:          "Active",
          admissionDate:   today,
          academicYear:    academicYearOf(today),
          photo:           photo ?? "",
          ...(leadId ? { leadId } : {}),
          // Items given on admission (for the printed application), set below once charged.
          admissionItems: [],
        });

        // Admission items — each its own fee record; reserved, and given once fully paid (Collect Fees).
        if (newItems.length) {
          const { done, failed } = await chargeNewItems(saved.id, installmentDates[0] || today);
          if (done.length) await updateDocument("students", saved.id, { admissionItems: done }).catch(() => {});
          if (failed.length) toast({ variant: "destructive", title: "Some items not added", description: `${failed.join(", ")} — add from Inventory → Issue Item.` });
        }

        // Converted from a lead: that lead moves to Admitted.
        if (leadId) {
          await updateDocument("enquiries", leadId, { status: "Admitted", admissionDate: today })
            .catch(err => console.error("[lead admitted]", err));
        }

        // Their fee record, from the fee details above — no separate "Add Fee Record".
        const feeOk = await ensureFeeRecordForStudent({
          id: saved.id, name: formData.name, class: formData.class, board: formData.board,
          subjects: formData.subjects, feeType: formData.feeType, totalFee, installmentDates,
          firstDueDate: installmentDates[0], branchId: currentBranch ?? "",
        }).then(() => true).catch(err => { console.error("[fee record]", err); return false; });

        toast({
          title: "Student Enrolled",
          description: feeOk
            ? `${formData.name} saved. App No: ${saved.appNo}`
            : `${formData.name} saved (App No: ${saved.appNo}), but the fee record could not be created — use "Create missing fee records" on Collect Fees.`,
        });
      }

      router.push("/admin/students");

    } catch (err: any) {
      console.error("Failed to save student:", err);
      toast({
        variant: "destructive",
        title: "Save Failed",
        description: err?.message ?? "Could not save to database. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const progress = (currentStep / STEPS.length) * 100;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Progress Indicator — border-bottom style, no background on steps */}
      <div className="space-y-3">
        <div className="flex border-b border-slate-200">
          {STEPS.map((step) => {
            const isActive   = currentStep === step.id;
            const isComplete = currentStep > step.id;
            return (
              <div
                key={step.id}
                className={cn(
                  "flex flex-1 flex-col items-center gap-1.5 pb-3 pt-2 transition-all duration-200 border-b-2",
                  isActive   ? "border-[#0D7C8F]"  : "border-transparent"
                )}
              >
                <div className={cn(
                  "flex items-center justify-center transition-colors duration-200",
                  isActive   ? "text-[#0D7C8F]" :
                  isComplete ? "text-[#0D7C8F]" : "text-slate-400"
                )}>
                  {isComplete
                    ? <Check className="h-5 w-5" />
                    : <step.icon className="h-5 w-5" />
                  }
                </div>
                <span className={cn(
                  "text-[10px] font-semibold uppercase tracking-wider hidden sm:block",
                  isActive   ? "text-[#0D7C8F]" :
                  isComplete ? "text-slate-500"  : "text-slate-400"
                )}>
                  {step.name}
                </span>
              </div>
            );
          })}
        </div>
        <Progress value={progress} className="h-1 bg-slate-100 [&>div]:bg-[#0D7C8F]" />
      </div>

      <Card className="border-none shadow-xl bg-white/80 backdrop-blur-sm overflow-hidden">
        <CardContent className="p-6 md:p-8">
          {/* STEP 1: PERSONAL */}
          {currentStep === 1 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <div className="border-b pb-4 mb-6">
                <h3 className="text-lg font-bold text-[#1E2A4A]">Personal Details</h3>
                <p className="text-sm text-muted-foreground">Basic information about the student.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label htmlFor="name">Full Name *</Label>
                  <Input 
                    id="name" 
                    className={cn(invalidClass("name"))}
                    value={formData.name} 
                    onChange={(e) => updateFormData({ name: e.target.value })} 
                    placeholder="Enter student name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fatherName">Father&apos;s Name *</Label>
                  <Input 
                    id="fatherName" 
                    className={cn(invalidClass("fatherName"))}
                    value={formData.fatherName} 
                    onChange={(e) => updateFormData({ fatherName: e.target.value })} 
                    placeholder="Enter father&apos;s name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fatherOccupation">Father&apos;s Occupation *</Label>
                  <Input 
                    id="fatherOccupation" 
                    className={cn(invalidClass("fatherOccupation"))}
                    value={formData.fatherOccupation} 
                    onChange={(e) => updateFormData({ fatherOccupation: e.target.value })} 
                    placeholder="Enter father&apos;s occupation"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="motherName">Mother&apos;s Name *</Label>
                  <Input 
                    id="motherName" 
                    className={cn(invalidClass("motherName"))}
                    value={formData.motherName} 
                    onChange={(e) => updateFormData({ motherName: e.target.value })} 
                    placeholder="Enter mother&apos;s name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="motherOccupation">Mother&apos;s Occupation *</Label>
                  <Input 
                    id="motherOccupation" 
                    className={cn(invalidClass("motherOccupation"))}
                    value={formData.motherOccupation} 
                    onChange={(e) => updateFormData({ motherOccupation: e.target.value })} 
                    placeholder="Enter mother&apos;s occupation"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dob">Date of Birth *</Label>
                  <Input 
                    id="dob" 
                    className={cn(invalidClass("dob"))}
                    type="date" 
                    value={formData.dob} 
                    onChange={(e) => updateFormData({ dob: e.target.value })} 
                  />
                </div>
                <div className="space-y-2">
                  <Label>Gender *</Label>
                  <RadioGroup 
                    value={formData.gender} 
                    onValueChange={(val) => updateFormData({ gender: val })}
                    className="flex gap-4 pt-2"
                  >
                    <div className="flex items-center space-x-2">
                      <RadioGroupItem value="Male" id="male" />
                      <Label htmlFor="male">Male</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <RadioGroupItem value="Female" id="female" />
                      <Label htmlFor="female">Female</Label>
                    </div>
                  </RadioGroup>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: CONTACT */}
          {currentStep === 2 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <div className="border-b pb-4 mb-6">
                <h3 className="text-lg font-bold text-[#1E2A4A]">Contact Information</h3>
                <p className="text-sm text-muted-foreground">Details for communication with parents.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label htmlFor="fatherMobile">Father&apos;s Mobile *</Label>
                  <div className="relative">
                    <Smartphone className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <PhoneInput
                      id="fatherMobile"
                      className={cn("pl-10", invalidClass("fatherMobile"))}
                      value={formData.fatherMobile}
                      onChange={(v) => updateFormData({ fatherMobile: v })}
                      placeholder="9876543210"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="motherMobile">Mother&apos;s Mobile *</Label>
                  <div className="relative">
                    <Smartphone className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <PhoneInput
                      id="motherMobile"
                      className={cn("pl-10", invalidClass("motherMobile"))}
                      value={formData.motherMobile}
                      onChange={(v) => updateFormData({ motherMobile: v })}
                      placeholder="9876543210"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="whatsapp">WhatsApp Number</Label>
                    <div className="flex items-center gap-2">
                      <Checkbox 
                        id="same" 
                        checked={formData.isWhatsappSame} 
                        onCheckedChange={(val) => updateFormData({ isWhatsappSame: !!val, whatsapp: val ? formData.fatherMobile : "" })}
                      />
                      <Label htmlFor="same" className="text-[10px] font-normal cursor-pointer">Same as father&apos;s mobile</Label>
                    </div>
                  </div>
                  <PhoneInput
                    id="whatsapp"
                    value={formData.whatsapp}
                    disabled={formData.isWhatsappSame}
                    onChange={(v) => updateFormData({ whatsapp: v })}
                    placeholder="WhatsApp number"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email Address</Label>
                  <Input 
                    id="email" 
                    type="email" 
                    value={formData.email} 
                    onChange={(e) => updateFormData({ email: e.target.value })} 
                    placeholder="parent@example.com"
                  />
                </div>
                <div className="md:col-span-2 space-y-2">
                  <Label htmlFor="address">Address</Label>
                  <Textarea 
                    id="address" 
                    value={formData.address} 
                    onChange={(e) => updateFormData({ address: e.target.value })} 
                    placeholder="House No, Street, Landmark"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="city">City</Label>
                  <Input 
                    id="city" 
                    value={formData.city} 
                    onChange={(e) => updateFormData({ city: e.target.value })} 
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pincode">PIN Code</Label>
                  <Input 
                    id="pincode" 
                    value={formData.pincode} 
                    onChange={(e) => updateFormData({ pincode: e.target.value })} 
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: ACADEMIC */}
          {currentStep === 3 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <div className="border-b pb-4 mb-6">
                <h3 className="text-lg font-bold text-[#1E2A4A]">Academic Details</h3>
                <p className="text-sm text-muted-foreground">Current school and board information.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="md:col-span-2 space-y-2">
                  <Label htmlFor="school">School/College Name</Label>
                  <div className="relative">
                    <Building2 className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input 
                      id="school" 
                      className="pl-10"
                      value={formData.school} 
                      onChange={(e) => updateFormData({ school: e.target.value })} 
                      placeholder="e.g. KV Trichy"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Class *</Label>
                  <Select
                    value={formData.class}
                    onValueChange={(val) => updateFormData({
                      class: val,
                      // Keep only the subjects the new class actually offers
                      subjects: formData.subjects.filter((s: string) => optionsFor(val, formData.board).includes(s)),
                    })}
                  >
                    <SelectTrigger className={cn(invalidClass("class"))}>
                      <SelectValue placeholder="Select Class" />
                    </SelectTrigger>
                    <SelectContent>
                      {CLASSES.map(cls => (
                        <SelectItem key={cls} value={cls}>Class {cls}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Board *</Label>
                  <Select value={formData.board} onValueChange={(val) => updateFormData({ board: val })}>
                    <SelectTrigger className={cn(invalidClass("board"))}>
                      <SelectValue placeholder="Select Board" />
                    </SelectTrigger>
                    <SelectContent>
                      {BOARDS.map(board => (
                        <SelectItem key={board} value={board}>{board}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {timingChoices.length > 0 && (
                <div className="space-y-3">
                  <Label>Batch Timing</Label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {timingChoices.map(([subject, options]) => (
                      <div key={subject} className="space-y-2">
                        <Label htmlFor={`timing-${subject}`} className="text-xs font-medium text-muted-foreground">
                          {subject} Class Timing
                        </Label>
                        <Select
                          value={formData.batchTimings[subject] ?? ""}
                          onValueChange={(val) => updateFormData({
                            batchTimings: { ...formData.batchTimings, [subject]: val },
                          })}
                        >
                          <SelectTrigger id={`timing-${subject}`}>
                            <SelectValue placeholder="Select batch timing" />
                          </SelectTrigger>
                          <SelectContent>
                            {options.map((opt) => (
                              <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          )}

          {/* STEP 4: ENROLLMENT */}
          {currentStep === 4 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <div className="border-b pb-4 mb-6">
                <h3 className="text-lg font-bold text-[#1E2A4A]">Enrollment Details</h3>
                <p className="text-sm text-muted-foreground">Course selection and logistics.</p>
              </div>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Subjects *</Label>
                  <Popover>
                    <PopoverTrigger asChild disabled={classSubjects.length === 0}>
                      <button
                        type="button"
                        className={cn(
                          "mb-2 flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm text-muted-foreground ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                          invalidClass("subjects"),
                        )}
                      >
                        <span>Select Subject</span>
                        <ChevronDown className="h-4 w-4 opacity-50" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] max-h-72 overflow-y-auto p-1">
                      {classSubjects.map((sub) => (
                        <label
                          key={sub}
                          className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground"
                        >
                          <Checkbox
                            checked={formData.subjects.includes(sub)}
                            onCheckedChange={(checked) => toggleSubject(sub, checked === true)}
                          />
                          {sub}
                        </label>
                      ))}
                    </PopoverContent>
                  </Popover>
                  <div className="flex flex-wrap gap-2 p-2 border rounded-lg min-h-[50px] bg-slate-50">
                    {formData.subjects.length === 0 && <span className="text-xs text-muted-foreground p-2">No subjects added yet...</span>}
                    {formData.subjects.map((sub: string) => (
                      <Badge key={sub} className="bg-[#0D7C8F] flex items-center gap-1">
                        {sub}
                        <X className="h-3 w-3 cursor-pointer" onClick={() => removeSubject(sub)} />
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
                  <div className="space-y-3">
                    <Label>Study Mode</Label>
                    <div className="grid grid-cols-3 gap-3">
                      <button 
                        type="button"
                        onClick={() => updateFormData({ mode: "Offline" })}
                        className={cn(
                          "flex flex-col items-center justify-center p-4 border-2 rounded-xl transition-all",
                          formData.mode === "Offline" ? "border-[#0D7C8F] bg-[#0D7C8F]/5 ring-2 ring-[#0D7C8F]/20" : "border-slate-100 opacity-60"
                        )}
                      >
                        <Building2 className={cn("h-6 w-6 mb-2", formData.mode === "Offline" ? "text-[#0D7C8F]" : "text-slate-400")} />
                        <span className="text-sm font-bold">Offline</span>
                      </button>
                      <button 
                        type="button"
                        onClick={() => updateFormData({ mode: "Online" })}
                        className={cn(
                          "flex flex-col items-center justify-center p-4 border-2 rounded-xl transition-all",
                          formData.mode === "Online" ? "border-[#0D7C8F] bg-[#0D7C8F]/5 ring-2 ring-[#0D7C8F]/20" : "border-slate-100 opacity-60"
                        )}
                      >
                        <Monitor className={cn("h-6 w-6 mb-2", formData.mode === "Online" ? "text-[#0D7C8F]" : "text-slate-400")} />
                        <span className="text-sm font-bold">Online</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateFormData({ mode: "One to One" })}
                        className={cn(
                          "flex flex-col items-center justify-center p-4 border-2 rounded-xl transition-all",
                          formData.mode === "One to One" ? "border-[#0D7C8F] bg-[#0D7C8F]/5 ring-2 ring-[#0D7C8F]/20" : "border-slate-100 opacity-60"
                        )}
                      >
                        <User className={cn("h-6 w-6 mb-2", formData.mode === "One to One" ? "text-[#0D7C8F]" : "text-slate-400")} />
                        <span className="text-sm font-bold text-center">One to One</span>
                      </button>
                    </div>
                  </div>
                  {/* Batch — right after Study Mode, since a class's batches can differ by mode (Class 10: Science & Maths) */}
                  {usesBatches && (
                    <div className="space-y-2">
                      <Label htmlFor="class-batch">{batchFieldLabel(batchSubjects)}</Label>
                      <Select value={formData.classBatch || undefined} onValueChange={(val) => updateFormData({ classBatch: val })}>
                        <SelectTrigger id="class-batch" className="w-full">
                          <SelectValue placeholder="Select batch" />
                        </SelectTrigger>
                        <SelectContent>
                          {batchOptions.map(b => <SelectItem key={b} value={b}>{classBatchLabel(b)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      {formData.classBatch ? (
                        batchSummary(formData.classBatch).length > 0 ? (
                          <ul className="rounded-md border bg-slate-50 px-3 py-2 text-xs text-slate-600 space-y-0.5">
                            {batchSummary(formData.classBatch).map(line => <li key={line}>{line}</li>)}
                          </ul>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            No timings set for {classBatchLabel(formData.classBatch)} yet — add them in Academics → Class Timetable → {classBatchLabel(formData.classBatch)}.
                          </p>
                        )
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {batchSubjects
                            ? <>This class is split into batches for {batchSubjects.join(", ")}. Pick this student&apos;s batch.</>
                            : <>This class is split into batches, each with its own timetable. Pick this student&apos;s batch.</>}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: FEE PLAN */}
          {currentStep === 5 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <div className="border-b pb-4 mb-6">
                <h3 className="text-lg font-bold text-[#1E2A4A]">Fee Plan</h3>
                <p className="text-sm text-muted-foreground">Financial arrangements for the enrollment.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="md:col-span-2 space-y-3">
                  <Label>Fee Type</Label>
                  <RadioGroup 
                    value={formData.feeType} 
                    onValueChange={(val) => updateFormData({ feeType: val })}
                    className="flex gap-8"
                  >
                    <div className="flex items-center space-x-2">
                      <RadioGroupItem value="Standard" id="std" />
                      <Label htmlFor="std">Standard Batch</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <RadioGroupItem value="OneToOne" id="oto" />
                      <Label htmlFor="oto">One-to-One Tuition</Label>
                    </div>
                  </RadioGroup>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="total">Total Fee Amount (₹) *</Label>
                  <div className="relative">
                    <IndianRupee className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    {isStandardFee ? (
                      <Input
                        id="total"
                        className="pl-10"
                        type="number"
                        min={0}
                        value={feeOverride !== "" ? feeOverride : classFee != null ? String(classFee) : ""}
                        onChange={(e) => setFeeOverride(e.target.value)}
                        placeholder="e.g. 15000"
                      />
                    ) : (
                      <Input
                        id="total"
                        className="pl-10"
                        type="number"
                        value={formData.totalFee}
                        onChange={(e) => updateFormData({ totalFee: e.target.value })}
                        placeholder="e.g. 15000"
                      />
                    )}
                  </div>
                  {isStandardFee && feeOverride !== "" && Number(feeOverride) !== classFee ? (
                    <p className="text-xs text-muted-foreground">
                      Fee changed for this student
                      {classFee != null && <> ({isEdit ? "was" : "class fee"} ₹{classFee.toLocaleString("en-IN")}) · <button type="button" className="underline text-[#0D7C8F]" onClick={() => setFeeOverride("")}>{isEdit ? "Undo" : "Use class fee"}</button></>}
                      {isEdit ? ". Payments already made stay; the balance becomes new fee − paid." : "."}
                    </p>
                  ) : isStandardFee && (
                    <p className={cn("text-xs", classFee != null ? "text-muted-foreground" : "text-red-600")}>
                      {keepsSavedFee
                        ? "Standard Batch fee this student was enrolled at."
                        : classFee != null
                        ? `Fixed Standard Batch fee for ${classLabel(classNumberOf(formData.class))}.`
                        : `No fixed fee set for ${classLabel(classNumberOf(formData.class))} — type the fee here, or a super admin can add it in Settings → Class Fees.`}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>Installment Plan</Label>
                  <Select value={formData.installmentPlan} onValueChange={(val) => updateFormData({ installmentPlan: val })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select Plan" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Full">Full Payment</SelectItem>
                      <SelectItem value="1 Installment">1 Installment</SelectItem>
                      <SelectItem value="2 Installments">2 Installments</SelectItem>
                      <SelectItem value="3 Installments">3 Installments</SelectItem>
                      <SelectItem value="4 Installments">4 Installments</SelectItem>
                      <SelectItem value="5 Installments">5 Installments</SelectItem>
                      <SelectItem value="6 Installments">6 Installments</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-6">
                  {installmentDates.map((date, i) => (
                    <div key={i} className="space-y-2">
                      <Label htmlFor={`dueDate-${i}`}>
                        {installmentCount === 1 ? "Due Date" : `Installment ${i + 1} Due Date`}
                      </Label>
                      <div className="relative">
                        <CalendarIcon className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Input
                          id={`dueDate-${i}`}
                          className="pl-10"
                          type="date"
                          value={date}
                          onChange={(e) => updateInstallmentDate(i, e.target.value)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {/* Items given on admission + total (set in Inventory → Add Item, "Give on admission") */}
                {(
                  <div className="md:col-span-2 rounded-lg border bg-slate-50 p-4 space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Course Fee</span>
                      <span className="font-semibold">₹{totalFee.toLocaleString("en-IN")}</span>
                    </div>
                    {isEdit && !chargedChecked ? (
                      <p className="text-[11px] text-muted-foreground">Checking items already added…</p>
                    ) : admissionItems.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground">
                        No items given on admission — tick &ldquo;Give on admission&rdquo; on an item in Inventory → Add Item to list it here.
                      </p>
                    ) : admissionItems.map(item => {
                      const charged = chargedItems.get(item.id);
                      const price = Number(item.price) || 0;
                      if (charged) return (
                        <div key={item.id} className="flex items-center justify-between gap-2">
                          <span>
                            {item.name}
                            <span className={cn("block text-[11px]", charged.paid >= charged.total ? "text-green-600" : "text-amber-600")}>
                              Already added · {charged.paid >= charged.total
                                ? "Paid"
                                : `₹${(charged.total - charged.paid).toLocaleString("en-IN")} due — collect on Collect Fees`}
                            </span>
                          </span>
                          <span className="font-semibold">₹{charged.total.toLocaleString("en-IN")}</span>
                        </div>
                      );
                      const picked = isPicked(item.id);
                      const inStock = (item.availableStock ?? 0) > 0;
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" className="accent-[#0D7C8F]" checked={picked}
                              onChange={e => setItemPick(p => ({ ...p, [item.id]: e.target.checked }))} />
                            <span>
                              {item.name}
                              <span className={cn("block text-[11px]", inStock ? "text-muted-foreground" : "text-amber-600")}>
                                {!picked
                                  ? (isEdit ? "Tick to add this to the student's fees" : "Not given to this student")
                                  : inStock
                                  ? `${item.availableStock} in stock · given when this fee is fully paid`
                                  : "Out of stock — admission is fine; given when stock arrives"}
                              </span>
                            </span>
                          </label>
                          <span className={cn("font-semibold", !picked && "text-muted-foreground line-through")}>
                            ₹{price.toLocaleString("en-IN")}
                          </span>
                        </div>
                      );
                    })}
                    <div className="flex justify-between border-t pt-2 text-base">
                      <span className="font-bold text-[#1E2A4A]">Total</span>
                      <span className="font-bold text-[#0D7C8F]">₹{(totalFee + chargedFee + itemsFee).toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                )}
                <div className="md:col-span-2 space-y-2 border-t pt-6">
                  <Label>Photo Upload</Label>

                  {/* Hidden native file input */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePhotoSelect}
                  />

                  {photo ? (
                    /* ── Preview state ── */
                    <div className="relative w-28 h-28 mx-auto">
                      <img
                        src={photo}
                        alt="Student photo"
                        className="w-28 h-28 rounded-xl object-cover border-2 border-[#0D7C8F]"
                      />
                      {/* Remove button */}
                      <button
                        type="button"
                        onClick={() => setPhoto(null)}
                        className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      {/* Change label */}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="absolute bottom-0 inset-x-0 text-[10px] font-semibold bg-black/50 text-white py-1 rounded-b-xl hover:bg-black/70 transition-colors"
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    /* ── Drop zone ── */
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={handlePhotoDrop}
                      className="border-2 border-dashed border-slate-200 rounded-lg p-6 text-center cursor-pointer hover:border-[#0D7C8F] hover:bg-[#0D7C8F]/5 transition-colors"
                    >
                      <Upload className="h-7 w-7 mx-auto text-slate-400 mb-2" />
                      <p className="text-xs font-medium text-slate-500">Click or drag photo here</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">JPG, PNG, WEBP · max 20 MB</p>
                    </div>
                  )}

                </div>
              </div>
            </div>
          )}

          {/* Navigation Buttons */}
          <div className="mt-12 flex items-center justify-between border-t pt-6">
            <Button 
              variant="outline" 
              onClick={handleBack} 
              disabled={currentStep === 1}
              className="gap-2"
            >
              <ChevronLeft className="h-4 w-4" /> Back
            </Button>
            
            {currentStep < STEPS.length ? (
              <Button 
                onClick={handleNext} 
                className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2"
              >
                Next <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                onClick={handleSubmit}
                disabled={saving}
                className="bg-green-600 hover:bg-green-700 gap-2"
              >
                {saving
                  ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" /> Saving...</>
                  : <><Save className="h-4 w-4" /> {isEdit ? "Update Student" : "Save & Enroll"}</>
                }
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// Minimal icons used locally since they aren't imported globally
function IndianRupee({ className }: { className?: string }) {
  return (
    <svg 
      xmlns="http://www.w3.org/2000/svg" 
      width="24" height="24" 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round" 
      className={className}
    >
      <path d="M6 3h12" />
      <path d="M6 8h12" />
      <path d="m6 13 8.5 8" />
      <path d="M6 13h3" />
      <path d="M9 13c6.667 0 6.667-10 0-10" />
    </svg>
  );
}

function Monitor({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>
  );
}
