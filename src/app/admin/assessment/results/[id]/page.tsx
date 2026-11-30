'use client';

/**
 * Results of one online exam: every submitted result ranked, the mark
 * distribution, students of the class who did not attempt it, a per-student
 * answer review, and CSV export.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, Eye, Loader2, FileText, Save } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { updateDocument } from '@/services/firestoreService';
import { toast } from '@/hooks/use-toast';
import { openAnswerSheet, sheetMarks } from '@/lib/onlineExam';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { SharedHeader } from '@/components/layout/shared-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useBranch } from '@/context/BranchContext';
import { useFirestoreCollection } from '@/hooks/useFirestoreCollection';
import { classNumberOf } from '@/config/academics';
import { exportToCSV } from '@/lib/exportToCSV';
import {
  ONLINE_EXAMS, TEST_RESULTS, answerText,
  type ExamQuestion, type OnlineExamDoc, type TestResultDoc,
} from '@/lib/onlineExam';

const BANDS = ['0-20', '21-40', '41-60', '61-80', '81-100'];

export default function ExamResultsPage() {
  const examId = useParams().id as string;
  const { currentBranch } = useBranch();

  const { data: exams, loading: examsLoading } = useFirestoreCollection<OnlineExamDoc>(ONLINE_EXAMS, currentBranch);
  const { data: results, loading: resultsLoading } = useFirestoreCollection<TestResultDoc>(
    TEST_RESULTS, currentBranch, { conditions: [{ field: 'examId', operator: '==', value: examId }], orderByField: 'submittedAt' });
  const { data: students } = useFirestoreCollection<{ id: string; name: string; class?: string; status?: string; rollNo?: string }>('students', currentBranch);
  const { data: questionDocs } = useFirestoreCollection<ExamQuestion>('questions', currentBranch);

  const exam = exams.find(e => e.id === examId) ?? null;
  const questionById = useMemo(() => new Map(questionDocs.map(q => [q.id, q])), [questionDocs]);
  const [viewing, setViewing] = useState<TestResultDoc | null>(null);

  // Highest score first; equal scores share a rank.
  const ranked = useMemo(() => {
    const sorted = [...results].sort((a, b) => b.score - a.score || a.studentName.localeCompare(b.studentName));
    let rank = 0, prev: number | null = null;
    return sorted.map((r, i) => {
      if (r.score !== prev) { rank = i + 1; prev = r.score; }
      return { ...r, rank };
    });
  }, [results]);

  const distribution = useMemo(() => {
    const d = BANDS.map(range => ({ range, students: 0 }));
    results.forEach(r => d[Math.min(4, Math.max(0, Math.ceil(r.percentage / 20) - 1))].students++);
    return d;
  }, [results]);

  // Active students of the exam's class with no result.
  const notAttempted = useMemo(() => {
    if (!exam) return [];
    const done = new Set(results.map(r => r.studentId));
    const cls = classNumberOf(exam.class);
    return students
      .filter(s => (s.status ?? 'Active') === 'Active' && (!cls || classNumberOf(s.class) === cls) && !done.has(s.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [exam, students, results]);

  const average = results.length ? Math.round(results.reduce((s, r) => s + r.percentage, 0) / results.length * 10) / 10 : 0;
  const highest = results.reduce((m, r) => Math.max(m, r.score), 0);

  const handleExport = () => {
    exportToCSV(
      ['Rank', 'Student Name', 'Class', 'Score', 'Total Marks', 'Percentage', 'Correct', 'Wrong', 'Skipped', 'Submitted', 'Auto-submitted'],
      ranked.map(r => [r.rank, r.studentName, r.className ? `Class ${r.className}` : '', r.score, r.totalMarks, `${r.percentage}%`,
        r.correct, r.wrong, r.skipped, new Date(r.submittedAt).toLocaleString('en-IN'), r.autoSubmitted ? 'Yes' : 'No']),
      `${(exam?.title ?? 'exam').replace(/[^\w-]+/g, '-')}-results`,
    );
  };

  const back = (
    <Link href="/admin/assessment/create" className="flex items-center text-sm text-muted-foreground hover:text-primary">
      <ArrowLeft className="mr-2 h-4 w-4" /> Back to Online Exams
    </Link>
  );

  if (examsLoading) {
    return <div className="flex flex-col min-h-screen bg-[#F5F7FA]"><SharedHeader title="Exam Results" />
      <main className="p-8 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></main></div>;
  }
  if (!exam) {
    return <div className="flex flex-col min-h-screen bg-[#F5F7FA]"><SharedHeader title="Exam Results" />
      <main className="p-4 md:p-6 lg:p-8 space-y-4">{back}<p className="text-muted-foreground">Exam not found.</p></main></div>;
  }

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <SharedHeader title="Exam Results" />
      <main className="p-4 md:p-6 lg:p-8 space-y-6">
        {back}

        <Card className="border-none shadow-sm">
          <CardHeader className="flex flex-row items-start justify-between gap-3 flex-wrap">
            <div>
              <CardTitle>{exam.title} — Results</CardTitle>
              <CardDescription>
                {exam.class ? `Class ${classNumberOf(exam.class) || exam.class} · ` : ''}{exam.subject} · {exam.questionIds?.length ?? 0} questions · {exam.totalMarks ?? '—'} marks
              </CardDescription>
            </div>
            <Button onClick={handleExport} variant="outline" disabled={ranked.length === 0}><Download className="mr-2 h-4 w-4" /> Export CSV</Button>
          </CardHeader>
          <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              ['Submitted', results.length],
              ['Not attempted', notAttempted.length],
              ['Average', `${average}%`],
              ['Highest score', results.length ? `${highest} / ${results[0]?.totalMarks ?? exam.totalMarks ?? ''}` : '—'],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg bg-slate-50 p-4">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-xl font-bold text-[#1E2A4A]">{value}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Mark Distribution (%)</CardTitle></CardHeader>
          <CardContent className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={distribution}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="range" tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
                <Tooltip formatter={(v: number) => [v, 'Students']} />
                <Bar dataKey="students" fill="#0D7C8F" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader><CardTitle className="text-base">Student Results</CardTitle></CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Rank</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Percentage</TableHead>
                  <TableHead>Correct</TableHead>
                  <TableHead>Wrong</TableHead>
                  <TableHead>Skipped</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead className="text-right">Answers</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resultsLoading ? (
                  <TableRow><TableCell colSpan={9} className="h-24 text-center"><Loader2 className="h-5 w-5 animate-spin mx-auto text-muted-foreground" /></TableCell></TableRow>
                ) : ranked.length === 0 ? (
                  <TableRow><TableCell colSpan={9} className="h-24 text-center text-sm text-muted-foreground">No student has submitted this exam yet.</TableCell></TableRow>
                ) : ranked.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="font-bold">{r.rank}</TableCell>
                    <TableCell className="font-medium">{r.studentName || '—'}</TableCell>
                    <TableCell>
                      {r.answerSheet ? (
                        <SheetMarkInput result={r} />
                      ) : <>{r.score} / {r.totalMarks}</>}
                    </TableCell>
                    <TableCell>{r.needsMarking ? <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 text-[10px]">To mark</Badge> : `${r.percentage}%`}</TableCell>
                    <TableCell className="text-green-600">{r.correct}</TableCell>
                    <TableCell className="text-red-600">{r.wrong}</TableCell>
                    <TableCell className="text-slate-500">{r.skipped}</TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(r.submittedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      {r.autoSubmitted && <Badge variant="outline" className="ml-1 text-[10px]">Time up</Badge>}
                    </TableCell>
                    <TableCell className="text-right">
                      {r.answerSheet ? (
                        <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" title="Open the uploaded answer sheet"
                          onClick={() => openAnswerSheet(r).catch(err => toast({ title: 'Could not open', description: err?.message, variant: 'destructive' }))}>
                          <FileText className="h-3.5 w-3.5" /> Answer sheet
                        </Button>
                      ) : (
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="View answers" onClick={() => setViewing(r)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>

        {notAttempted.length > 0 && (
          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">Not Attempted ({notAttempted.length})</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {notAttempted.map(s => (
                <Badge key={s.id} variant="outline" className="text-red-600 border-red-200 bg-red-50">{s.name}</Badge>
              ))}
            </CardContent>
          </Card>
        )}
      </main>

      {/* One student's answers */}
      <Dialog open={!!viewing} onOpenChange={o => { if (!o) setViewing(null); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {viewing && (
            <>
              <DialogHeader>
                <DialogTitle>{viewing.studentName} — {viewing.score} / {viewing.totalMarks} ({viewing.percentage}%)</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                {viewing.questions.map((r, i) => {
                  const q = questionById.get(r.questionId);
                  return (
                    <div key={r.questionId} className={`rounded-md border-l-4 p-3 bg-slate-50 ${r.correct ? 'border-l-green-500' : r.skipped ? 'border-l-slate-300' : 'border-l-red-500'}`}>
                      <div className="flex justify-between gap-3">
                        <p className="font-medium text-sm">Q{i + 1}. {q?.question ?? 'Question no longer in the bank'}</p>
                        <span className="text-xs font-semibold whitespace-nowrap">{r.marksAwarded} / {r.maxMarks}</span>
                      </div>
                      <p className="text-xs mt-1"><span className="text-muted-foreground">Answer: </span>{r.skipped ? 'Not answered' : q ? answerText(q, r.answer) : r.answer}</p>
                      {!r.correct && q && <p className="text-xs"><span className="text-muted-foreground">Correct: </span>{answerText(q, q.correctAnswer)}</p>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Marks for an uploaded answer sheet: type the score, save. */
function SheetMarkInput({ result }: { result: TestResultDoc }) {
  const [value, setValue] = useState(result.needsMarking ? "" : String(result.score));
  const [saving, setSaving] = useState(false);
  const total = Number(result.totalMarks) || 0;
  const save = async () => {
    const n = Number(value);
    if (value.trim() === "" || !Number.isFinite(n) || n < 0 || (total && n > total)) {
      toast({ title: "Check the marks", description: `Enter 0 to ${total || "the total"}.`, variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await updateDocument(TEST_RESULTS, result.id, sheetMarks(n, total));
      toast({ title: "Marks saved", description: `${result.studentName}: ${n} / ${total}` });
    } catch {
      toast({ title: "Could not save", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex items-center gap-1">
      <Input type="number" min={0} max={total || undefined} className="h-8 w-16 text-sm" value={value}
        onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === "Enter") save(); }} />
      <span className="text-xs text-muted-foreground">/ {total}</span>
      <Button size="icon" variant="ghost" className="h-7 w-7" title="Save marks" disabled={saving} onClick={save}>
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
      </Button>
    </div>
  );
}
