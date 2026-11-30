/**
 * Leads that belong to a discontinued student (made by `ensureLeadForStudent`).
 * They are shown in red with a "Discontinued" label and are never counted as
 * new enquiries.
 */

interface LeadLike {
  status?: string;
  source?: string;
  studentId?: string;
  discontinued?: boolean;
}

/**
 * Leads made before the `discontinued` flag existed were filed as "New" with
 * source "Old Students" and a linked student. Those still count, unless the
 * student has since been reactivated (lead "Admitted").
 */
const isOlderDiscontinuedLead = (l: LeadLike) =>
  l.discontinued === undefined && l.source === "Old Students" && !!l.studentId && l.status !== "Admitted";

/** True while the lead belongs to a student who is still discontinued. */
export const isDiscontinuedLead = (l: LeadLike) =>
  l.discontinued === true || l.status === "Discontinued" || isOlderDiscontinuedLead(l);

/** Older discontinued leads still sitting in the "New" column — offered a one-click move. */
export const needsDiscontinuedMove = (l: LeadLike) => isOlderDiscontinuedLead(l) && l.status === "New";
