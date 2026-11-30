"use client";

/**
 * "Classes Handled" on the staff form: pick from the classes added in
 * Academics → Classes & Subjects instead of typing, so a class is never
 * spelled two ways. Each choice is a class + board, e.g. "Class 10 · CBSE"
 * (the batch's mode is left out — a teacher handles the class, not the mode).
 *
 * Values typed on older staff profiles are kept. One that reads as a listed
 * class ("10", "class 10 cbse") is shown — and saved — with the list's
 * spelling; one that doesn't is flagged so it can be replaced.
 */

import { useEffect, useMemo } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { batchClassNumber, classLabel, teachingBoard } from "@/config/academics";

interface BatchDoc { id: string; name?: string; classNumber?: string; board?: string }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function ClassPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { currentBranch } = useBranch();
  const { data: batches, loading } = useFirestoreCollection<BatchDoc>("classes", currentBranch);

  /** "Class 10 · CBSE" for every class + board added, in class order. */
  const options = useMemo(() => {
    const seen = new Map<string, { label: string; n: number }>();
    batches.forEach(b => {
      const cn = batchClassNumber(b);
      if (!cn) return;
      const board = teachingBoard(cn, b.board ?? "");
      const label = board ? `${classLabel(cn)} · ${board}` : classLabel(cn);
      if (!seen.has(norm(label))) seen.set(norm(label), { label, n: Number(cn) || 99 });
    });
    return [...seen.values()].sort((a, b) => a.n - b.n || a.label.localeCompare(b.label)).map(o => o.label);
  }, [batches]);

  /** The listed spelling of a value, if it is (or plainly means) a listed class. */
  const match = (v: string): string | undefined => {
    const k = norm(v);
    const exact = options.find(o => norm(o) === k);
    if (exact) return exact;
    // "10" / "Class 10" alone: only when the class has a single board listed.
    const byClass = options.filter(o => norm(o.split(" · ")[0]) === norm(/^\d+$/.test(v.trim()) ? `Class ${v.trim()}` : v));
    return byClass.length === 1 ? byClass[0] : undefined;
  };

  // Older profiles: switch a typed class to the list's spelling.
  useEffect(() => {
    if (!options.length) return;
    const fixed = value.map(v => match(v) ?? v);
    const unique = fixed.filter((v, i) => fixed.findIndex(x => norm(x) === norm(v)) === i);
    if (unique.join("|") !== value.join("|")) onChange(unique);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, value]);

  const chosen = new Set(value.map(norm));
  const remaining = options.filter(o => !chosen.has(norm(o)));

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map(tag => {
            const known = loading || !!match(tag);
            return (
              <Badge key={tag} variant="secondary"
                className={known ? "" : "bg-amber-50 text-amber-800 border border-amber-300"}
                title={known ? undefined : "Not in Classes & Subjects — remove it and pick the class from the list"}>
                {!known && <AlertTriangle className="mr-1 h-3 w-3" />}
                {tag}
                <X className="ml-1 h-3 w-3 cursor-pointer" onClick={() => onChange(value.filter(t => t !== tag))} />
              </Badge>
            );
          })}
        </div>
      )}

      {/* value="" keeps the box showing the placeholder after each pick */}
      <Select value="" onValueChange={v => { if (v && !chosen.has(norm(v))) onChange([...value, v]); }}>
        <SelectTrigger>
          <SelectValue placeholder={
            loading ? "Loading classes..."
              : options.length === 0 ? "No classes yet — add them in Classes & Subjects"
              : remaining.length ? "Select a class" : "All classes added"} />
        </SelectTrigger>
        <SelectContent>
          {remaining.length === 0
            ? <div className="px-2 py-1.5 text-xs text-muted-foreground">{options.length ? "All classes added." : "Add classes in Academics → Classes & Subjects."}</div>
            : remaining.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
