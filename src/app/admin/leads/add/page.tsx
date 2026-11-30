"use client";

import { BOARDS } from "@/config/boards";
import { useState, useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ChevronRight,
  Save,
  ArrowLeft,
  User,
  Phone,
  BookOpen,
  Calendar,
  X,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { LEAD_FORM_SOURCES, REFERRAL_SOURCES, sourceLabel } from "@/lib/leadSource";
import { MODES } from "@/config/academics";
import { useClassSubjects } from "@/hooks/use-class-subjects";
import { localDateKey } from "@/lib/workLogs";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { DEFAULT_TIME, syncAutoFollowUp, toDateKey } from "@/lib/followUps";
import { useBranch } from "@/context/BranchContext";
import { addDocument, updateDocument, getDocument } from "@/services/firestoreService";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { LeadSource } from "@/data/leadsData";

interface ClassDoc { id: string; name: string; branchId: string; }
import { Skeleton } from "@/components/ui/skeleton";
import { PhoneInput } from "@/components/ui/phone-input";

/** Where the follow-up stands. */

const EMPTY_FORM = {
  name: "",
  classInterested: "",
  board: "CBSE",
  school: "",
  phone: "",
  whatsapp: "",
  source: "" as LeadSource | string,
  referredBy: "",
  subjects: [] as string[],
  /** Offline / Online / One to One ("Either" on older leads) */
  mode: "Offline" as string,
  enquiryDate: "",
  followUpDate: "",
  followUpTime: DEFAULT_TIME,
  followUpNote: "",
};

export default function AddEnquiryPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const isEdit = !!editId;
  // "Create Lead" from a Phone Log row: the call's details come in the URL, and
  // the call is linked to the new lead once it is saved.
  const fromCallId = isEdit ? null : searchParams.get("fromCall");

  const { user } = useAuth();
  const { currentBranch } = useBranch();
  const { data: classesData } = useFirestoreCollection<ClassDoc>("classes", currentBranch);
  const classOptions = useMemo(() => {
    const names = Array.from(new Set(classesData.map(c => {
      const n = (c.name ?? "").trim();
      return n.toLowerCase().startsWith("class ") ? n.slice(6).trim() : n;
    }).filter(Boolean)));
    return names.sort((a, b) => {
      const na = parseInt(a, 10), nb = parseInt(b, 10);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return a.localeCompare(b);
    });
  }, [classesData]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(isEdit);
  const [formData, setFormData] = useState(() => {
    const base = { ...EMPTY_FORM, enquiryDate: localDateKey() };
    if (!fromCallId) return base;
    return {
      ...base,
      name:            searchParams.get("name") ?? "",
      phone:           (searchParams.get("phone") ?? "").replace(/\D/g, "").slice(-10),
      classInterested: searchParams.get("class") ?? "",
      board:           searchParams.get("board") || base.board,
    };
  });

  // Pre-fill form if editing
  useEffect(() => {
    if (!editId) return;
    setLoadingEdit(true);
    getDocument("enquiries", editId)
      .then((doc: any) => {
        if (doc) {
          setFormData({
            name:            doc.name ?? "",
            classInterested: doc.classInterested ?? "",
            board:           doc.board ?? "CBSE",
            school:          doc.school ?? "",
            phone:           doc.phone ?? "",
            whatsapp:        doc.whatsapp ?? "",
            source:          doc.source ?? "",
            referredBy:      doc.referredBy ?? "",
            subjects:        doc.subjects ?? [],
            mode:            doc.mode ?? "",
            enquiryDate:     doc.enquiryDate || toDateKey(doc.createdAt),
            followUpDate:    toDateKey(doc.followUpDate),
            followUpTime:    doc.followUpTime || DEFAULT_TIME,
            followUpNote:    doc.followUpNote ?? "",
          });
        }
      })
      .finally(() => setLoadingEdit(false));
  }, [editId]);

  // The follow-up date/time on an enquiry becomes a reminder that pops up at that time.
  const syncReminder = (id: string, enquiryNo?: string) =>
    syncAutoFollowUp({
      id, enquiryNo,
      name: formData.name, phone: formData.phone, branchId: currentBranch ?? "",
      followUpDate: formData.followUpDate, followUpTime: formData.followUpTime,
      followUpNote: formData.followUpNote,
      createdByName: user?.name ?? user?.email ?? "",
    }).catch(err => console.error("Follow-up reminder not saved:", err));

  const updateField = (field: string, value: any) =>
    setFormData((prev) => ({ ...prev, [field]: value }));

  // Subjects offered for the chosen class (Academics → Subjects, as on Add Student), minus those already added.
  const { options: classSubjects } = useClassSubjects(formData.classInterested, formData.board);
  const subjectOptions = useMemo(
    () => classSubjects.filter(s => !formData.subjects.includes(s)),
    [classSubjects, formData.subjects],
  );
  const addSubject = (sub: string) => {
    if (sub && !formData.subjects.includes(sub)) updateField("subjects", [...formData.subjects, sub]);
  };

  const removeSubject = (sub: string) =>
    updateField("subjects", formData.subjects.filter((s) => s !== sub));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name || !formData.classInterested || !formData.phone || !formData.source) {
      toast({
        variant: "destructive",
        title: "Missing Fields",
        description: "Please fill in all required fields marked with *",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (isEdit && editId) {
        await updateDocument("enquiries", editId, {
          name:            formData.name,
          classInterested: formData.classInterested,
          class:           formData.classInterested,
          board:           formData.board,
          school:          formData.school,
          phone:           formData.phone,
          whatsapp:        formData.whatsapp || formData.phone,
          source:          formData.source,
          referredBy:      formData.referredBy,
          subjects:        formData.subjects,
          mode:            formData.mode,
          enquiryDate:     formData.enquiryDate,
          followUpDate:    formData.followUpDate,
          followUpTime:    formData.followUpTime,
          followUpNote:    formData.followUpNote,
        });
        await syncReminder(editId);
        toast({ title: "Lead Updated", description: `${formData.name}'s record has been updated.` });
      } else {
        const year = new Date().getFullYear();
        const enquiryNo = `ENQ-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
        const created = await addDocument("enquiries", {
          enquiryNo,
          name:            formData.name,
          classInterested: formData.classInterested,
          class:           formData.classInterested,
          board:           formData.board,
          school:          formData.school,
          phone:           formData.phone,
          whatsapp:        formData.whatsapp || formData.phone,
          source:          formData.source,
          referredBy:      formData.referredBy,
          subjects:        formData.subjects,
          mode:            formData.mode,
          enquiryDate:     formData.enquiryDate,
          followUpDate:    formData.followUpDate,
          followUpTime:    formData.followUpTime,
          followUpNote:    formData.followUpNote,
          status:          "New",
          branchId:        currentBranch,
        });
        await syncReminder(created.id, enquiryNo);
        if (fromCallId) {
          // The lead is saved either way; linking the call is a bonus.
          await updateDocument("callLogs", fromCallId, { enquiryId: created.id, name: formData.name }).catch(() => {});
        }
        toast({ title: "Lead Recorded", description: `${formData.name} — Ref: ${formData.classInterested}` });
      }
      router.push(fromCallId ? "/admin/leads/phone-log" : "/admin/leads");
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Save Failed",
        description: err?.message ?? "Could not save to database. Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loadingEdit) {
    return (
      <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
        <SharedHeader title="Edit Lead" />
        <main className="p-4 md:p-6 lg:p-8 space-y-4">
          <Skeleton className="h-8 w-48" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Skeleton className="h-96" />
            <Skeleton className="h-96" />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title={isEdit ? "Edit Lead" : "New Lead"} />

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        <div className="flex flex-col gap-1 mb-2">
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/admin/leads" className="hover:text-[#0D7C8F]">Lead Pipeline</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">{isEdit ? "Edit Lead" : "Add New Lead"}</span>
          </div>
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold text-[#1E2A4A]">
              {isEdit ? `Edit: ${formData.name}` : "Record New Lead"}
            </h2>
            <Button variant="outline" size="sm" asChild>
              <Link href="/admin/leads"><ArrowLeft className="mr-2 h-4 w-4" /> Back to Pipeline</Link>
            </Button>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* LEFT — Student Details */}
            <Card className="border-none shadow-sm h-fit">
              <CardContent className="p-6 space-y-6">
                <div className="border-b pb-2">
                  <h3 className="font-bold text-[#1E2A4A] flex items-center gap-2">
                    <User className="h-4 w-4 text-[#0D7C8F]" /> Student Details
                  </h3>
                </div>

                <div className="grid gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Name *</Label>
                    <Input id="name" placeholder="Student name" value={formData.name}
                      onChange={(e) => updateField("name", e.target.value)} required />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Class *</Label>
                      <Select value={formData.classInterested} onValueChange={(v) => updateField("classInterested", v)}>
                        <SelectTrigger><SelectValue placeholder="Select Class" /></SelectTrigger>
                        <SelectContent>
                          {classOptions.length > 0
                            ? classOptions.map((cls) => (
                                <SelectItem key={cls} value={cls}>Class {cls}</SelectItem>
                              ))
                            : <SelectItem value="_none" disabled>No classes found</SelectItem>
                          }
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Board</Label>
                      <Select value={formData.board} onValueChange={(v) => updateField("board", v)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {BOARDS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="school">School Name</Label>
                    <Input id="school" placeholder="Current school" value={formData.school}
                      onChange={(e) => updateField("school", e.target.value)} />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="phone">Phone Number *</Label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <PhoneInput id="phone" className="pl-10" placeholder="10-digit number" value={formData.phone}
                          onChange={(v) => updateField("phone", v)} required />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="whatsapp">WhatsApp Number</Label>
                      <PhoneInput id="whatsapp" placeholder="Same as phone?" value={formData.whatsapp}
                        onChange={(v) => updateField("whatsapp", v)} />
                    </div>
                  </div>

                  {/* Subjects: pick as many as needed from the class's subjects */}
                  <div className="space-y-2">
                    <Label>Subjects</Label>
                    <Select value="" onValueChange={addSubject} disabled={!formData.classInterested}>
                      <SelectTrigger>
                        <SelectValue placeholder={!formData.classInterested ? "Select the class first"
                          : subjectOptions.length ? "Add a subject…" : "All subjects added"} />
                      </SelectTrigger>
                      <SelectContent>
                        {subjectOptions.map(sub => <SelectItem key={sub} value={sub}>{sub}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {formData.subjects.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {formData.subjects.map((sub) => (
                          <Badge key={sub} className="bg-[#1E2A4A] gap-1 px-2 py-1">
                            {sub} <X className="h-3 w-3 cursor-pointer" onClick={() => removeSubject(sub)} />
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label>Preferred Mode</Label>
                    <RadioGroup value={formData.mode} onValueChange={(v) => updateField("mode", v)} className="flex flex-wrap gap-6 pt-1">
                      {MODES.map((m) => (
                        <div key={m} className="flex items-center space-x-2">
                          <RadioGroupItem value={m} id={`m-${m}`} />
                          <Label htmlFor={`m-${m}`} className="cursor-pointer">{m}</Label>
                        </div>
                      ))}
                    </RadioGroup>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Lead Date</Label>
                      <div className="relative">
                        <Calendar className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Input type="date" className="pl-10" value={formData.enquiryDate}
                          onChange={(e) => updateField("enquiryDate", e.target.value)} />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Next Follow-up Date</Label>
                      <div className="relative">
                        <Calendar className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Input type="date" className="pl-10" value={formData.followUpDate}
                          onChange={(e) => updateField("followUpDate", e.target.value)} />
                      </div>
                    </div>
                  </div>

                </div>
              </CardContent>
            </Card>

            {/* RIGHT — Source */}
            <Card className="border-none shadow-sm h-fit">
              <CardContent className="p-6 space-y-6">
                <div className="border-b pb-2">
                  <h3 className="font-bold text-[#1E2A4A] flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-[#0D7C8F]" /> Source
                  </h3>
                </div>

                <div className="grid gap-4">
                  <div className="space-y-2">
                    <Label>Lead Source *</Label>
                    <Select value={formData.source} onValueChange={(v) => updateField("source", v)}>
                      <SelectTrigger><SelectValue placeholder="How they found us" /></SelectTrigger>
                      <SelectContent>
                        {LEAD_FORM_SOURCES.map((src) => (
                          <SelectItem key={src} value={src}>{sourceLabel(src)}</SelectItem>
                        ))}
                        {/* An older lead keeps a source that is no longer offered */}
                        {formData.source && !(LEAD_FORM_SOURCES as readonly string[]).includes(formData.source) && (
                          <SelectItem value={formData.source}>{sourceLabel(formData.source)}</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>

                  {REFERRAL_SOURCES.includes(formData.source) && (
                    <div className="space-y-2">
                      <Label htmlFor="referredBy">Referred By</Label>
                      <Input id="referredBy" placeholder="Name of the student / teacher who referred" value={formData.referredBy}
                        onChange={(e) => updateField("referredBy", e.target.value)} />
                    </div>
                  )}

                  {formData.followUpDate && (
                    <>
                      <div className="space-y-2">
                        <Label>Follow-up Time</Label>
                        <Input type="time" value={formData.followUpTime}
                          onChange={(e) => updateField("followUpTime", e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Follow-up Reminder Note</Label>
                        <Textarea rows={2} value={formData.followUpNote}
                          placeholder="What to do at the follow-up, e.g. Call parent to confirm demo class"
                          onChange={(e) => updateField("followUpNote", e.target.value)} />
                        <p className="text-[11px] text-muted-foreground">A reminder pops up in the CRM at the follow-up date and time.</p>
                      </div>
                    </>
                  )}

                </div>
              </CardContent>
            </Card>
          </div>

          <div className="mt-8 flex justify-end gap-4 border-t pt-6">
            <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
            <Button type="submit" className="bg-[#0D7C8F] px-8 gap-2" disabled={isSubmitting}>
              {isSubmitting
                ? (isEdit ? "Updating..." : "Saving...")
                : <><Save className="h-4 w-4" /> {isEdit ? "Update Lead" : "Save Lead"}</>
              }
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
