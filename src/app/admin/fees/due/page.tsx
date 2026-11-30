import { redirect } from "next/navigation";

/**
 * "Search Due Fees" was merged into Balance Fees, and Balance Fees into
 * Collect Fees (Status filter + overdue marker + WhatsApp Remind).
 *
 * Kept as a redirect so existing bookmarks and links keep working.
 */
export default function DueFeesRedirect() {
  redirect("/admin/fees/collect");
}
