"use client";

/**
 * Shown to a signed-in teacher whose setup is incomplete: which details are
 * missing and who fixes them. Renders nothing for admins or ready teachers.
 */

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { findStaffByEmail, GAP_TEXT, teacherSetupGaps, type SetupGap, type SetupSlot, type SetupStaff } from "@/lib/teacherSetup";

const ALL_GAPS: SetupGap[] = ["notLinked", "noSubjects", "noTimetable"];

export function TeacherSetupNotice({ context = "general" }: { context?: "attendance" | "general" }) {
  const { user } = useAuth();
  const { currentBranch, branchReady } = useBranch();
  const isTeacher = user?.role === "teacher";
  const { data: staff, loading: l1 } = useFirestoreCollection<SetupStaff>("staff", isTeacher ? currentBranch : null);
  const { data: timetable, loading: l2 } = useFirestoreCollection<SetupSlot & { id: string }>("timetable", isTeacher ? currentBranch : null);

  if (!isTeacher || !branchReady || l1 || l2) return null;
  const me = findStaffByEmail(staff, user?.email);
  const gaps = teacherSetupGaps(me, timetable);
  // Subjects OR timetable is enough to mark attendance; only flag when it blocks.
  const blocked = gaps.includes("notLinked") || (gaps.includes("noSubjects") && gaps.includes("noTimetable"));
  if (!gaps.length || (context === "attendance" && !blocked)) return null;

  return (
    <Card className="border border-amber-300 bg-amber-50 shadow-none">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-amber-900 text-sm">Your teacher setup is not complete</p>
            <p className="text-xs text-amber-800">
              {context === "attendance"
                ? "No subjects can be shown for you to mark attendance until your admin completes these details."
                : "Some features (subject attendance, timetable) need these details. Please ask your admin to complete them."}
            </p>
          </div>
        </div>
        <ul className="space-y-1.5 pl-1">
          {(gaps.includes("notLinked") ? ["notLinked" as SetupGap] : ALL_GAPS.filter(g => g !== "notLinked")).map(g => {
            const missing = gaps.includes(g);
            return (
              <li key={g} className="flex items-start gap-2 text-xs">
                {missing
                  ? <AlertTriangle className="h-3.5 w-3.5 text-amber-600 mt-0.5 flex-shrink-0" />
                  : <CheckCircle2 className="h-3.5 w-3.5 text-green-600 mt-0.5 flex-shrink-0" />}
                <span className={missing ? "text-amber-900" : "text-green-800"}>
                  <strong>{missing ? GAP_TEXT[g].title : GAP_TEXT[g].ok}</strong>
                  {missing && <span className="block text-amber-800">{GAP_TEXT[g].fix}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        {gaps.includes("notLinked") && user?.email && (
          <p className="text-[11px] text-amber-800">Your login email: <strong>{user.email}</strong></p>
        )}
      </CardContent>
    </Card>
  );
}
