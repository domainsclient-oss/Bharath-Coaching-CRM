import { redirect } from "next/navigation";

/**
 * "Staff Report Monthly" was merged into Pay Roll: the View icon shows each
 * staff member's month (attendance, leave, salary, payment) and Export CSV
 * downloads the month. Kept as a redirect for old links.
 */
export default function StaffMonthlyReportRedirect() {
  redirect("/admin/hr/payroll");
}
