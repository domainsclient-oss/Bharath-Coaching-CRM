"use client";

/**
 * "Subjects Taught" on the staff form: pick from the subjects master list
 * instead of typing, so the same subject is never spelled two ways.
 * "+ Add new subject" adds one to the master list on the spot.
 *
 * Names typed on older staff profiles are kept. If one matches a master-list
 * subject (ignoring case / spaces) it is shown with the list's spelling and
 * saved that way; if it doesn't match, it is flagged so it can be replaced.
 */

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { matchSubject, subjectKey, subjectNames, type SubjectDoc } from "@/lib/subjects";
import { SubjectDialog } from "./subject-dialog";

const ADD_NEW = "__add_new__";

export function SubjectPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { currentBranch } = useBranch();
  const { data: subjects, loading } = useFirestoreCollection<SubjectDoc>("subjects", currentBranch);
  const names = useMemo(() => subjectNames(subjects), [subjects]);
  const [adding, setAdding] = useState(false);

  // Older profiles: switch a typed name to the master list's spelling.
  useEffect(() => {
    if (!names.length) return;
    const fixed = value.map(v => matchSubject(v, names) ?? v);
    const unique = fixed.filter((v, i) => fixed.findIndex(x => subjectKey(x) === subjectKey(v)) === i);
    if (unique.join("|") !== value.join("|")) onChange(unique);
  }, [names, value, onChange]);

  const chosen = new Set(value.map(subjectKey));
  const options = names.filter(n => !chosen.has(subjectKey(n)));

  const add = (name: string) => {
    if (!name || chosen.has(subjectKey(name))) return;
    onChange([...value, name]);
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map(tag => {
            const known = !loading && !!matchSubject(tag, names);
            return (
              <Badge key={tag} variant="secondary"
                className={known || loading ? "" : "bg-amber-50 text-amber-800 border border-amber-300"}
                title={known || loading ? undefined : "Not in the Subjects list — remove it and pick the right subject, or add it as a new subject"}>
                {!known && !loading && <AlertTriangle className="mr-1 h-3 w-3" />}
                {tag}
                <X className="ml-1 h-3 w-3 cursor-pointer" onClick={() => onChange(value.filter(t => t !== tag))} />
              </Badge>
            );
          })}
        </div>
      )}

      {/* value="" keeps the box showing the placeholder after each pick */}
      <Select value="" onValueChange={v => (v === ADD_NEW ? setAdding(true) : add(v))}>
        <SelectTrigger>
          <SelectValue placeholder={loading ? "Loading subjects..." : options.length ? "Select a subject" : "All subjects added"} />
        </SelectTrigger>
        <SelectContent>
          {options.map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}
          {options.length > 0 && <SelectSeparator />}
          <SelectItem value={ADD_NEW} className="text-[#0D7C8F] font-medium">
            <span className="flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Add new subject</span>
          </SelectItem>
        </SelectContent>
      </Select>
      {!loading && names.length === 0 && (
        <p className="text-xs text-muted-foreground">No subjects yet — use &quot;Add new subject&quot; to create one.</p>
      )}

      <SubjectDialog open={adding} onOpenChange={setAdding} existing={subjects} onSaved={add} />
    </div>
  );
}
