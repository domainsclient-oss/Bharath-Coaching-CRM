"use client";

/**
 * Year end, automatically: the day after their Class 12 completion date
 * (Settings → Academic Year; per board if set, else 31 May), every Active
 * Class 12 student not on Hold is moved to Alumni, dated that day.
 *
 * There is no server job in this project, so this runs in the browser while
 * an admin has the admin area open:
 *   - every time the app loads, and
 *   - whenever Settings → Academic Year is saved (the calendar is watched
 *     live, so changing a date takes effect straight away).
 * It is a quick check, and moving a student makes them non-Active, so
 * running it again never repeats anything.
 */

import { useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth-context";
import { queryDocuments } from "@/services/firestoreService";
import { autoCompleteFinalClass, type LifecycleStudent } from "@/lib/studentLifecycle";
import { useAcademicCalendar } from "@/lib/academicCalendar";
import { toast } from "@/hooks/use-toast";

const ROLES = ["super_admin", "admin"];

export function AutoAlumni() {
  const { user } = useAuth();
  const allowed = !!user?.role && ROLES.includes(user.role);
  const { calendar, loading } = useAcademicCalendar();
  const running = useRef(false);
  const again = useRef(false);
  const latest = useRef(calendar);
  latest.current = calendar;

  // Re-run when the saved dates change (JSON keeps it to real changes).
  const calendarKey = JSON.stringify(calendar);

  useEffect(() => {
    if (!allowed || loading) return;
    // A date saved while a check is running gets one more run afterwards.
    if (running.current) { again.current = true; return; }

    const run = async () => {
      running.current = true;
      try {
        const active = await queryDocuments<LifecycleStudent>("students", [
          { field: "status", operator: "==", value: "Active" },
        ]);
        const moved = await autoCompleteFinalClass(active, latest.current);
        if (moved.length > 0) {
          toast({
            title: `${moved.length} Class 12 student${moved.length > 1 ? "s" : ""} moved to Alumni`,
            description: "Their completion date has passed. See Admin → Alumni.",
          });
        }
      } catch (err) {
        console.error("[AutoAlumni] year-end check failed:", err);
      } finally {
        running.current = false;
        if (again.current) { again.current = false; void run(); }
      }
    };
    void run();
  }, [allowed, loading, calendarKey]);

  return null;
}
