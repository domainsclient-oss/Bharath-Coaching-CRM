"use client";

/**
 * Smooth height expand/collapse with no measuring: the grid row animates
 * between 0fr and 1fr. Closed content is `inert`, so its links can't be
 * tabbed to or read out while hidden.
 */

import { cn } from "@/lib/utils";

export function Collapse({ open, children, className }: { open: boolean; children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        className,
      )}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
