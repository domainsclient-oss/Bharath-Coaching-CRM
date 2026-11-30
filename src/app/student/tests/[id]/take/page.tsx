'use client';

/**
 * A student takes an online exam: the exam's real questions (MCQ, True/False,
 * Short Answer), a countdown that never runs past the exam's closing time,
 * answers saved as they go, and a marked result saved once on submit — or
 * automatically when time runs out.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { getDocument } from '@/services/firestoreService';
import { useStudentRecord } from '@/hooks/useStudentRecord';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from '@/hooks/use-toast';
import { MAX_UPLOAD_MB, uploadProblem } from '@/lib/studyMaterials';
import {
  ONLINE_EXAMS, TEST_ATTEMPTS, TEST_RESULTS, attemptId as makeAttemptId, examWindow, markAnswers, secondsLeft,
  hasQuestionPaper, openQuestionPaper, isAnswerSheetExam, submitAnswerSheet,
  type ExamQuestion, type OnlineExamDoc,
} from '@/lib/onlineExam';

const fmt = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

export default function TakeTestPage() {
  const router = useRouter();
  const examId = useParams().id as string;
  const { studentId, student, className, branchId, loading: recordLoading } = useStudentRecord();
  const aid = examId && studentId ? makeAttemptId(examId, studentId) : null;

  const [exam, setExam] = useState<OnlineExamDoc | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [review, setReview] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [startedAt, setStartedAt] = useState<string>(new Date().toISOString());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const submittedRef = useRef(false);
  // Paper-only exam: the student uploads a photo / PDF of their answer sheet.
  const sheetMode = !!exam && isAnswerSheetExam(exam) && hasQuestionPaper(exam);
  const [sheet, setSheet] = useState<File | null>(null);
  const [timeUp, setTimeUp] = useState(false);
  const pickSheet = (file?: File) => {
    if (!file) return;
    const problem = uploadProblem(file, true);
    if (problem) { toast({ title: "Can't use this file", description: problem, variant: 'destructive' }); return; }
    setSheet(file);
  };
  const submitSheet = async (auto = false) => {
    if (!exam || !studentId || !sheet || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      await submitAnswerSheet({ exam: { id: examId, title: exam.title, totalMarks: exam.totalMarks }, studentId,
        studentName: student?.name ?? '', className, branchId: branchId ?? '', file: sheet, autoSubmitted: auto });
      await deleteDoc(doc(db, TEST_ATTEMPTS, aid!)).catch(() => {});
      toast({ title: 'Answer sheet submitted', description: 'Your teacher will mark it.' });
      router.replace(`/student/tests/${examId}/result`);
    } catch (err) {
      console.error('[test] answer sheet upload failed', err);
      submittedRef.current = false;
      setSubmitting(false);
      toast({ title: 'Could not upload', description: 'Check your connection and try again.', variant: 'destructive' });
    }
  };

  // ── Load the exam, its questions and any saved progress ───────────────────
  useEffect(() => {
    if (recordLoading || !aid || !studentId) return;
    let cancelled = false;
    (async () => {
      try {
        const e = await getDocument<OnlineExamDoc>(ONLINE_EXAMS, examId);
        if (!e || e.status === 'Draft') throw new Error('This test is not available.');
        // Already submitted → straight to the result.
        const done = await getDoc(doc(db, TEST_RESULTS, aid)).catch(() => null);
        if (done?.exists()) { router.replace(`/student/tests/${examId}/result`); return; }

        const win = examWindow(e);
        const now = new Date();
        if (win && now < win.start) throw new Error('This test has not started yet.');
        if (win && now > win.end) throw new Error('This test has already closed.');

        const qs = (await Promise.all((e.questionIds ?? []).map(id => getDocument<ExamQuestion>('questions', id))))
          .filter((q): q is ExamQuestion & { id: string } => !!q);
        // No on-screen questions is fine when there is a question paper (answer-sheet upload).
        if (qs.length === 0 && !(isAnswerSheetExam(e) && hasQuestionPaper(e))) throw new Error('This test has no questions.');

        const saved = await getDoc(doc(db, TEST_ATTEMPTS, aid)).catch(() => null);
        const s = saved?.exists() ? saved.data() : null;
        if (cancelled) return;
        setExam(e);
        setQuestions(qs);
        if (s) {
          setAnswers(s.answers ?? {});
          setReview(s.markedForReview ?? []);
          if (s.startedAt) setStartedAt(s.startedAt);
        }
        setTimeLeft(secondsLeft(e, s ? Number(s.timeLeft) : null));
      } catch (err: any) {
        if (cancelled) return;
        toast({ title: 'Cannot open test', description: err?.message ?? 'Could not load the test.', variant: 'destructive' });
        router.replace('/student/tests');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [recordLoading, aid, studentId, examId, router]);

  // ── Save progress (every 10 s and when answers change) ────────────────────
  const latest = useRef({ answers, review, timeLeft });
  latest.current = { answers, review, timeLeft };
  const saveProgress = useCallback(async () => {
    if (!aid || !studentId || submittedRef.current) return;
    const { answers, review, timeLeft } = latest.current;
    await setDoc(doc(db, TEST_ATTEMPTS, aid), {
      examId, studentId, branchId, answers, markedForReview: review, timeLeft,
      startedAt, lastSavedAt: new Date().toISOString(),
    }).catch(err => console.error('[test] could not save progress', err));
  }, [aid, studentId, branchId, examId, startedAt]);

  useEffect(() => {
    if (loading || !exam) return;
    const t = setInterval(saveProgress, 10_000);
    return () => clearInterval(t);
  }, [loading, exam, saveProgress]);
  useEffect(() => { if (!loading && exam) saveProgress(); }, [answers, review]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Submit: mark, save the result once, clear the in-progress attempt ─────
  const submit = useCallback(async (auto: boolean) => {
    if (!exam || !aid || !studentId || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setConfirmOpen(false);
    const marked = markAnswers(questions, latest.current.answers);
    try {
      await setDoc(doc(db, TEST_RESULTS, aid), {
        examId, examTitle: exam.title, studentId,
        studentName: student?.name ?? '', className, branchId,
        answers: latest.current.answers, ...marked,
        autoSubmitted: auto, submittedAt: new Date().toISOString(),
      });
      await deleteDoc(doc(db, TEST_ATTEMPTS, aid)).catch(() => { /* result is saved; leftover progress is harmless */ });
      toast({ title: auto ? "Time's up — test submitted" : 'Test submitted', description: `You scored ${marked.score} / ${marked.totalMarks}.` });
      router.replace(`/student/tests/${examId}/result`);
    } catch (err) {
      console.error('[test] submit failed', err);
      submittedRef.current = false;
      setSubmitting(false);
      toast({ title: 'Could not submit', description: 'Check your connection and press Submit again. Your answers are kept.', variant: 'destructive' });
    }
  }, [exam, aid, studentId, questions, examId, student?.name, className, branchId, router]);

  // ── Countdown; submits on its own at zero ─────────────────────────────────
  useEffect(() => {
    if (loading || !exam) return;
    if (timeLeft <= 0) {
      // Answer sheet: upload it automatically if one is chosen; otherwise time is up.
      if (isAnswerSheetExam(exam)) { if (sheet) submitSheet(true); else setTimeUp(true); return; }
      submit(true); return;
    }
    const t = setTimeout(() => setTimeLeft(s => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [timeLeft, loading, exam, submit]);

  if (loading || recordLoading) return <div className="container mx-auto p-4"><Skeleton className="h-[80vh] w-full" /></div>;
  if (!exam) return null;

  // ── Paper-only exam: open the paper, upload the answer sheet ─────────────
  if (sheetMode) {
    return (
      <div className="container mx-auto p-4 max-w-2xl space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h1 className="text-2xl font-bold">{exam.title}</h1>
            <p className="text-sm text-muted-foreground">{exam.subject} · Total {exam.totalMarks ?? '—'} marks · answer on paper, then upload</p>
          </div>
          <div className={`text-xl font-mono px-4 py-2 rounded-lg text-white ${timeLeft <= 60 ? 'bg-red-600 animate-pulse' : 'bg-[#1E2A4A]'}`}>
            {fmt(timeLeft)}
          </div>
        </div>
        {exam.instructions && (
          <p className="text-sm bg-amber-50 border border-amber-200 rounded-md px-3 py-2">{exam.instructions}</p>
        )}
        <Card>
          <CardContent className="p-5 space-y-5">
            <div className="space-y-2">
              <p className="font-semibold">1. Open the question paper</p>
              <Button variant="outline" className="gap-2 border-[#0D7C8F] text-[#0D7C8F]"
                onClick={() => openQuestionPaper(exam).catch(err => toast({ title: 'Could not open the question paper', description: err?.message, variant: 'destructive' }))}>
                📄 Question Paper
              </Button>
            </div>
            <div className="space-y-2">
              <p className="font-semibold">2. Write your answers on paper</p>
              <p className="text-sm text-muted-foreground">Write your name and roll number on every page.</p>
            </div>
            <div className="space-y-2">
              <p className="font-semibold">3. Upload your answer sheet</p>
              {sheet ? (
                <div className="flex items-center gap-2 rounded-md border bg-slate-50 px-3 py-2 text-sm">
                  <span className="truncate flex-1">📎 {sheet.name}</span>
                  <span className="text-xs text-muted-foreground">{(sheet.size / 1024 / 1024).toFixed(1)} MB</span>
                  <Button variant="ghost" size="sm" onClick={() => setSheet(null)} disabled={submitting}>Change</Button>
                </div>
              ) : (
                <label className="flex cursor-pointer items-center justify-center rounded-md border-2 border-dashed px-3 py-6 text-sm text-muted-foreground hover:border-[#0D7C8F] hover:text-[#0D7C8F]">
                  Tap to choose a PDF or photo (up to {MAX_UPLOAD_MB} MB)
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" capture="environment" className="hidden"
                    onChange={e => { pickSheet(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              )}
              <p className="text-[11px] text-muted-foreground">Several pages? Put them in one PDF (or one clear photo). You can submit only once.</p>
            </div>
            {timeUp && !sheet && (
              <p className="text-sm text-red-600">Time is up. Upload your answer sheet now, or contact your teacher.</p>
            )}
            <Button className="w-full bg-[#0D7C8F] hover:bg-[#1E2A4A]" disabled={!sheet || submitting} onClick={() => submitSheet(false)}>
              {submitting ? 'Uploading…' : 'Submit Answer Sheet'}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }
  if (questions.length === 0) return null;

  const q = questions[index];
  const answered = questions.filter(x => (answers[x.id] ?? '').toString().trim() !== '').length;
  const setAnswer = (v: string) => setAnswers(a => ({ ...a, [q.id]: v }));
  const lowTime = timeLeft <= 60;

  return (
    <div className="container mx-auto p-4">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold">{exam.title}</h1>
          <p className="text-sm text-muted-foreground">{exam.subject} · {questions.length} questions · {answered} answered</p>
        </div>
        <div className="flex items-center gap-2">
          {/* The question paper the teacher attached — opens in a new tab; the timer keeps running here */}
          {hasQuestionPaper(exam) && (
            <Button variant="outline" className="gap-2 border-[#0D7C8F] text-[#0D7C8F]"
              onClick={() => openQuestionPaper(exam).catch(err => toast({ title: 'Could not open the question paper', description: err?.message, variant: 'destructive' }))}>
              📄 Question Paper
            </Button>
          )}
          <div className={`text-xl font-mono px-4 py-2 rounded-lg text-white ${lowTime ? 'bg-red-600 animate-pulse' : 'bg-[#1E2A4A]'}`}>
            {fmt(timeLeft)}
          </div>
        </div>
      </div>
      {exam.instructions && index === 0 && (
        <p className="text-sm bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-4">{exam.instructions}</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="md:col-span-3">
          <Card>
            <CardContent className="p-6">
              <div className="flex justify-between items-start gap-3 mb-4">
                <h2 className="text-lg font-semibold">Question {index + 1} of {questions.length}</h2>
                <span className="text-xs text-muted-foreground whitespace-nowrap">{q.marks} mark{q.marks === 1 ? '' : 's'}</span>
              </div>
              <p className="mb-6 whitespace-pre-wrap">{q.question}</p>

              {q.type === 'Short Answer' ? (
                <Textarea rows={4} placeholder="Type your answer…" value={answers[q.id] ?? ''} onChange={e => setAnswer(e.target.value)} />
              ) : (
                <RadioGroup value={answers[q.id] ?? ''} onValueChange={setAnswer}>
                  {(q.type === 'True/False' ? ['True', 'False'] : (q.options ?? [])).map((opt, i) => {
                    const value = q.type === 'True/False' ? opt : String(i);
                    const id = `${q.id}-${value}`;
                    return (
                      <div key={id} className="flex items-center space-x-2 mb-2 rounded-md border px-3 py-2 hover:bg-slate-50">
                        <RadioGroupItem value={value} id={id} />
                        <Label htmlFor={id} className="flex-1 cursor-pointer">
                          {q.type === 'MCQ' && <span className="font-semibold mr-1">{String.fromCharCode(65 + i)}.</span>}{opt}
                        </Label>
                      </div>
                    );
                  })}
                </RadioGroup>
              )}

              <div className="mt-6 flex items-center">
                <Checkbox id="review-checkbox" checked={review.includes(q.id)}
                  onCheckedChange={() => setReview(r => r.includes(q.id) ? r.filter(x => x !== q.id) : [...r, q.id])} />
                <Label htmlFor="review-checkbox" className="ml-2">Mark for Review</Label>
              </div>
            </CardContent>
          </Card>
          <div className="flex justify-between mt-4">
            <Button variant="outline" onClick={() => setIndex(i => Math.max(i - 1, 0))} disabled={index === 0}>Previous</Button>
            <Button onClick={() => setIndex(i => Math.min(i + 1, questions.length - 1))} disabled={index === questions.length - 1}>Next</Button>
          </div>
        </div>

        <div>
          <Card>
            <CardContent className="p-4">
              <h3 className="font-bold mb-4">Question Palette</h3>
              <div className="grid grid-cols-5 gap-2">
                {questions.map((x, i) => (
                  <Button key={x.id} size="sm"
                    variant={i === index ? 'default' : (answers[x.id] ?? '').toString().trim() ? 'secondary' : 'outline'}
                    className={`w-10 h-10 ${review.includes(x.id) ? 'ring-2 ring-yellow-400' : ''}`}
                    onClick={() => setIndex(i)}>
                    {i + 1}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-3">Grey = answered · yellow ring = marked for review</p>
              <Button className="w-full mt-6" onClick={() => setConfirmOpen(true)} disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit Test'}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit your test?</AlertDialogTitle>
            <AlertDialogDescription>
              You have answered {answered} of {questions.length} questions
              {questions.length - answered > 0 ? ` — ${questions.length - answered} unanswered` : ''}.
              You cannot change your answers after submitting.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep working</AlertDialogCancel>
            <AlertDialogAction onClick={e => { e.preventDefault(); submit(false); }}>Submit</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
