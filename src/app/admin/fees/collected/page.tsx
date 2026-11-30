import { redirect } from "next/navigation";

/** "Collected Fees" was merged into Collect Fees; old links and bookmarks land there. */
export default function CollectedFeesRedirect() {
  redirect("/admin/fees/collect");
}
