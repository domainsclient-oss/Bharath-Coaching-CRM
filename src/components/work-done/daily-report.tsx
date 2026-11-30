"use client";

/**
 * Printable one-day work-done report — for one teacher or for every teacher.
 * "Download PDF" opens the browser's print dialog (Save as PDF), the same way
 * the monthly / yearly report is exported.
 */

import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { classLabel, teachingBoard } from "@/config/academics";
import { workTimeKey, workTimeLabel, type WorkLogDoc } from "@/lib/workLogs";
import { DownloadPdfButton, ReportFooter, ReportLetterhead, ReportSection, StatTile, reportPrintCss, GOLD, NAVY, TEAL } from "@/components/work-done/report-letterhead";

interface Props {
  /** YYYY-MM-DD */
  date: string;
  /** One teacher, or null for every teacher. */
  teacher: { id: string; name: string } | null;
  /** Teachers listed in the all-teachers report (to show who logged nothing). */
  teachers: { id: string; name: string }[];
  logs: WorkLogDoc[];
}

const PRINT_ID = "daily-work-report-print";
const PRINT_CSS = reportPrintCss(PRINT_ID, "portrait");

const longDate = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  // "Wednesday, 25 November 2026"
  return `${dt.toLocaleDateString("en-IN", { weekday: "long" })}, ${dt.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}`;
};

/** Minutes between "HH:MM" start and end; 0 when either is missing. */
const minutesOf = (l: WorkLogDoc) => {
  if (!l.startTime || !l.endTime) return 0;
  const [sh, sm] = l.startTime.split(":").map(Number);
  const [eh, em] = l.endTime.split(":").map(Number);
  const m = eh * 60 + em - (sh * 60 + sm);
  return m > 0 ? m : 0;
};
const hoursText = (mins: number) => {
  if (!mins) return "—";
  const h = Math.floor(mins / 60), m = mins % 60;
  return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
};

export function DailyWorkReport({ date, teacher, teachers, logs }: Props) {

  const dayLogs = useMemo(
    () => logs
      .filter(l => l.date === date && (!teacher || l.staffId === teacher.id))
      .sort((a, b) => (a.staffName ?? "").localeCompare(b.staffName ?? "") || workTimeKey(a).localeCompare(workTimeKey(b))),
    [logs, date, teacher],
  );

  // Teacher → their entries, in name order.
  const byTeacher = useMemo(() => {
    const map = new Map<string, { name: string; entries: WorkLogDoc[] }>();
    dayLogs.forEach(l => {
      const r = map.get(l.staffId) ?? { name: l.staffName || teachers.find(t => t.id === l.staffId)?.name || "—", entries: [] };
      r.entries.push(l);
      map.set(l.staffId, r);
    });
    return [...map.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  }, [dayLogs, teachers]);

  const notLogged = useMemo(
    () => (teacher ? [] : teachers.filter(t => !byTeacher.some(([id]) => id === t.id)).map(t => t.name)),
    [teacher, teachers, byTeacher],
  );

  const totalMins = dayLogs.reduce((s, l) => s + minutesOf(l), 0);
  const classes = new Set(dayLogs.map(l => `${l.classNumber}|${teachingBoard(l.classNumber, l.board)}`)).size;
  const title = teacher ? teacher.name : "All Teachers";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print-hide">
        <p className="text-sm text-muted-foreground">
          Work done on {longDate(date)} — {teacher ? teacher.name : "every teacher"}.
        </p>
        <DownloadPdfButton targetId={PRINT_ID} disabled={dayLogs.length === 0 && !notLogged.length}
          fileName={`work-done-${date}-${title.replace(/[^\p{L}\p{N}]+/gu, "-")}.pdf`} />
      </div>

      <div id={PRINT_ID} className="space-y-5 bg-white rounded-xl p-5 md:p-8 shadow-sm">
        <style>{PRINT_CSS}</style>

        {/* Letterhead: logo, centre contacts, title, details */}
        <ReportLetterhead
          title="Daily Work Done Report"
          subtitle={teacher ? "Teacher Report" : "All Teachers"}
          meta={[
            { label: "Teacher", value: title },
            { label: "Date", value: longDate(date) },
            { label: "Report date", value: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) },
          ]}
        />

        {/* Summary */}
        <div className="report-block grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-3">
          {[
            { label: "Work entries", value: dayLogs.length },
            { label: teacher ? "Classes taught" : "Teachers logged", value: teacher ? classes : `${byTeacher.length}${teachers.length ? ` / ${teachers.length}` : ""}` },
            { label: teacher ? "Subjects" : "Classes covered", value: teacher ? new Set(dayLogs.map(l => l.subject)).size : classes },
            { label: "Teaching time", value: hoursText(totalMins) },
          ].map((t, i) => <StatTile key={t.label} label={t.label} value={t.value} accent={[NAVY, TEAL, GOLD, "#059669"][i]} />)}
        </div>

        {dayLogs.length === 0 ? (
          <p className="report-block text-center text-sm text-muted-foreground py-6">
            No work was recorded {teacher ? `by ${teacher.name} ` : ""}on {longDate(date)}.
          </p>
        ) : (
          byTeacher.map(([id, r]) => (
            <div key={id} className="space-y-2">
              <ReportSection
                title={teacher ? "Work Done" : r.name}
                right={`${r.entries.length} ${r.entries.length === 1 ? "entry" : "entries"} · ${hoursText(r.entries.reduce((s, l) => s + minutesOf(l), 0))}`}
              />
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="w-10">#</TableHead>
                      <TableHead className="w-[130px]">Time</TableHead>
                      <TableHead className="w-[150px]">Class</TableHead>
                      <TableHead className="w-[110px]">Subject</TableHead>
                      <TableHead>Work Done</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.entries.map((l, i) => (
                      <TableRow key={l.id} className="align-top">
                        <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap">{workTimeLabel(l) || "—"}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap font-medium">
                          {classLabel(l.classNumber)} · {teachingBoard(l.classNumber, l.board)}
                        </TableCell>
                        <TableCell><Badge variant="secondary" className="text-[10px]">{l.subject}</Badge></TableCell>
                        <TableCell className="text-sm whitespace-pre-wrap break-words">{l.description}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ))
        )}

        {notLogged.length > 0 && (
          <div className="report-block rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="font-semibold">No work entry on this day:</span> {notLogged.join(", ")}
          </div>
        )}

        <ReportFooter />
      </div>
    </div>
  );
}
