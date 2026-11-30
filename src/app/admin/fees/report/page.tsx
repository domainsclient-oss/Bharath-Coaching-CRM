import { redirect } from "next/navigation";

/** "Report & Export" was merged into Collect Fees (Export CSV, Print, Collection Rate); old links land there. */
export default function FeesReportRedirect() {
  redirect("/admin/fees/collect");
}
