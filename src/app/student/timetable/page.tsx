"use client";

/**
 * Student portal → Timetable: the Standard Timetable chart for the student's
 * class and board (the one the academy edits on Academics → Class Timetable),
 * plus their own batch's timetable when the class is split into batches
 * (Class 10: Science / Maths classes and tests).
 * The detailed weekly slot cards are no longer shown here.
 */

import { batchNumbersFor, cleanClassBatch } from "@/lib/classBatches";
import { useStudentRecord } from "@/hooks/useStudentRecord";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { STANDARD_TIMETABLES, standardDocId, type StandardTimetableDoc } from "@/lib/standardTimetable";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StandardTimetable } from "@/components/timetable/standard-timetable";

const TimetablePage = () => {
  const { className, student, branchId, loading: recordLoading, unlinked } = useStudentRecord();
  const board = String(student?.board ?? "");
  // The student's batch, if their class is split into batches (Classes & Subjects; Class 10 always).
  const { data: classRecords } = useFirestoreCollection<{ id: string; name?: string; classNumber?: string; board?: string; mode?: string; batchNo?: string }>("classes", branchId || null);
  const mine = cleanClassBatch((student as { classBatch?: string } | null)?.classBatch);
  const batch = mine && batchNumbersFor(classRecords, className, board).includes(mine) ? mine : "";

  // Only to tell "nothing published yet" apart from "still loading" — the chart reads its own data.
  const { data: charts, loading: chartsLoading } = useFirestoreCollection<StandardTimetableDoc>(STANDARD_TIMETABLES, branchId || null);
  const hasChart = !!className && !!branchId
    && (charts.find(d => d.id === standardDocId(branchId, className, board))?.rows ?? []).length > 0;

  const busy = recordLoading || (!!branchId && chartsLoading);

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-bold">Class Timetable</h1>
        <p className="text-muted-foreground">
          {className ? `Your schedule for Class ${className}.` : "Your weekly schedule."}
        </p>
      </div>

      {busy ? (
        <Skeleton className="h-96 w-full" />
      ) : unlinked ? (
        <Card><CardContent className="pt-6">
          <p className="text-muted-foreground">
            Your login is not linked to a student record yet. Please contact the academy office.
          </p>
        </CardContent></Card>
      ) : className && branchId ? (
        <>
          {/* The standard Day | Time | Subject chart for the student's class and board */}
          <StandardTimetable classNumber={className} board={board} branchId={branchId} />

          {/* The student's own batch timetable (Class 10: Science & Maths classes and tests) */}
          {batch && <StandardTimetable classNumber={className} board={board} branchId={branchId} batch={batch} />}

          {!hasChart && !batch && (
            <Card><CardContent className="pt-6">
              <p className="text-muted-foreground">No timetable has been published for your class yet.</p>
            </CardContent></Card>
          )}
        </>
      ) : (
        <Card><CardContent className="pt-6">
          <p className="text-muted-foreground">No timetable has been published for your class yet.</p>
        </CardContent></Card>
      )}
    </div>
  );
};

export default TimetablePage;
