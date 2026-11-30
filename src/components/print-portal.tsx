"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Prints `children` on their own, as a clean document.
 *
 * The content is rendered straight into <body>, outside the app shell, and is
 * hidden on screen. While printing, everything else in <body> is display:none,
 * so the page's scroll containers (and their scrollbars), the sidebar and the
 * hidden layout never reach the paper or push content onto extra pages.
 *
 * Mount it only while its content is the thing to print — two at once would
 * both print.
 */
export function PrintPortal({ children, landscape = false, margin = "10mm" }: {
  children: ReactNode;
  landscape?: boolean;
  margin?: string;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const el = document.createElement("div");
    el.className = "print-portal";
    document.body.appendChild(el);
    setHost(el);
    return () => { el.remove(); };
  }, []);

  if (!host) return null;

  return createPortal(
    <>
      <style>{`
        .print-portal { display: none; }
        @media print {
          @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: ${margin}; }
          html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
          body > *:not(.print-portal) { display: none !important; }
          .print-portal { display: block !important; }
          .print-portal, .print-portal * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      {children}
    </>,
    host,
  );
}
