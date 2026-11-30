"use client";

/** Subject-wise and Staff-wise tables for Academics → Monthly Report. */

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Users } from "lucide-react";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { StaffRow, SubjectRow } from "@/lib/performanceReport";

const pctColor = (p: number) =>
  p >= 75 ? "text-emerald-700" : p >= 50 ? "text-[#0D7C8F]" : p >= 35 ? "text-amber-600" : "text-red-600";

function Loading() {
  return <div className="p-6 space-y-3">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
}

const classLabel = (cn: string, board: string) => `${cn ? `Class ${cn}` : "—"}${board ? ` · ${board}` : ""}`;

export function SubjectPerformanceTable({ rows, loading }: { rows: SubjectRow[]; loading: boolean }) {
  return (
    <Card className="border-none shadow-sm overflow-hidden">
      <CardHeader className="bg-slate-50 border-b py-3 px-6">
        <CardTitle className="text-base">Subject Performance — {loading ? "…" : rows.length}</CardTitle>
      </CardHeader>
      <div className="overflow-x-auto">
        {loading ? <Loading /> : (
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead>Class</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead className="text-center">Students</TableHead>
                <TableHead className="text-center">Average</TableHead>
                <TableHead>Highest</TableHead>
                <TableHead>Lowest</TableHead>
                <TableHead className="text-center">Pass %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length ? rows.map(r => (
                <TableRow key={r.key} className="hover:bg-slate-50/50">
                  <TableCell className="whitespace-nowrap">{classLabel(r.classNumber, r.board)}</TableCell>
                  <TableCell className="font-semibold text-[#1E2A4A]">{r.subject}</TableCell>
                  <TableCell className="text-center">{r.students}</TableCell>
                  <TableCell className={cn("text-center font-bold", pctColor(r.avgPct))}>{r.avgPct}%</TableCell>
                  <TableCell className="text-xs"><span className="font-semibold">{r.highest.pct}%</span> <span className="text-muted-foreground">{r.highest.name}</span></TableCell>
                  <TableCell className="text-xs"><span className="font-semibold">{r.lowest.pct}%</span> <span className="text-muted-foreground">{r.lowest.name}</span></TableCell>
                  <TableCell className="text-center">
                    <span className={cn("font-semibold", pctColor(r.passPct))}>{r.passPct}%</span>
                    <span className="block text-[10px] text-muted-foreground">{r.passed}/{r.students}</span>
                  </TableCell>
                </TableRow>
              )) : (
                <TableRow><TableCell colSpan={7} className="h-32 text-center text-muted-foreground">No marks recorded for the selected filters.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </div>
    </Card>
  );
}

export function StaffPerformanceTable({ rows, loading, emptyText }: { rows: StaffRow[]; loading: boolean; emptyText?: string }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <Card className="border-none shadow-sm overflow-hidden">
      <CardHeader className="bg-slate-50 border-b py-3 px-6">
        <CardTitle className="text-base">Staff Performance — {loading ? "…" : rows.length}</CardTitle>
        <p className="text-xs text-muted-foreground">
          Teachers are linked to classes and subjects by the Class Timetable. Results are their students&apos; marks in those subjects.
        </p>
      </CardHeader>
      <div className="overflow-x-auto">
        {loading ? <Loading /> : (
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className="min-w-[180px]">Teacher</TableHead>
                <TableHead>Subjects &amp; Classes</TableHead>
                <TableHead className="text-center">Students</TableHead>
                <TableHead className="text-center">Average</TableHead>
                <TableHead className="text-center">Pass %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length ? rows.map(t => {
                const isOpen = open.has(t.teacherId);
                return (
                  <Fragment key={t.teacherId}>
                    <TableRow className="hover:bg-slate-50/50 cursor-pointer" onClick={() => toggle(t.teacherId)}>
                      <TableCell className="font-semibold text-[#1E2A4A]">
                        <span className="inline-flex items-center gap-1.5">
                          {isOpen ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
                          {t.teacherName}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {t.groups.map(g => (
                            <Badge key={`${g.classNumber}${g.board}${g.subject}`} variant="secondary" className="text-[10px] font-normal">
                              {g.subject} · {g.classNumber ? `C${g.classNumber}` : "—"}{g.board ? ` ${g.board}` : ""}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">{t.students || "—"}</TableCell>
                      <TableCell className={cn("text-center font-bold", t.avgPct !== null && pctColor(t.avgPct))}>
                        {t.avgPct !== null ? `${t.avgPct}%` : <span className="text-xs font-normal text-muted-foreground">No marks</span>}
                      </TableCell>
                      <TableCell className={cn("text-center font-semibold", t.passPct !== null && pctColor(t.passPct))}>
                        {t.passPct !== null ? `${t.passPct}%` : "—"}
                      </TableCell>
                    </TableRow>
                    {isOpen && t.groups.map(g => (
                      <TableRow key={`${t.teacherId}-${g.classNumber}-${g.board}-${g.subject}`} className="bg-slate-50/60 text-xs">
                        <TableCell className="pl-10 text-muted-foreground">
                          {g.sharedWith.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-amber-700" title={`Also taught by ${g.sharedWith.join(", ")}`}>
                              <Users className="h-3 w-3" /> Shared
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {g.subject} — {classLabel(g.classNumber, g.board)}
                          {/* Why it's empty: no marks under this subject name for this class this period. */}
                          {!g.row && (
                            <span className="block text-[11px] text-amber-700">
                              {g.marksFor && g.marksFor.length > 0
                                ? <>No marks under &ldquo;{g.subject}&rdquo; — this class has marks for: {g.marksFor.join(", ")}. Use the same subject name on the timetable and in the exam.</>
                                : <>No marks entered for this class in this period{" "}(or for the selected exam).</>}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">{g.row?.students ?? "—"}</TableCell>
                        <TableCell className={cn("text-center font-semibold", g.row && pctColor(g.row.avgPct))}>{g.row ? `${g.row.avgPct}%` : "No marks"}</TableCell>
                        <TableCell className="text-center">{g.row ? `${g.row.passPct}%` : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </Fragment>
                );
              }) : (
                <TableRow><TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                  {emptyText ?? "No teachers found. Set a Faculty on each period in Academics → Class Timetable → Standard Timetable (Edit)."}
                </TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </div>
    </Card>
  );
}
