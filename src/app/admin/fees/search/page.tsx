import { redirect } from "next/navigation";

/** "Search Fees" was merged into Collect Fees (same search + filters); old links land there. */
export default function SearchFeesRedirect() {
  redirect("/admin/fees/collect");
}
