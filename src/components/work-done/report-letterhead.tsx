"use client";

/**
 * Letterhead + footer shared by the Work Done reports (daily, monthly, yearly),
 * so every downloaded PDF looks the same: logo, centre contacts, report title,
 * details block, and a signature footer.
 */

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useSettings } from "@/context/SettingsContext";
import { downloadElementAsPdf } from "@/lib/domToPdf";

export const NAVY = "#1E2A4A";
export const TEAL = "#0D7C8F";
export const GOLD = "#E8A020";

/** Print rules every report adds: keep brand colours and lay out on A4. */
export const reportPrintCss = (printId: string, orientation: "portrait" | "landscape" = "portrait") => `
/* Same compact look while "Download PDF" captures the report (class added during capture). */
#${printId}.pdf-capture th { height: auto !important; padding: 6px 8px !important; font-size: 10px !important; text-transform: uppercase; letter-spacing: .04em; color: #64748b !important; font-weight: 600 !important; }
#${printId}.pdf-capture td { padding: 6px 8px !important; }
#${printId}.pdf-capture .recharts-tooltip-wrapper { display: none !important; }
@media print {
  @page { size: A4 ${orientation}; margin: 10mm 10mm 12mm; }
  body * { visibility: hidden; }
  #${printId}, #${printId} * { visibility: visible; }
  #${printId} {
    position: absolute; left: 0; top: 0; width: 100%;
    padding: 0 !important; margin: 0 !important; box-shadow: none !important; border-radius: 0 !important;
  }
  #${printId}, #${printId} * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  #${printId} .report-block { break-inside: avoid; }
  #${printId} tr { break-inside: avoid; }
  #${printId} thead { display: table-header-group; }
  #${printId} .no-print { display: none !important; }
  /* Compact tables on paper. */
  #${printId} th { height: auto !important; padding: 6px 8px !important; font-size: 10px !important; text-transform: uppercase; letter-spacing: .04em; color: #64748b !important; font-weight: 600 !important; }
  #${printId} td { padding: 6px 8px !important; }
  /* Wide charts shrink to the page instead of being cut off. */
  #${printId} .recharts-wrapper { max-width: 100% !important; height: auto !important; }
  #${printId} .recharts-surface { max-width: 100%; height: auto; }
  #${printId} .recharts-tooltip-wrapper { display: none !important; }
}`;

export interface MetaItem { label: string; value: string }

export function ReportLetterhead({ title, subtitle, meta }: { title: string; subtitle?: string; meta: MetaItem[] }) {
  const { settings } = useSettings();
  const contacts = [settings.contactPhone, settings.contactEmail].filter(Boolean).join("  ·  ");

  return (
    <header className="report-block">
      {/* Brand band */}
      <div className="h-1.5 w-full rounded-t-md" style={{ background: `linear-gradient(90deg, ${NAVY} 0%, ${TEAL} 70%, ${GOLD} 100%)` }} />

      <div className="flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-4 px-1 pt-4 pb-3">
        {/* Logo + centre contacts */}
        <div className="flex items-center gap-4 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/Logo-bcc.webp" alt={settings.appName || "Logo"} className="h-16 w-auto object-contain flex-shrink-0" />
          <div className="min-w-0 border-l pl-4" style={{ borderColor: "#E2E8F0" }}>
            {settings.address && <p className="text-[11px] leading-snug text-slate-600">{settings.address}</p>}
            {contacts && <p className="text-[11px] leading-snug text-slate-500 mt-0.5">{contacts}</p>}
          </div>
        </div>

        {/* Report title */}
        <div className="sm:text-right print:text-right flex-shrink-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: TEAL }}>Official Report</p>
          <h1 className="text-lg font-bold leading-tight" style={{ color: NAVY }}>{title}</h1>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
      </div>

      {/* Details strip */}
      <div className="grid gap-px overflow-hidden rounded-md border" style={{ gridTemplateColumns: `repeat(${meta.length}, minmax(0, 1fr))`, background: "#E2E8F0", borderColor: "#E2E8F0" }}>
        {meta.map(m => (
          <div key={m.label} className="bg-slate-50 px-3 py-2">
            <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">{m.label}</p>
            <p className="text-xs font-semibold truncate" style={{ color: NAVY }}>{m.value}</p>
          </div>
        ))}
      </div>
    </header>
  );
}

/** Section heading with a brand accent bar. */
export function ReportSection({ title, right }: { title: string; right?: string }) {
  return (
    <div className="pdf-keep-next flex items-end justify-between gap-2 border-b pb-1.5 mb-2" style={{ borderColor: "#E2E8F0" }}>
      <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide" style={{ color: NAVY }}>
        <span className="inline-block h-4 w-1 rounded-full" style={{ background: TEAL }} />
        {title}
      </h2>
      {right && <span className="text-[11px] text-slate-500">{right}</span>}
    </div>
  );
}

/** Summary figure tile. */
export function StatTile({ label, value, accent = TEAL }: { label: string; value: string | number; accent?: string }) {
  return (
    <div className="rounded-md border bg-white px-3 py-2.5" style={{ borderColor: "#E2E8F0", borderTop: `3px solid ${accent}` }}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="text-2xl font-bold leading-tight" style={{ color: NAVY }}>{value}</p>
    </div>
  );
}

/** Signatures + generated stamp. */
export function ReportFooter() {
  const { settings } = useSettings();
  const stamp = new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <footer className="report-block pt-6">
      <div className="grid grid-cols-2 gap-10 px-2">
        {["Prepared by", "Principal / Director"].map(l => (
          <div key={l} className="text-center">
            <div className="h-10 border-b" style={{ borderColor: "#94A3B8" }} />
            <p className="mt-1 text-[11px] text-slate-500">{l}</p>
          </div>
        ))}
      </div>
      <div className="mt-5 flex items-center justify-between border-t pt-2 text-[10px] text-slate-400" style={{ borderColor: "#E2E8F0" }}>
        <span>{settings.appName || "Bharath Coaching Centre"}</span>
        <span>Generated {stamp}</span>
      </div>
    </footer>
  );
}

/**
 * Saves the report (the element with `targetId`) as a .pdf file — no print dialog.
 * Falls back to the print dialog only if the browser can't render it.
 */
export function DownloadPdfButton({ targetId, fileName, disabled }: { targetId: string; fileName: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const el = document.getElementById(targetId);
    if (!el) return;
    setBusy(true);
    try {
      await downloadElementAsPdf(el, fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`);
      toast({ title: "PDF downloaded", description: fileName });
    } catch (err) {
      console.error("PDF download failed:", err);
      toast({ title: "Could not create the PDF here", description: "Opening the print window instead — choose “Save as PDF”." });
      window.print();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button onClick={run} disabled={busy || disabled} className="bg-[#0D7C8F] hover:bg-[#0D7C8F]/90 gap-2">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      {busy ? "Preparing PDF…" : "Download PDF"}
    </Button>
  );
}
