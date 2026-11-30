"use client";

/**
 * Printable work-done + student-performance report for one teacher, for a
 * month or a whole year. "Download PDF" opens the browser's print dialog
 * (Save as PDF) — the same way every other report in the portal is exported.
 *
 * Student performance is attributed through the teacher's own work log: a mark
 * counts toward the teacher when they logged work for that class, board and
 * subject in the same month the mark was recorded.
 */

import { useMemo } from "react";
import { Trophy, TrendingDown } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell, LabelList,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { classLabel, classNumberOf, teachingBoard } from "@/config/academics";
import { workTimeKey, workTimeLabel, type WorkLogDoc } from "@/lib/workLogs";
import { DownloadPdfButton, ReportFooter, ReportLetterhead, StatTile, reportPrintCss, GOLD, NAVY, TEAL } from "@/components/work-done/report-letterhead";

export interface MarkDoc {
  id: string;
  studentId: string;
  studentName?: string;
  subject: string;
  marksObtained: number;
  maxMarks: number;
  date: string;
  status?: string;
  class?: string;
}

export interface StudentDoc {
  id: string;
  name: string;
  class?: string;
  board?: string;
}

interface Props {
  teacher: { id: string; name: string };
  period: "monthly" | "yearly";
  month: number; // 1-12
  year: number;
  logs: WorkLogDoc[];      // every work log in the branch
  marks: MarkDoc[];        // every mark in the branch
  students: StudentDoc[];  // every student in the branch
  branchName?: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const PRINT_ID = "teacher-report-print";
const PASS_PCT = 40;

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
const pctColor = (p: number) => (p >= 75 ? "#059669" : p >= 50 ? "#0D7C8F" : p >= PASS_PCT ? "#E8A020" : "#DC2626");

function formatDate(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

/** A4 print: only the report, brand colours kept. */
const PRINT_CSS = reportPrintCss(PRINT_ID, "portrait");

export function TeacherReport({ teacher, period, month, year, logs, marks, students, branchName }: Props) {
  const prefix = period === "monthly" ? `${year}-${String(month).padStart(2, "0")}` : `${year}-`;
  const periodLabel = period === "monthly" ? `${MONTHS_LONG[month - 1]} ${year}` : `Year ${year}`;

  const studentById = useMemo(() => new Map(students.map(s => [s.id, s])), [students]);

  const myLogs = useMemo(
    () => logs.filter(l => l.staffId === teacher.id && l.date?.startsWith(prefix)).sort((a, b) => a.date.localeCompare(b.date) || workTimeKey(a).localeCompare(workTimeKey(b))),
    [logs, teacher.id, prefix],
  );

  // "YYYY-MM|class|board|subject" for everything the teacher taught in the period.
  const taught = useMemo(
    () => new Set(myLogs.map(l => `${l.date.slice(0, 7)}|${l.classNumber}|${teachingBoard(l.classNumber, l.board)}|${l.subject}`.toLowerCase())),
    [myLogs],
  );

  // Marks that count toward this teacher, as percentages.
  const scored = useMemo(() => {
    return marks.flatMap(m => {
      if (!m.date?.startsWith(prefix) || m.status === "Absent") return [];
      const max = Number(m.maxMarks), got = Number(m.marksObtained);
      if (!max || Number.isNaN(got)) return [];
      const student = studentById.get(m.studentId);
      const classNumber = classNumberOf(m.class ?? student?.class);
      const board = teachingBoard(classNumber, student?.board);
      const key = `${m.date.slice(0, 7)}|${classNumber}|${board}|${m.subject}`.toLowerCase();
      if (!taught.has(key)) return [];
      return [{
        monthIdx: Number(m.date.slice(5, 7)) - 1,
        studentId: m.studentId,
        studentName: student?.name ?? m.studentName ?? "—",
        classNumber, board, subject: m.subject,
        pct: (got / max) * 100,
      }];
    });
  }, [marks, prefix, studentById, taught]);

  const overallAvg = avg(scored.map(s => s.pct));
  const daysWorked = new Set(myLogs.map(l => l.date)).size;
  const classesCovered = new Set(myLogs.map(l => `${l.classNumber}|${teachingBoard(l.classNumber, l.board)}`)).size;

  // ── Yearly: per-month rows ────────────────────────────────────────────────
  const monthRows = useMemo(() => MONTHS.map((label, i) => {
    const mk = `${year}-${String(i + 1).padStart(2, "0")}`;
    const ml = myLogs.filter(l => l.date.startsWith(mk));
    const ms = scored.filter(s => s.monthIdx === i);
    return {
      label,
      entries: ml.length,
      days: new Set(ml.map(l => l.date)).size,
      classes: [...new Set(ml.map(l => `${classLabel(l.classNumber)} ${teachingBoard(l.classNumber, l.board)}`))].join(", "),
      tests: ms.length,
      students: new Set(ms.map(s => s.studentId)).size,
      avgPct: ms.length ? avg(ms.map(s => s.pct)) : null,
    };
  }), [myLogs, scored, year]);

  const scoredMonths = monthRows.filter(r => r.avgPct !== null);
  const bestMonth = scoredMonths.reduce<typeof monthRows[number] | null>((b, r) => (!b || r.avgPct! > b.avgPct! ? r : b), null);
  const weakMonth = scoredMonths.reduce<typeof monthRows[number] | null>((w, r) => (!w || r.avgPct! < w.avgPct! ? r : w), null);

  // ── Class · subject groups (both periods) ─────────────────────────────────
  const groupRows = useMemo(() => {
    const map = new Map<string, number[]>();
    scored.forEach(s => {
      const k = `${s.classNumber}|${s.board}|${s.subject}`;
      map.set(k, [...(map.get(k) ?? []), s.pct]);
    });
    return [...map.entries()]
      .map(([k, ps]) => {
        const [c, b, sub] = k.split("|");
        return { label: `${classLabel(c)} ${b} · ${sub}`, avgPct: avg(ps), tests: ps.length };
      })
      .sort((a, b) => b.avgPct - a.avgPct);
  }, [scored]);

  // ── Per-student (both periods) ────────────────────────────────────────────
  const studentRows = useMemo(() => {
    const map = new Map<string, { name: string; cls: string; subjects: Set<string>; ps: number[] }>();
    scored.forEach(s => {
      const r = map.get(s.studentId) ?? { name: s.studentName, cls: `${classLabel(s.classNumber)} ${s.board}`, subjects: new Set<string>(), ps: [] };
      r.subjects.add(s.subject);
      r.ps.push(s.pct);
      map.set(s.studentId, r);
    });
    return [...map.values()]
      .map(r => ({ ...r, subjects: [...r.subjects].join(", "), avgPct: avg(r.ps), tests: r.ps.length }))
      .sort((a, b) => b.avgPct - a.avgPct);
  }, [scored]);

  // ── Monthly: work grouped by class ────────────────────────────────────────
  const workGroups = useMemo(() => {
    const map = new Map<string, WorkLogDoc[]>();
    myLogs.forEach(l => {
      const k = `${l.classNumber}|${teachingBoard(l.classNumber, l.board)}`;
      map.set(k, [...(map.get(k) ?? []), l]);
    });
    return [...map.entries()].sort(([a], [b]) => Number(a.split("|")[0]) - Number(b.split("|")[0]));
  }, [myLogs]);

  const perfChartData = period === "yearly"
    ? monthRows.map(r => ({ name: r.label, value: r.avgPct ?? 0, hasData: r.avgPct !== null }))
    : groupRows.map(r => ({ name: r.label, value: r.avgPct, hasData: true }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print-hide">
        <p className="text-sm text-muted-foreground">
          Performance counts marks of students in the classes and subjects {teacher.name} logged work for, in the same month.
        </p>
        <DownloadPdfButton targetId={PRINT_ID}
          fileName={`work-done-${teacher.name.replace(/[^\p{L}\p{N}]+/gu, "-")}-${periodLabel.replace(/\s+/g, "-")}.pdf`} />
      </div>

      <div id={PRINT_ID} className="space-y-5 bg-white rounded-xl p-5 md:p-8 shadow-sm">
        <style>{PRINT_CSS}</style>

        {/* Letterhead: logo, centre contacts, title, details */}
        <ReportLetterhead
          title="Staff Work Done & Student Performance"
          subtitle={period === "yearly" ? "Annual Report" : "Monthly Report"}
          meta={[
            { label: "Teacher", value: teacher.name },
            { label: "Period", value: periodLabel },
            ...(branchName ? [{ label: "Centre", value: branchName }] : []),
            { label: "Report date", value: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) },
          ]}
        />

        {/* Summary */}
        <div className="report-block grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-3">
          {[
            { label: "Work entries", value: myLogs.length },
            { label: "Days worked", value: daysWorked },
            { label: "Classes covered", value: classesCovered },
            { label: "Avg student score", value: scored.length ? `${overallAvg}%` : "—" },
          ].map((t, i) => <StatTile key={t.label} label={t.label} value={t.value} accent={[NAVY, TEAL, GOLD, "#059669"][i]} />)}
        </div>

        {period === "yearly" && (bestMonth || weakMonth) && (
          <div className="report-block grid md:grid-cols-2 print:grid-cols-2 gap-3">
            {bestMonth && (
              <div className="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 p-3">
                <Trophy className="h-5 w-5 text-green-600" />
                <p className="text-sm text-green-900">
                  Best month: <span className="font-bold">{MONTHS_LONG[MONTHS.indexOf(bestMonth.label)]}</span> — students averaged {bestMonth.avgPct}%
                </p>
              </div>
            )}
            {weakMonth && weakMonth !== bestMonth && (
              <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <TrendingDown className="h-5 w-5 text-amber-600" />
                <p className="text-sm text-amber-900">
                  Needs attention: <span className="font-bold">{MONTHS_LONG[MONTHS.indexOf(weakMonth.label)]}</span> — students averaged {weakMonth.avgPct}%
                </p>
              </div>
            )}
          </div>
        )}

        {/* Performance chart */}
        <Card className="report-block border shadow-none">
          <CardHeader className="pb-2 pdf-keep-next">
            <CardTitle className="text-base font-bold text-[#1E2A4A]">
              Student Performance {period === "yearly" ? "by Month" : "by Class & Subject"} (average %)
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {scored.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                No marks recorded for {teacher.name}&apos;s classes and subjects in this period.
              </p>
            ) : (
              <BarChart width={Math.max(640, perfChartData.length * 70)} height={280} data={perfChartData} margin={{ top: 20, right: 10, left: 0, bottom: period === "yearly" ? 5 : 60 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#6B7280" }} interval={0}
                  angle={period === "yearly" ? 0 : -25} textAnchor={period === "yearly" ? "middle" : "end"} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#6B7280" }} unit="%" />
                <Tooltip formatter={(v: number) => [`${v}%`, "Average"]} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={48}>
                  {perfChartData.map((d, i) => <Cell key={i} fill={d.hasData ? pctColor(d.value) : "#E2E8F0"} />)}
                  <LabelList dataKey="value" position="top" formatter={(v: number) => (v ? `${v}%` : "")} style={{ fontSize: 10, fill: "#1E2A4A" }} />
                </Bar>
              </BarChart>
            )}
            <div className="flex flex-wrap gap-3 mt-2 text-[11px] text-muted-foreground">
              {[["#059669", "75%+"], ["#0D7C8F", "50–74%"], ["#E8A020", "40–49%"], ["#DC2626", "below 40%"]].map(([c, l]) => (
                <span key={l} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{l}</span>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Yearly: work-done per month chart + table */}
        {period === "yearly" && (
          <Card className="report-block border shadow-none">
            <CardHeader className="pb-2 pdf-keep-next">
              <CardTitle className="text-base font-bold text-[#1E2A4A]">Work Done by Month</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto space-y-4">
              <BarChart width={640} height={220} data={monthRows} margin={{ top: 20, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#6B7280" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#6B7280" }} />
                <Tooltip />
                <Bar dataKey="days" name="Days worked" fill="#1E2A4A" radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={40}>
                  <LabelList dataKey="days" position="top" formatter={(v: number) => (v ? v : "")} style={{ fontSize: 10 }} />
                </Bar>
              </BarChart>
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">Days</TableHead>
                    <TableHead className="text-right">Entries</TableHead>
                    <TableHead>Classes</TableHead>
                    <TableHead className="text-right">Marks counted</TableHead>
                    <TableHead className="text-right">Students</TableHead>
                    <TableHead className="text-right">Avg %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {monthRows.map(r => (
                    <TableRow key={r.label} className={r === bestMonth ? "bg-green-50" : ""}>
                      <TableCell className="font-medium">{r.label}</TableCell>
                      <TableCell className="text-right">{r.days || "—"}</TableCell>
                      <TableCell className="text-right">{r.entries || "—"}</TableCell>
                      <TableCell className="text-xs">{r.classes || "—"}</TableCell>
                      <TableCell className="text-right">{r.tests || "—"}</TableCell>
                      <TableCell className="text-right">{r.students || "—"}</TableCell>
                      <TableCell className="text-right font-bold" style={{ color: r.avgPct !== null ? pctColor(r.avgPct) : undefined }}>
                        {r.avgPct !== null ? `${r.avgPct}%` : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Class · subject performance */}
        {groupRows.length > 0 && (
          <Card className="report-block border shadow-none">
            <CardHeader className="pb-2 pdf-keep-next">
              <CardTitle className="text-base font-bold text-[#1E2A4A]">Performance by Class &amp; Subject</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead>Class · Subject</TableHead>
                    <TableHead className="text-right">Marks counted</TableHead>
                    <TableHead className="text-right">Avg %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groupRows.map(r => (
                    <TableRow key={r.label}>
                      <TableCell className="font-medium">{r.label}</TableCell>
                      <TableCell className="text-right">{r.tests}</TableCell>
                      <TableCell className="text-right font-bold" style={{ color: pctColor(r.avgPct) }}>{r.avgPct}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Students */}
        {studentRows.length > 0 && (
          <Card className="report-block border shadow-none">
            <CardHeader className="pb-2 pdf-keep-next">
              <CardTitle className="text-base font-bold text-[#1E2A4A]">Student Performance</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="w-10">#</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Subjects</TableHead>
                    <TableHead className="text-right">Tests</TableHead>
                    <TableHead className="text-right">Avg %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {studentRows.map((r, i) => (
                    <TableRow key={`${r.name}-${i}`}>
                      <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="text-xs">{r.cls}</TableCell>
                      <TableCell className="text-xs">{r.subjects}</TableCell>
                      <TableCell className="text-right">{r.tests}</TableCell>
                      <TableCell className="text-right">
                        <span className="font-bold" style={{ color: pctColor(r.avgPct) }}>{r.avgPct}%</span>
                        {r.avgPct < PASS_PCT && <Badge variant="outline" className="ml-2 text-[9px] border-red-300 text-red-600">Weak</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Monthly: full work log by class */}
        {period === "monthly" && (
          <Card className="pdf-section border shadow-none">
            <CardHeader className="pb-2 pdf-keep-next">
              <CardTitle className="text-base font-bold text-[#1E2A4A]">Work Done — {periodLabel}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 overflow-x-auto">
              {workGroups.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">No work recorded in this month.</p>
              ) : workGroups.map(([k, entries]) => {
                const [c, b] = k.split("|");
                return (
                  <div key={k} className="report-block">
                    <p className="pdf-keep-next font-semibold text-sm text-[#1E2A4A] mb-1">{classLabel(c)} · {b} <span className="text-muted-foreground font-normal">({entries.length})</span></p>
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead className="w-[90px]">Date</TableHead>
                          <TableHead className="w-[130px]">Subject</TableHead>
                          <TableHead>Work Done</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {entries.map(l => (
                          <TableRow key={l.id}>
                            <TableCell className="text-xs whitespace-nowrap">
                              {formatDate(l.date)}
                              {workTimeLabel(l) && <span className="block text-[10px] text-muted-foreground">{workTimeLabel(l)}</span>}
                            </TableCell>
                            <TableCell className="text-xs">{l.subject}</TableCell>
                            <TableCell className="text-xs whitespace-pre-wrap">{l.description}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        <ReportFooter />
      </div>
    </div>
  );
}
