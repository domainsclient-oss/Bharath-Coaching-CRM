/**
 * How a lead source is shown on screen. The stored value never changes (old
 * leads keep matching their source); only the wording people see does.
 */
const DISPLAY: Record<string, string> = {
  "WhatsApp Enquiry": "WhatsApp Lead",
  "Student Referral": "Current Student Reference",
  "School Reference": "School Teacher Reference",
  "Old Students":     "Old Student Reference",
};

/**
 * Sources offered on the New Lead form, in this order. Values are what is
 * saved (renamed ones keep their old saved value, so existing leads still
 * match); sourceLabel() gives the wording shown. Phone Call, WhatsApp and
 * Social Media are no longer offered, but leads that have them keep them.
 */
export const LEAD_FORM_SOURCES = [
  "Walk-in",
  "Google (SEO)",
  "Meta Ads",
  "Student Referral",   // Current Student Reference
  "School Reference",   // School Teacher Reference
  "Banner / Sunpack",
  "Pamphlet",
  "Website",
  "Old Students",       // Old Student Reference
] as const;

/** Sources where we note who referred the lead. */
export const REFERRAL_SOURCES: readonly string[] = ["Student Referral", "School Reference", "Old Students"];

export const sourceLabel = (source?: string | null): string =>
  source ? DISPLAY[source] ?? source : "";
