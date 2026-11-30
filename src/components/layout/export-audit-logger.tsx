"use client";

/**
 * Records every file download in the admin area as an "Export" audit entry
 * (Reports → Audit Trail). All exports — CSV, PDF, ZIP, receipts — end in a
 * click on a link with a `download` name, so watching that one spot covers
 * every page, including ones added later, without touching each button.
 */

import { useEffect } from "react";
import { getAuditUser, logAudit } from "@/lib/auditLogger";

/** "/admin/reports/finance" → "Reports / Finance" */
function moduleFromPath(path: string): string {
  const parts = path.replace(/^\/admin\/?/, "").split("/").filter(p => p && !/^[A-Za-z0-9]{15,}$/.test(p));
  if (!parts.length) return "Dashboard";
  return parts.slice(0, 2).map(p => p.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase())).join(" / ");
}

export function ExportAuditLogger() {
  useEffect(() => {
    const original = HTMLAnchorElement.prototype.click;
    let last = { name: "", at: 0 };
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      try {
        const name = this.getAttribute("download");
        // Only real file downloads (generated files), and one entry per click even if code clicks twice.
        if (name && /^(blob:|data:)/.test(this.href) && !(last.name === name && Date.now() - last.at < 2000)) {
          last = { name, at: Date.now() };
          const who = getAuditUser();
          logAudit({
            user: who?.name ?? "Unknown", role: who?.role ?? "", action: "Export",
            module: moduleFromPath(window.location.pathname),
            details: `Downloaded "${name}" from ${window.location.pathname}`,
            branchId: who?.branchId ?? "",
          });
        }
      } catch { /* logging must never block the download */ }
      return original.call(this);
    };
    return () => { HTMLAnchorElement.prototype.click = original; };
  }, []);
  return null;
}
