'use client';

import { useState, useEffect } from 'react';
import { queryDocuments, studentHomeworkService } from '../../../services/firestoreService';
import { useStudentRecord, normalizeClassName } from '@/hooks/useStudentRecord';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Checkbox } from '../../../components/ui/checkbox';
import { Skeleton } from '../../../components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { localDateKey } from '@/lib/workLogs';
import { BookOpen, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import { studentHomeworkState, type HomeworkReview } from '@/hooks/useHomeworkProgress';

/**
 * Homework is assigned to a whole class by the admin screen, into `homework`.
 * Whether a given student has ticked an item off is theirs alone, and lives in
 * `studentHomework/{studentId}` (with the tick time in `doneAt`, so a late
 * tick shows as Late). The tick is the student's claim; the teacher then checks
 * the notebook and marks it Verified or Not done on the admin Homework page
 * (`homework/{id}.review[studentId]`), which is shown here.
 */
interface HomeworkItem {
  id: string;
  title: string;
  subject?: string;
  className?: string;
  teacher?: string;
  assignedDate?: string;
  dueDate?: string;
  description?: string;
  review?: Record<string, HomeworkReview>;
}

export default function HomeworkPage() {
  const { studentId, className, branchId, loading: recordLoading, unlinked } = useStudentRecord();
  const [items, setItems] = useState<HomeworkItem[]>([]);
  const [completed, setCompleted] = useState<{ [key: string]: boolean }>({});
  const [doneAt, setDoneAt] = useState<{ [key: string]: string }>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (recordLoading) return;

    if (unlinked || !studentId) {
      setLoading(false);
      return;
    }

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [assigned, progress] = await Promise.all([
          branchId
            ? queryDocuments<HomeworkItem>('homework', [{ field: 'branchId', operator: '==', value: branchId }])
            : Promise.resolve([]),
          studentHomeworkService.getById(studentId).catch(() => null),
        ]);

        // The class is matched after fetching: admins type it as "10" or
        // "Class 10" depending on the screen, so compare the normalised form.
        const mine = (assigned as HomeworkItem[]).filter(
          hw => !hw.className || normalizeClassName(hw.className) === className
        );
        mine.sort((a, b) => String(b.dueDate ?? '').localeCompare(String(a.dueDate ?? '')));

        setItems(mine);
        if (progress && (progress as any).data) {
          setCompleted((progress as any).data as { [key: string]: boolean });
        }
        if (progress && (progress as any).doneAt) {
          setDoneAt((progress as any).doneAt as { [key: string]: string });
        }
      } catch (err) {
        console.error('Failed to load homework:', err);
        setError('Failed to load your homework. Please try again later.');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [studentId, className, branchId, recordLoading, unlinked]);

  const toggleCompletion = async (hwId: string) => {
    if (!studentId) return;

    const previous = completed;
    const previousAt = doneAt;
    const ticking = !completed[hwId];
    const newCompleted = { ...completed, [hwId]: ticking };
    // When it was ticked: shows Late after the due date, and a fresh tick asks
    // the teacher to check again after a "Not done".
    const newDoneAt = { ...doneAt };
    if (ticking) newDoneAt[hwId] = new Date().toISOString(); else delete newDoneAt[hwId];
    setCompleted(newCompleted);
    setDoneAt(newDoneAt);

    try {
      await studentHomeworkService.set(studentId, { studentId, data: newCompleted, doneAt: newDoneAt } as any);
    } catch (err) {
      console.error('Failed to save completion status:', err);
      setError('Could not save your changes. Please check your connection.');
      setCompleted(previous);
      setDoneAt(previousAt);
    }
  };

  const busy = loading || recordLoading;

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-bold text-[#1E2A4A]">My Homework</h1>
        <p className="text-muted-foreground">Tick items off as you finish them. Your teacher will check your work and verify it.</p>
      </div>

      {unlinked && !busy && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm p-4 rounded-xl">
          Your login is not linked to a student record yet. Please contact the academy office.
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm p-4 rounded-xl">{error}</div>
      )}

      <Card className="border-none shadow-sm">
        <CardHeader>
          <CardTitle className="text-lg font-bold text-[#1E2A4A]">
            Assignments{className ? ` — Class ${className}` : ''}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {busy ? (
            <ul className="space-y-4">
              {[...Array(3)].map((_, i) => (
                <li key={i} className="flex items-center space-x-4">
                  <Skeleton className="h-5 w-5 rounded" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </li>
              ))}
            </ul>
          ) : items.length === 0 ? (
            <p className="text-muted-foreground">No homework has been assigned to your class yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="w-14 text-center">Done</TableHead>
                    <TableHead className="min-w-[220px]">Homework</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Teacher</TableHead>
                    <TableHead className="whitespace-nowrap">Due Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="min-w-[160px]">Teacher Remark</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map(hw => {
                    const review = studentId ? hw.review?.[studentId] : undefined;
                    const { state, late } = studentHomeworkState(!!completed[hw.id], doneAt[hw.id], review, hw.dueDate);
                    const overdue = state === 'notDone' && !!hw.dueDate && hw.dueDate < localDateKey();
                    const badge = {
                      verified: { text: 'Verified', cls: 'bg-green-100 text-green-700', icon: <CheckCircle2 className="h-3 w-3" /> },
                      toCheck:  { text: 'Waiting for check', cls: 'bg-amber-100 text-amber-700', icon: <Clock className="h-3 w-3" /> },
                      redo:     { text: 'Redo', cls: 'bg-red-100 text-red-700', icon: <AlertCircle className="h-3 w-3" /> },
                      notDone:  overdue
                        ? { text: 'Overdue', cls: 'bg-red-100 text-red-700', icon: <AlertCircle className="h-3 w-3" /> }
                        : { text: 'To do', cls: 'bg-slate-100 text-slate-600', icon: <BookOpen className="h-3 w-3" /> },
                    }[state];
                    return (
                      <TableRow key={hw.id} className="align-top">
                        <TableCell className="text-center">
                          <Checkbox
                            id={`hw-${hw.id}`}
                            checked={completed[hw.id] || false}
                            onCheckedChange={() => toggleCompletion(hw.id)}
                            className="mt-0.5 h-5 w-5"
                            aria-label={`Mark ${hw.title} as done`}
                          />
                        </TableCell>
                        <TableCell>
                          <label htmlFor={`hw-${hw.id}`} className="cursor-pointer">
                            <p className="text-sm font-semibold text-[#1E2A4A]">{hw.title}</p>
                            {hw.description && (
                              <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-wrap break-words">{hw.description}</p>
                            )}
                          </label>
                        </TableCell>
                        <TableCell className="text-sm whitespace-nowrap">{hw.subject || '—'}</TableCell>
                        <TableCell className="text-sm whitespace-nowrap">{hw.teacher || '—'}</TableCell>
                        <TableCell className="text-sm whitespace-nowrap">{hw.dueDate || '—'}</TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                              {badge.icon}{badge.text}
                            </span>
                            {late && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-700">Late</span>}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">{review?.remark || <span className="text-muted-foreground">—</span>}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
