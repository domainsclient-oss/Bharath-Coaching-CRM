'use client';

/** A student's own result for one online exam, with a question-by-question review. */

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { getDocument } from '@/services/firestoreService';
import { useStudentRecord } from '@/hooks/useStudentRecord';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { ArrowLeft, CheckCircle, MinusCircle, Target, XCircle } from 'lucide-react';
import {
  ONLINE_EXAMS, TEST_RESULTS, answerText, attemptId,
  type ExamQuestion, type OnlineExamDoc, type TestResultDoc,
} from '@/lib/onlineExam';

export default function TestResultPage() {
  const router = useRouter();
  const examId = useParams().id as string;
  const { studentId, loading: recordLoading } = useStudentRecord();
  const [result, setResult] = useState<TestResultDoc | null>(null);
  const [exam, setExam] = useState<OnlineExamDoc | null>(null);
  const [questions, setQuestions] = useState<Record<string, ExamQuestion>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (recordLoading || !studentId) return;
    (async () => {
      try {
        const snap = await getDoc(doc(db, TEST_RESULTS, attemptId(examId, studentId))).catch(() => null);
        if (!snap?.exists()) { setLoading(false); return; }
        const r = { id: snap.id, ...snap.data() } as TestResultDoc;
        const e = await getDocument<OnlineExamDoc>(ONLINE_EXAMS, examId).catch(() => null);
        const qs = await Promise.all(r.questions.map(x => getDocument<ExamQuestion>('questions', x.questionId).catch(() => null)));
        setResult(r);
        setExam(e);
        setQuestions(Object.fromEntries(qs.filter(Boolean).map(q => [q!.id, q!])));
      } finally {
        setLoading(false);
      }
    })();
  }, [recordLoading, studentId, examId]);

  if (loading || recordLoading) return <div className="container mx-auto p-4"><Skeleton className="h-[60vh] w-full" /></div>;

  if (!result) {
    return (
      <div className="container mx-auto p-4 space-y-4">
        <Button variant="ghost" onClick={() => router.push('/student/tests')}><ArrowLeft className="mr-2 h-4 w-4" />Back to Tests</Button>
        <p className="text-muted-foreground">You haven&apos;t submitted this test yet.</p>
      </div>
    );
  }

  // Paper-only exam: an uploaded answer sheet, marked by the teacher.
  if (result.answerSheet) {
    return (
      <div className="container mx-auto p-4 space-y-6">
        <Button variant="ghost" onClick={() => router.push('/student/tests')}><ArrowLeft className="mr-2 h-4 w-4" />Back to Tests</Button>
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">{result.examTitle || exam?.title}</CardTitle>
            <CardDescription>
              {exam?.subject ? `${exam.subject} · ` : ''}Answer sheet submitted {new Date(result.submittedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.needsMarking ? (
              <p className="rounded-md bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">
                ⏳ Your answer sheet ({result.answerSheet.fileName}) has been received. Your teacher will mark it — check back later.
              </p>
            ) : (
              <>
                <p className="text-5xl font-bold text-[#1E2A4A]">{result.percentage}%</p>
                <Progress value={result.percentage} />
                <p className="text-lg font-semibold text-[#0D7C8F]">Score: {result.score} / {result.totalMarks}</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const stats = [
    { label: 'Score', value: `${result.score} / ${result.totalMarks}`, icon: Target, tone: 'text-[#0D7C8F]' },
    { label: 'Correct', value: result.correct, icon: CheckCircle, tone: 'text-green-600' },
    { label: 'Wrong', value: result.wrong, icon: XCircle, tone: 'text-red-600' },
    { label: 'Skipped', value: result.skipped, icon: MinusCircle, tone: 'text-slate-500' },
  ];

  return (
    <div className="container mx-auto p-4 space-y-6">
      <Button variant="ghost" onClick={() => router.push('/student/tests')}><ArrowLeft className="mr-2 h-4 w-4" />Back to Tests</Button>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">{result.examTitle || exam?.title}</CardTitle>
          <CardDescription>
            {exam?.subject ? `${exam.subject} · ` : ''}Submitted {new Date(result.submittedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
            {result.autoSubmitted ? ' (time ran out)' : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-end justify-between flex-wrap gap-2">
            <div>
              <p className="text-5xl font-bold text-[#1E2A4A]">{result.percentage}%</p>
            </div>
          </div>
          <Progress value={result.percentage} />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {stats.map(s => (
              <div key={s.label} className="rounded-lg border p-4">
                <s.icon className={`h-5 w-5 mb-2 ${s.tone}`} />
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className={`text-xl font-bold ${s.tone}`}>{s.value}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div>
        <h2 className="text-2xl font-bold mb-4">Question Review</h2>
        <div className="space-y-3">
          {result.questions.map((r, i) => {
            const q = questions[r.questionId];
            const tone = r.correct ? 'border-l-green-500' : r.skipped ? 'border-l-slate-300' : 'border-l-red-500';
            return (
              <Card key={r.questionId} className={`border-l-4 ${tone}`}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex justify-between gap-3">
                    <p className="font-semibold">Q{i + 1}. {q?.question ?? 'Question no longer available'}</p>
                    <span className="text-sm whitespace-nowrap font-semibold">{r.marksAwarded} / {r.maxMarks}</span>
                  </div>
                  <p className="text-sm">
                    <span className="text-muted-foreground">Your answer: </span>
                    <span className={r.correct ? 'text-green-700 font-medium' : r.skipped ? 'text-slate-500' : 'text-red-600 font-medium'}>
                      {r.skipped ? 'Not answered' : q ? answerText(q, r.answer) : r.answer}
                    </span>
                  </p>
                  {!r.correct && q && (
                    <p className="text-sm">
                      <span className="text-muted-foreground">Correct answer: </span>
                      <span className="text-green-700 font-medium">{answerText(q, q.correctAnswer)}</span>
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
