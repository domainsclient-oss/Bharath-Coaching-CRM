import { redirect } from "next/navigation";

/**
 * "Balance / Due Fees" was merged into Collect Fees, which now shows overdue
 * dues and has the WhatsApp Remind button. Kept as a redirect for old links.
 */
export default function BalanceFeesRedirect() {
  redirect("/admin/fees/collect");
}
