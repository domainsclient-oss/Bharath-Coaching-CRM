"use client";

import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { joinTime, splitTime } from "@/lib/timeSlot";

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTE_STEPS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

/**
 * Hour, minute and AM/PM as three plain dropdowns.
 *
 * A native <input type="time"> only shows an AM/PM box in locales whose
 * browser chrome is 12-hour, so on a 24-hour machine there was no way to say
 * afternoon. Choosing the meridiem outright removes that guesswork. The value
 * stays a 24-hour "HH:MM" string, so nothing downstream changes.
 */
export const TimeField = ({
  id, label, value, onChange,
}: { id: string; label: string; value: string; onChange: (next: string) => void }) => {
  const parts = splitTime(value) ?? { hour: 12, minute: 0, meridiem: "AM" as const };
  const set = (patch: Partial<typeof parts>) => onChange(joinTime({ ...parts, ...patch }));

  // A stored time off the five-minute grid must still be selectable, or
  // opening an existing slot would silently round it.
  const minutes = MINUTE_STEPS.includes(parts.minute)
    ? MINUTE_STEPS
    : [...MINUTE_STEPS, parts.minute].sort((a, b) => a - b);

  return (
    <div className="grid gap-2">
      <Label htmlFor={`${id}-hour`}>{label}</Label>
      {/* Wraps instead of overlapping when the space is narrow */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Select value={String(parts.hour)} onValueChange={(v) => set({ hour: Number(v) })}>
          <SelectTrigger id={`${id}-hour`} className="w-[74px]" aria-label={`${label} hour`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HOURS.map((h) => <SelectItem key={h} value={String(h)}>{h}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="font-bold text-muted-foreground">:</span>
        <Select value={String(parts.minute)} onValueChange={(v) => set({ minute: Number(v) })}>
          <SelectTrigger className="w-[74px]" aria-label={`${label} minute`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {minutes.map((m) => (
              <SelectItem key={m} value={String(m)}>{String(m).padStart(2, "0")}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={parts.meridiem}
          onValueChange={(v) => set({ meridiem: v as "AM" | "PM" })}
        >
          <SelectTrigger className="w-[84px]" aria-label={`${label} AM or PM`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="AM">AM</SelectItem>
            <SelectItem value="PM">PM</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
};
