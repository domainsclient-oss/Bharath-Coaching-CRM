"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardList, Download } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth-context";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { classLabel, teachingBoard } from "@/config/academics";
import { WORK_LOGS, localDateKey, workTimeLabel, type WorkLogDoc } from "@/lib/workLogs";

interface StaffDoc {
  id: string;
  email?: string;
  branchId: string;
}

/** Today's work-done entries. Admins see every teacher; a teacher sees their own. */
export function TodayWorkCard() {
  const { user } = useAuth();
  const { currentBranch } = useBranch();
  const isTeacher = user?.role === "teacher";
  const today = localDateKey();

  const { data: logs, loading } = useFirestoreCollection<WorkLogDoc>(WORK_LOGS, currentBranch, {
    conditions: [{ field: "date", operator: "==", value: today }],
  });
  const { data: staff } = useFirestoreCollection<StaffDoc>("staff", isTeacher ? currentBranch : null);

  const entries = useMemo(() => {
    if (!isTeacher) return logs;
    const email = user?.email?.trim().toLowerCase();
    const me = staff.find(s => s.email?.trim().toLowerCase() === email);
    return me ? logs.filter(l => l.staffId === me.id) : [];
  }, [logs, staff, isTeacher, user?.email]);

  return (
    <Card className="border-none shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-lg font-bold text-[#1E2A4A] flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-[#0D7C8F]" />
          {isTeacher ? "My Work Today" : "Today's Work Done"}
        </CardTitle>
        <Badge variant="outline">{entries.length} {entries.length === 1 ? "entry" : "entries"}</Badge>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-3">
            {[...Array(2)].map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {isTeacher ? "You haven't recorded any work today." : "No teacher has recorded work today yet."}
          </p>
        ) : (
          <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
            {entries.map(l => (
              <div key={l.id} className="pb-3 border-b last:border-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  {!isTeacher && <span className="text-sm font-bold text-[#1E2A4A]">{l.staffName}</span>}
                  <Badge variant="outline" className="text-[10px] py-0 h-4 bg-blue-50 text-blue-700 border-blue-200">
                    {classLabel(l.classNumber)} · {teachingBoard(l.classNumber, l.board)}
                  </Badge>
                  <Badge variant="secondary" className="text-[10px] py-0 h-4">{l.subject}</Badge>
                  {workTimeLabel(l) && <span className="text-[10px] text-muted-foreground">{workTimeLabel(l)}</span>}
                </div>
                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{l.description}</p>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
          <Button asChild variant="link" className="text-xs text-[#0D7C8F] px-0">
            <Link href="/admin/teaching-plans/work-done">
              {isTeacher ? "Add / View My Work" : "View Work Log"} <ArrowRight className="ml-1 h-3 w-3" />
            </Link>
          </Button>
          {!isTeacher && (
            <Button asChild size="sm" className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 gap-1.5 text-xs">
              <Link href="/admin/teaching-plans/work-done?view=report">
                <Download className="h-3.5 w-3.5" /> Download Staff Report
              </Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
