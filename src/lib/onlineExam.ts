/**
 * Online exams — what students take on the portal and how they are marked.
 *
 *   onlineExams/{examId}                  set by staff (Online Assessment)
 *   questions/{id}                        the Question Bank
 *   testAttempts/{examId}_{studentId}     in-progress answers, saved as they go
 *   testResults/{examId}_{studentId}      the marked result, written once on submit
 *
 * Marking lives here so the student page, the results pages and the tests all
 * agree. Correct answers are stored as: MCQ → option index "0"–"3",
 * True/False → "True"/"False", Short Answer → the model answer text.
 */

export const ONLINE_EXAMS = "onlineExams";
export const TEST_ATTEMPTS = "testAttempts";
export const TEST_RESULTS = "testResults";

export type QuestionType = "MCQ" | "True/False" | "Short Answer";

export interface ExamQuestion {
  id: string;
  type: QuestionType;
  question: string;
  options?: string[];
  correctAnswer: string;
  marks: number;
}

export interface OnlineExamDoc {
  id: string;
  title: string;
  class?: string;
  subject?: string;
  /** "YYYY-MM-DDTHH:mm" (local) — when the exam opens */
  dateTime?: string;
  durationMins?: number;
  instructions?: string;
  questionIds: string[];
  totalMarks?: number;
  status?: string;
  branchId: string;
  /** Uploaded question paper (PDF / photo), stored in pieces at onlineExams/{id}/chunks — students open it during the test */
  paperFileName?: string;
  paperMime?: string;
  paperSize?: string;
  paperChunkCount?: number;
}

/** Does the exam have an uploaded question paper? */
export const hasQuestionPaper = (e: { paperChunkCount?: number }) => (e.paperChunkCount ?? 0) > 0;

/** Open the exam's question paper in a new tab. */
export async function openQuestionPaper(e: { id: string; title?: string; paperChunkCount?: number; paperMime?: string }) {
  const { openMaterial } = await import("@/lib/studyMaterials");
  await openMaterial({ id: e.id, title: e.title ? `${e.title} — Question Paper` : "Question Paper", chunkCount: e.paperChunkCount, mimeType: e.paperMime }, ONLINE_EXAMS);
}

export interface QuestionResult {
  questionId: string;
  /** What the student answered ("" if skipped) */
  answer: string;
  correct: boolean;
  skipped: boolean;
  marksAwarded: number;
  maxMarks: number;
}

export interface TestResultDoc {
  id: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  className: string;
  branchId: string;
  answers: Record<string, string>;
  questions: QuestionResult[];
  score: number;
  totalMarks: number;
  percentage: number;
  grade: string;
  correct: number;
  wrong: number;
  skipped: number;
  /** true when the timer ran out and the test submitted itself */
  autoSubmitted: boolean;
  /** Paper-only exam: the student's uploaded answer sheet (pieces at testResults/{id}/chunks) */
  answerSheet?: { fileName: string; mimeType: string; size: string; chunkCount: number };
  /** Answer sheet waiting for the teacher's marks */
  needsMarking?: boolean;
  submittedAt: string;   // ISO
}

export const attemptId = (examId: string, studentId: string) => `${examId}_${studentId}`;

/** Pass mark for online tests: below this is grade F. */
export const ONLINE_PASS_PCT = 33;
export const passedOnline = (pct: unknown) => (Number(pct) || 0) >= ONLINE_PASS_PCT;

