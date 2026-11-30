"use client";

import { useState, useEffect } from "react";
import { StudentAttendanceTab, StudentFeesTab, StudentMarksTab } from "@/components/students/student-record-tabs";
import { batchNumbersFor, classBatchLabel, cleanClassBatch } from "@/lib/classBatches";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Printer,
  ChevronRight,
  User,
  CreditCard,
  ClipboardCheck,
  FileText,
  History,
  Mail,
  Phone,
  MapPin,
  Calendar,
  Building2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  IndianRupee,
  MessageSquare,
  GraduationCap,
} from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { MonthlyAttendanceReportButton } from "@/components/attendance/monthly-attendance-report";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CallHistory } from "@/components/calls/call-history";
import { StudentLifecycleActions, StudentHistory, AcademicHistory } from "@/components/students/lifecycle-actions";
import { academicYearOfStudent, discontinueStudent, type AcademicRecord, type HistoryEntry } from "@/lib/studentLifecycle";
import { useAuth } from "@/lib/auth-context";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDocument, updateDocument } from "@/services/firestoreService";
import { toast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";

interface Student {
  id: string;
  appNo?: string;
  rollNo?: string;
  name: string;
  class: string;
  board: string;
  mode: string;
  status: string;
  parentName?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  city?: string;
  pincode?: string;
  dob?: string;
  gender?: string;
  school?: string;
  previousSchool?: string;
  admissionDate?: string;
  subjects?: string[];
  photo?: string;
  branchId: string;
  // Discontinued fields
  billNo?: string;
  totalFees?: number;
  collectedFees?: number;
  balance?: number;
  discontinuedReason?: string;
  discontinuedDate?: string;
  // Lifecycle
  leadId?: string;
  completedDate?: string;
  history?: HistoryEntry[];
  // Academic years
  academicYear?: string;
  academicRecords?: AcademicRecord[];
}

interface DiscontinueForm {
  reason: string;
  date: string;
  totalFees: string;
  collectedFees: string;
  billNo: string;
}

export default function StudentProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);
  const [showDiscontinueDialog, setShowDiscontinueDialog] = useState(false);
  const [discontinueForm, setDiscontinueForm] = useState<DiscontinueForm>({
    reason: "",
    date: new Date().toISOString().split("T")[0],
    totalFees: "",
    collectedFees: "",
    billNo: "",
  });
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();
  // Batches of the student's class (Classes & Subjects; Class 10 always 1–3), and theirs.
  const { data: classRecords } = useFirestoreCollection<{ id: string; name?: string; classNumber?: string; board?: string; mode?: string; batchNo?: string }>("classes", student?.branchId ?? null);
  const classBatches = student ? batchNumbersFor(classRecords, student.class, student.board) : [];
  const myBatch = student && classBatches.includes(cleanClassBatch((student as any).classBatch)) ? cleanClassBatch((student as any).classBatch) : "";
  // Bumped after a status change so the profile re-reads the record.
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  // ?reactivate=1 (from the student's lead) opens the Reactivate dialog.
  const [autoReactivate, setAutoReactivate] = useState(false);
  useEffect(() => {
    setAutoReactivate(new URLSearchParams(window.location.search).get("reactivate") === "1");
  }, []);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getDocument<Student>("students", id)
      .then((doc) => {
        if (doc) {
          setStudent(doc);
          // Pre-fill fee fields if already recorded
          setDiscontinueForm((f) => ({
            ...f,
            totalFees: doc.totalFees != null ? String(doc.totalFees) : "",
            collectedFees: doc.collectedFees != null ? String(doc.collectedFees) : "",
            billNo: doc.billNo ?? "",
            reason: doc.discontinuedReason ?? "",
            date: doc.discontinuedDate ?? new Date().toISOString().split("T")[0],
          }));
        }
      })
      .finally(() => setLoading(false));
  }, [id, reloadKey]);

  const getInitials = (name: string) =>
    name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);

  const balance =
    discontinueForm.totalFees && discontinueForm.collectedFees
      ? Math.max(0, Number(discontinueForm.totalFees) - Number(discontinueForm.collectedFees))
      : null;

  const handleDiscontinue = async () => {
    if (!discontinueForm.reason.trim()) {
      toast({ variant: "destructive", title: "Reason required", description: "Please enter a reason for discontinuation." });
      return;
    }
    setSaving(true);
    try {
      // Fee details — omit keys that have no value (Firestore rejects undefined)
      const extra: Record<string, any> = {};
      if (discontinueForm.billNo)      extra.billNo       = discontinueForm.billNo;
      if (discontinueForm.totalFees)   extra.totalFees    = Number(discontinueForm.totalFees);
      if (discontinueForm.collectedFees) extra.collectedFees = Number(discontinueForm.collectedFees);
      if (balance !== null)            extra.balance      = balance;
      if (!student) return;
      // Records the discontinuation in the history and moves the student to Leads.
      await discontinueStudent(student, {
        reason: discontinueForm.reason, date: discontinueForm.date, extra,
        by: user?.name ?? user?.email ?? "",
      });
      reload();
      toast({ title: "Student Discontinued", description: `${student?.name} has been marked as Discontinued and moved to Leads.` });
      setShowDiscontinueDialog(false);
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Could not update student status." });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
        <SharedHeader title="Student Profile" />
        <main className="p-4 md:p-6 lg:p-8 space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </main>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
        <SharedHeader title="Student Profile" />
        <main className="p-8 text-center">
          <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-red-600">Student not found</h2>
          <Button onClick={() => router.push("/admin/students")} className="mt-4">Back to Students</Button>
        </main>
      </div>
    );
  }

  const statusColor =
    student.status === "Active" ? "bg-green-500/20 text-green-100 border-green-500/30" :
    student.status === "Discontinued" ? "bg-red-500/20 text-red-200 border-red-500/30" :
    student.status === "Alumni" ? "bg-purple-500/20 text-purple-100 border-purple-400/30" :
    "bg-slate-500/20 text-slate-200 border-slate-500/30";

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Student Profile" />

      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500">
        {/* Breadcrumbs */}
        <div className="flex items-center text-xs text-muted-foreground gap-2">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/students" className="hover:text-[#0D7C8F]">Students</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">{student.name}</span>
        </div>

        {/* Profile Header */}
        <Card className="border-none shadow-lg overflow-hidden">
          <div className="bg-gradient-to-r from-[#1E2A4A] to-[#0D7C8F] p-6 md:p-8 text-white relative">
            <div className="flex flex-col md:flex-row items-center gap-6">
              <Avatar className="h-24 w-24 border-4 border-white/20 shadow-xl">
                <AvatarImage src={student.photo} />
                <AvatarFallback className="bg-white/10 text-white text-2xl font-bold">
                  {getInitials(student.name)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 text-center md:text-left space-y-2">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
                  <h1 className="text-2xl md:text-3xl font-bold">{student.name}</h1>
                  <div className="flex gap-2 justify-center">
                    <Badge className={statusColor}>{student.status}</Badge>
                    {student.status === "Active" && (student as any).alumniHold && (
                      <Badge className="bg-amber-500/20 text-amber-100 border-amber-400/30" title={(student as any).alumniHoldReason || undefined}>
                        Hold from auto Alumni{(student as any).alumniHoldReason ? ` · ${(student as any).alumniHoldReason}` : ""}
                      </Badge>
                    )}
                    <Badge className="bg-white/20 text-white border-white/30">{student.mode}</Badge>
                    {myBatch && (
                      <Badge className="bg-white/20 text-white border-white/30">{classBatchLabel(myBatch)}</Badge>
                    )}
                  </div>
                </div>
                <p className="text-white/70 font-medium">Application No: {student.appNo ?? "—"}</p>
                <div className="flex flex-wrap justify-center md:justify-start gap-x-4 gap-y-1 text-sm text-white/80">
                  <div className="flex items-center gap-1.5">
                    <Building2 className="h-4 w-4" /> Class {student.class} · {student.board} · {academicYearOfStudent(student)}
                  </div>
                  {student.school && (
                    <div className="flex items-center gap-1.5">
                      <GraduationCap className="h-4 w-4" /> {student.school}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-center md:justify-end">
                <StudentLifecycleActions
                  student={student}
                  onChanged={reload}
                  autoOpenReactivate={autoReactivate}
                  editHref={`/admin/students/${student.id}/edit`}
                  onDiscontinue={() => setShowDiscontinueDialog(true)}
                />
              </div>
            </div>

            {/* Alumni banner */}
            {student.status === "Alumni" && (
              <div className="mt-4 bg-purple-500/20 border border-purple-400/30 rounded-lg p-3 flex flex-wrap gap-4 text-sm text-purple-100">
                <span className="font-bold">Alumni</span>
                <span>Completed Class {student.class}{student.completedDate ? ` on ${student.completedDate}` : ""}</span>
              </div>
            )}

            {/* Discontinued banner */}
            {student.status === "Discontinued" && (
              <div className="mt-4 bg-red-500/20 border border-red-400/30 rounded-lg p-3 flex flex-wrap gap-4 text-sm text-red-100">
                <span><span className="font-bold">Reason:</span> {student.discontinuedReason ?? "—"}</span>
                <span><span className="font-bold">Date:</span> {student.discontinuedDate ?? "—"}</span>
                {student.leadId && (
                  <Link href={`/admin/leads/${student.leadId}`} className="underline font-semibold">In Leads →</Link>
                )}
                {student.balance != null && (
                  <span><span className="font-bold">Balance Due:</span> ₹{student.balance.toLocaleString("en-IN")}</span>
                )}
              </div>
            )}
          </div>

          {/* Tabs */}
          <Tabs defaultValue="profile" className="w-full">
            <div className="bg-white border-b px-6">
              <TabsList className="h-14 bg-transparent p-0 gap-8">
                {[
                  { value: "profile", label: "Profile" },
                  { value: "fees", label: "Fees" },
                  { value: "attendance", label: "Attendance" },
                  { value: "marks", label: "Marks" },
                  { value: "calls", label: "Calls" },
                  { value: "activity", label: "History" },
                ].map((tab) => (
                  <TabsTrigger
                    key={tab.value}
                    value={tab.value}
                    className="h-14 rounded-none border-b-2 border-transparent data-[state=active]:border-[#0D7C8F] data-[state=active]:bg-transparent data-[state=active]:text-[#0D7C8F] px-0 font-bold"
                  >
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>

            <CardContent className="p-6 bg-slate-50/50">
              {/* Profile Tab */}
              <TabsContent value="profile" className="mt-0 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="border-none shadow-sm">
                    <CardHeader className="pb-3 border-b">
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <User className="h-4 w-4 text-[#0D7C8F]" /> Personal & Contact
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Full Name</p>
                          <p className="text-sm font-medium">{student.name}</p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Date of Birth</p>
                          <p className="text-sm font-medium">{student.dob ?? "—"}</p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Parent Name</p>
                          <p className="text-sm font-medium">{student.parentName ?? "—"}</p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Gender</p>
                          <p className="text-sm font-medium">{student.gender ?? "—"}</p>
                        </div>
                      </div>
                      <div className="pt-2 space-y-3">
                        {student.phone && (
                          <div className="flex items-center gap-3 text-sm">
                            <Phone className="h-4 w-4 text-muted-foreground" />
                            <span>{student.phone}</span>
                          </div>
                        )}
                        {student.whatsapp && (
                          <div className="flex items-center gap-3 text-sm">
                            <MessageSquare className="h-4 w-4 text-green-600" />
                            <span>{student.whatsapp}</span>
                          </div>
                        )}
                        {student.email && (
                          <div className="flex items-center gap-3 text-sm">
                            <Mail className="h-4 w-4 text-muted-foreground" />
                            <span>{student.email}</span>
                          </div>
                        )}
                        {(student.address || student.city) && (
                          <div className="flex items-start gap-3 text-sm">
                            <MapPin className="h-4 w-4 text-muted-foreground mt-0.5" />
                            <span>
                              {[student.address, student.city, student.pincode].filter(Boolean).join(", ")}
                            </span>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="border-none shadow-sm">
                    <CardHeader className="pb-3 border-b">
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <GraduationCap className="h-4 w-4 text-[#0D7C8F]" /> Academic Details
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">School</p>
                          <p className="text-sm font-medium">{student.school ?? "—"}</p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Class & Board</p>
                          <p className="text-sm font-medium">{student.class} ({student.board})</p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Mode</p>
                          <Badge variant="secondary" className="text-[10px]">{student.mode}</Badge>
                        </div>
                        {classBatches.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-[10px] uppercase font-bold text-muted-foreground">Batch (Science &amp; Maths)</p>
                            <p className="text-sm font-medium">{classBatchLabel(myBatch) || "Not assigned"}</p>
                          </div>
                        )}
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Admission Date</p>
                          <p className="text-sm font-medium">{student.admissionDate ?? "—"}</p>
                        </div>
                      </div>
                      {(student.subjects ?? []).length > 0 && (
                        <div className="pt-2">
                          <p className="text-[10px] uppercase font-bold text-muted-foreground mb-2">Subjects</p>
                          <div className="flex flex-wrap gap-2">
                            {(student.subjects ?? []).map((sub, i) => (
                              <Badge key={i} className="bg-[#1E2A4A]">{sub}</Badge>
                            ))}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              {/* Fees Tab */}
              <TabsContent value="fees" className="mt-0 space-y-6">
                <StudentFeesTab studentId={student.id} branchId={student.branchId}
                  legacy={student.status === "Discontinued" && student.totalFees != null
                    ? { total: student.totalFees, collected: student.collectedFees, balance: student.balance } : null} />
              </TabsContent>

              {/* Attendance Tab */}
              <TabsContent value="attendance" className="mt-0">
                <StudentAttendanceTab studentId={student.id} branchId={student.branchId}
                  action={
                    <MonthlyAttendanceReportButton
                      label="Download Monthly Report (PDF)"
                      student={{ id: student.id, name: student.name, class: student.class, board: student.board, subjects: (student as any).subjects }}
                    />
                  } />
              </TabsContent>

              {/* Marks Tab */}
              <TabsContent value="marks" className="mt-0">
                <StudentMarksTab studentId={student.id} branchId={student.branchId} />
              </TabsContent>

              {/* Calls Tab — click-to-call + incoming / outgoing history */}
              <TabsContent value="calls" className="mt-0">
                <CallHistory
                  target={{ studentId: student.id, name: student.name }}
                  phones={[student.phone, student.whatsapp]}
                  branchId={student.branchId}
                />
              </TabsContent>

              {/* Activity Log Tab */}
              <TabsContent value="activity" className="mt-0">
                <div className="space-y-6">
                  <AcademicHistory student={student} />
                  <StudentHistory student={student} />
                </div>
              </TabsContent>
            </CardContent>
          </Tabs>
        </Card>
      </main>

      {/* Mark as Discontinued Dialog */}
      <Dialog open={showDiscontinueDialog} onOpenChange={setShowDiscontinueDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#1E2A4A]">Mark as Discontinued</DialogTitle>
            <DialogDescription>
              This will change <span className="font-semibold">{student.name}</span>'s status to <span className="font-semibold text-red-600">Discontinued</span>. Fill in the fee settlement details below.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="disc-reason" className="text-xs font-bold uppercase text-muted-foreground">
                Reason for Discontinuation <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="disc-reason"
                placeholder="e.g. Shifted to another city, personal reasons..."
                rows={3}
                value={discontinueForm.reason}
                onChange={(e) => setDiscontinueForm((f) => ({ ...f, reason: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="disc-date" className="text-xs font-bold uppercase text-muted-foreground">
                Date of Discontinuation
              </Label>
              <Input
                id="disc-date"
                type="date"
                value={discontinueForm.date}
                onChange={(e) => setDiscontinueForm((f) => ({ ...f, date: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="disc-total" className="text-xs font-bold uppercase text-muted-foreground">
                  Total Fees (₹)
                </Label>
                <Input
                  id="disc-total"
                  type="number"
                  placeholder="0"
                  value={discontinueForm.totalFees}
                  onChange={(e) => setDiscontinueForm((f) => ({ ...f, totalFees: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="disc-collected" className="text-xs font-bold uppercase text-muted-foreground">
                  Collected (₹)
                </Label>
                <Input
                  id="disc-collected"
                  type="number"
                  placeholder="0"
                  value={discontinueForm.collectedFees}
                  onChange={(e) => setDiscontinueForm((f) => ({ ...f, collectedFees: e.target.value }))}
                />
              </div>
            </div>

            {balance !== null && (
              <div className="flex items-center justify-between bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                <span className="text-sm font-bold text-red-700">Balance Due</span>
                <span className="text-lg font-bold text-red-700">₹{balance.toLocaleString("en-IN")}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="disc-bill" className="text-xs font-bold uppercase text-muted-foreground">
                Bill No (optional)
              </Label>
              <Input
                id="disc-bill"
                placeholder="e.g. BILL-2026-001"
                value={discontinueForm.billNo}
                onChange={(e) => setDiscontinueForm((f) => ({ ...f, billNo: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDiscontinueDialog(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={handleDiscontinue}
              disabled={saving}
            >
              {saving ? "Saving..." : "Confirm Discontinue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
