"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SharedHeader } from "@/components/layout/shared-header";
import { StudentForm } from "@/components/students/student-form";
import { ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { getDocument } from "@/services/firestoreService";

interface LeadDoc {
  id: string;
  name?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  parentName?: string;
  classInterested?: string;
  board?: string;
  school?: string;
  subjects?: string[];
  mode?: string;
}

/**
 * "Convert to Student" on a lead opens /admin/students/add?fromEnquiry=<leadId>.
 * The form starts with the lead's details, and saving links the student to the
 * lead and moves the lead to Admitted (StudentForm's `leadId`).
 */
function AddStudentForm() {
  const params = useSearchParams();
  const leadId = params?.get("fromEnquiry") ?? "";
  const [lead, setLead] = useState<LeadDoc | null>(null);
  const [loading, setLoading] = useState(!!leadId);

  useEffect(() => {
    if (!leadId) return;
    setLoading(true);
    getDocument<LeadDoc>("enquiries", leadId)
      .then(d => setLead(d ?? null))
      .catch(() => setLead(null))
      .finally(() => setLoading(false));
  }, [leadId]);

  if (loading) return <Skeleton className="h-96 w-full" />;

  // The lead's details (or, if it can't be read, what the link carried).
  const prefill = leadId ? Object.fromEntries(Object.entries({
    name:         lead?.name ?? params?.get("name") ?? "",
    fatherName:   lead?.parentName ?? params?.get("parent") ?? "",
    fatherMobile: lead?.phone ?? params?.get("phone") ?? "",
    whatsapp:     lead?.whatsapp ?? "",
    email:        lead?.email ?? "",
    class:        lead?.classInterested ?? params?.get("class") ?? "",
    board:        lead?.board ?? "",
    school:       lead?.school ?? "",
    subjects:     lead?.subjects ?? [],
    mode:         lead?.mode ?? "",
  }).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : !!v))) : undefined;

  return <StudentForm key={leadId || "new"} initialData={prefill} leadId={leadId || undefined} />;
}

export default function AddStudentPage() {
  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Add Student" />

      <main className="p-4 md:p-6 lg:p-8 space-y-6">
        <div className="flex flex-col gap-1 mb-2">
          <div className="flex items-center text-xs text-muted-foreground gap-2">
            <Link href="/admin" className="hover:text-[#0D7C8F] transition-colors">Dashboard</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/admin/students" className="hover:text-[#0D7C8F] transition-colors">Students</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">Add Student</span>
          </div>
          <h2 className="text-2xl font-bold text-[#1E2A4A]">New Student Enrollment</h2>
        </div>

        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <AddStudentForm />
        </Suspense>
      </main>
    </div>
  );
}