/** Same bands as the mark lists. */
export function gradeFor(pct: number): string {
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C+";
  if (pct >= 40) return "C";
  if (pct >= 33) return "D";
  return "F";
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Is this answer right? Short answers match the model answer ignoring case and spacing. */
export function isCorrect(q: ExamQuestion, answer: string): boolean {
  if (!answer) return false;
  if (q.type === "Short Answer") return norm(answer) === norm(q.correctAnswer ?? "");
  return String(answer) === String(q.correctAnswer);
}

/** Mark every question; questions keep the exam's order. */
export function markAnswers(questions: ExamQuestion[], answers: Record<string, string>) {
  const perQuestion: QuestionResult[] = questions.map(q => {
    const answer = (answers[q.id] ?? "").toString();
    const skipped = answer.trim() === "";
    const correct = !skipped && isCorrect(q, answer);
    const maxMarks = Number(q.marks) || 0;
    return { questionId: q.id, answer, correct, skipped, marksAwarded: correct ? maxMarks : 0, maxMarks };
  });
  const score = perQuestion.reduce((s, r) => s + r.marksAwarded, 0);
  const totalMarks = perQuestion.reduce((s, r) => s + r.maxMarks, 0);
  const percentage = totalMarks ? Math.round((score / totalMarks) * 1000) / 10 : 0;
  return {
    questions: perQuestion,
    score,
    totalMarks,
    percentage,
    grade: gradeFor(percentage),
    correct: perQuestion.filter(r => r.correct).length,
    wrong: perQuestion.filter(r => !r.correct && !r.skipped).length,
    skipped: perQuestion.filter(r => r.skipped).length,
  };
}

/** When the exam opens and closes (start + duration); null if no valid start. */
export function examWindow(exam: Pick<OnlineExamDoc, "dateTime" | "durationMins">) {
  const start = exam.dateTime ? new Date(exam.dateTime) : null;
  if (!start || isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + (Number(exam.durationMins) || 0) * 60_000);
  return { start, end };
}

/**
 * Seconds the student has left: the saved time on their attempt (or the full
 * duration), but never past the exam's closing time.
 */
export function secondsLeft(exam: Pick<OnlineExamDoc, "dateTime" | "durationMins">, savedLeft: number | null, now = new Date()) {
  const full = (Number(exam.durationMins) || 0) * 60;
  const own = savedLeft ?? full;
  const win = examWindow(exam);
  if (!win) return Math.max(0, own);
  const untilClose = Math.floor((win.end.getTime() - now.getTime()) / 1000);
  return Math.max(0, Math.min(own, untilClose));
}

/** How an answer reads for people: the option text for MCQ, else the answer itself. */
export function answerText(q: Pick<ExamQuestion, "type" | "options">, answer: string): string {
  if (!answer) return "—";
  if (q.type === "MCQ") {
    const i = Number(answer);
    const opt = q.options?.[i];
    return opt ? `${String.fromCharCode(65 + i)}. ${opt}` : answer;
  }
  return answer;
}

export type ExamDisplayStatus = "Draft" | "Published" | "Live" | "Completed";

/**
 * The status to show, worked out from the clock: a published exam is "Live"
 * between its start and end (start + duration) and "Completed" after it.
 * Nothing needs to update the record when an exam finishes.
 */
export function examStatus(
  exam: Pick<OnlineExamDoc, "dateTime" | "durationMins" | "status">, now = new Date(),
): ExamDisplayStatus {
  const saved = (exam.status ?? "").trim().toLowerCase();
  if (saved === "draft") return "Draft";
  if (saved === "completed") return "Completed";
  const w = examWindow(exam);
  if (!w) return "Published";
  if (now >= w.end) return "Completed";
  if (now >= w.start) return "Live";
  return "Published";
}

// ─── Paper-only exams (question paper + uploaded answer sheet) ───────────────
// With no on-screen questions, the student opens the question paper, writes the
// answers, and uploads a photo / PDF of the answer sheet. The teacher opens it on
// the Results page and enters the marks.

/** No on-screen questions: answered by uploading an answer sheet. */
export const isAnswerSheetExam = (e: { questionIds?: string[] }) => !(e.questionIds?.length);

/** Save the student's answer sheet and their (not yet marked) result. */
export async function submitAnswerSheet(opts: {
  exam: { id: string; title: string; totalMarks?: number };
  studentId: string; studentName: string; className: string; branchId: string; file: File; autoSubmitted?: boolean;
}) {
  const { saveStoredFile } = await import("@/lib/studyMaterials");
  const { doc, setDoc } = await import("firebase/firestore");
  const { db } = await import("@/config/firebase");
  const id = attemptId(opts.exam.id, opts.studentId);
  // Pieces first (allowed only while no result exists), then the result itself.
  const stored = await saveStoredFile(id, opts.file, 0, TEST_RESULTS);
  await setDoc(doc(db, TEST_RESULTS, id), {
    examId: opts.exam.id, examTitle: opts.exam.title, studentId: opts.studentId,
    studentName: opts.studentName, className: opts.className, branchId: opts.branchId,
    answers: {}, questions: [],
    score: 0, totalMarks: Number(opts.exam.totalMarks) || 0, percentage: 0, grade: "—",
    correct: 0, wrong: 0, skipped: 0,
    answerSheet: { fileName: stored.fileName, mimeType: stored.mimeType, size: stored.size, chunkCount: stored.chunkCount },
    needsMarking: true,
    autoSubmitted: !!opts.autoSubmitted, submittedAt: new Date().toISOString(),
  });
}

/** Open a student's uploaded answer sheet in a new tab. */
export async function openAnswerSheet(r: { id: string; studentName?: string; answerSheet?: { chunkCount: number; mimeType: string } }) {
  const { openMaterial } = await import("@/lib/studyMaterials");
  await openMaterial({ id: r.id, title: `${r.studentName ?? "Answer"} — Answer Sheet`, chunkCount: r.answerSheet?.chunkCount, mimeType: r.answerSheet?.mimeType }, TEST_RESULTS);
}

/** The teacher's marks for an answer sheet → the result fields to save. */
export function sheetMarks(score: number, totalMarks: number) {
  const s = Math.max(0, Math.min(score, totalMarks || score));
  const percentage = totalMarks ? Math.round((s / totalMarks) * 1000) / 10 : 0;
  return { score: s, percentage, grade: gradeFor(percentage), needsMarking: false };
}
