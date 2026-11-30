/**
 * Lesson plan approval flow.
 *
 *   Draft ──Submit──▶ Pending Approval ──Approve──▶ Approved ──Mark Completed──▶ Completed
 *     ▲                     │
 *     └──── Sent Back ◀─────┘ (admin's note; teacher edits and resubmits)
 *
 * Teachers write and submit their own plans; only admins (admin / super_admin)
 * approve or send back. Status is changed only by these actions — there is no
 * free Status field — so a teacher cannot approve their own plan.
 */

export const PLAN_STATUSES = ["Draft", "Pending Approval", "Sent Back", "Approved", "Completed"] as const;
export type PlanStatus = typeof PLAN_STATUSES[number];

export interface PlanLike {
  status?: string;
  teacher?: string;
  /** Staff record of the teacher the plan is for */
  teacherId?: string;
  /** users.uid of whoever created it */
  createdBy?: string;
}

export interface Viewer {
  uid?: string;
  role?: string;
  /** The viewer's own staff record (teachers) */
  staffId?: string;
  staffName?: string;
}

export const STATUS_COLORS: Record<string, string> = {
  Draft:              "bg-yellow-100 text-yellow-700",
  "Pending Approval": "bg-orange-100 text-orange-700",
  "Sent Back":        "bg-red-100 text-red-700",
  Approved:           "bg-green-100 text-green-700",
  Completed:          "bg-blue-100 text-blue-700",
};

export const isAdminRole = (role?: string) => role === "admin" || role === "super_admin";

/** Is this the viewer's own plan? */
export function ownsPlan(p: PlanLike, v: Viewer): boolean {
  if (p.createdBy && v.uid && p.createdBy === v.uid) return true;
  if (p.teacherId && v.staffId) return p.teacherId === v.staffId;
  // Older plans: matched by the teacher's name.
  return !!v.staffName && !!p.teacher && p.teacher.trim().toLowerCase() === v.staffName.trim().toLowerCase();
}

const status = (p: PlanLike): PlanStatus => (PLAN_STATUSES as readonly string[]).includes(p.status ?? "") ? p.status as PlanStatus : "Draft";

export const can = {
  /** Change the plan's content. */
  edit: (p: PlanLike, v: Viewer) =>
    isAdminRole(v.role) || (ownsPlan(p, v) && ["Draft", "Sent Back", "Pending Approval"].includes(status(p))),
  /** Teacher sends it to the admin. */
  submit: (p: PlanLike, v: Viewer) =>
    !isAdminRole(v.role) && ownsPlan(p, v) && ["Draft", "Sent Back"].includes(status(p)),
  /** Admin approves or sends back (a draft the admin wrote can be approved directly). */
  review: (p: PlanLike, v: Viewer) =>
    isAdminRole(v.role) && ["Pending Approval", "Draft", "Sent Back"].includes(status(p)),
  /** After teaching: only approved plans. */
  complete: (p: PlanLike, v: Viewer) =>
    status(p) === "Approved" && (isAdminRole(v.role) || ownsPlan(p, v)),
  delete: (p: PlanLike, v: Viewer) =>
    isAdminRole(v.role) || (ownsPlan(p, v) && ["Draft", "Sent Back"].includes(status(p))),
};

// ─── Bell notifications ───────────────────────────────────────────────────────

export interface PlanForAlert extends PlanLike {
  id: string;
  title: string;
  className?: string;
  subject?: string;
  submittedAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
}

export interface PlanAlert {
  id: string;            // stable: changes when the plan is resubmitted / re-reviewed
  severity: "urgent" | "warning" | "info";
  title: string;
  description: string;
  href: string;
  timestamp: number;
}

/** How long a teacher keeps seeing "approved / sent back". */
export const REVIEW_ALERT_DAYS = 14;

/**
 * Admins: every plan waiting for approval.
 * Teachers: their own plans approved or sent back in the last 14 days.
 */
export function lessonPlanAlerts(plans: PlanForAlert[], v: Viewer, now = Date.now()): PlanAlert[] {
  const where = (p: PlanForAlert) => [p.className, p.subject].filter(Boolean).join(" ");
  if (isAdminRole(v.role)) {
    return plans
      .filter(p => p.status === "Pending Approval")
      .map(p => ({
        id: `lessonplan:pending:${p.id}:${p.submittedAt ?? ""}`,
        severity: "warning" as const,
        title: "Lesson plan waiting for approval",
        description: `${p.teacher || "A teacher"} — ${where(p) ? `${where(p)}: ` : ""}${p.title}`,
        href: "/admin/teaching-plans?status=Pending%20Approval",
        timestamp: p.submittedAt ? Date.parse(p.submittedAt) : 0,
      }));
  }
  if (v.role !== "teacher") return [];
  const since = now - REVIEW_ALERT_DAYS * 86_400_000;
  return plans
    .filter(p => (p.status === "Approved" || p.status === "Sent Back") && ownsPlan(p, v)
      && !!p.reviewedAt && Date.parse(p.reviewedAt) >= since)
    .map(p => {
      const approved = p.status === "Approved";
      return {
        id: `lessonplan:review:${p.id}:${p.reviewedAt}`,
        severity: approved ? "info" as const : "urgent" as const,
        title: approved ? "Lesson plan approved" : "Lesson plan sent back",
        description: approved
          ? `${p.title}${p.reviewedBy ? ` — approved by ${p.reviewedBy}` : ""}`
          : `${p.title} — ${p.reviewNote || "please review and resubmit"}`,
        href: `/admin/teaching-plans?status=${encodeURIComponent(p.status!)}`,
        timestamp: Date.parse(p.reviewedAt!),
      };
    });
}
