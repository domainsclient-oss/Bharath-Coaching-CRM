"use client";

/**
 * Pagination for long report tables.
 *
 *   const pg = usePaged(rows);                  // 25 per page by default
 *   pg.items.map(...)                            // rows for this page
 *   <TablePager pager={pg} />                    // under the table
 *
 * The page resets to 1 whenever the list itself changes length or the
 * caller's `resetKey` changes (e.g. filters), so a filter never lands on an
 * empty page. The pager hides itself when everything fits on one page.
 */

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const PAGE_SIZES = [25, 50, 100] as const;

export interface Paged<T> {
  items: T[];
  page: number;          // 0-based
  pageSize: number;
  total: number;
  totalPages: number;
  start: number;         // index of the first row on this page (0-based)
  end: number;           // one past the last row
  setPage: (p: number) => void;
  setPageSize: (n: number) => void;
}

export function usePaged<T>(rows: T[], initialSize = 25, resetKey?: unknown): Paged<T> {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(initialSize);
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => { setPage(0); }, [resetKey, pageSize, total]);
  const safePage = Math.min(page, totalPages - 1);

  return useMemo(() => {
    const start = safePage * pageSize;
    const end = Math.min(start + pageSize, total);
    return {
      items: rows.slice(start, end), page: safePage, pageSize, total, totalPages, start, end,
      setPage: (p: number) => setPage(Math.max(0, Math.min(totalPages - 1, p))),
      setPageSize,
    };
  }, [rows, safePage, pageSize, total, totalPages]);
}

export function TablePager<T>({ pager, className, label = "rows" }: { pager: Paged<T>; className?: string; label?: string }) {
  const { page, pageSize, total, totalPages, start, end, setPage, setPageSize } = pager;
  if (total <= PAGE_SIZES[0]) return null;
  return (
    <div className={cn("print-hide flex flex-wrap items-center justify-between gap-3 border-t bg-slate-50 px-4 py-2.5 text-xs text-muted-foreground", className)}>
      <span>
        Showing <span className="font-semibold text-[#1E2A4A]">{start + 1}–{end}</span> of{" "}
        <span className="font-semibold text-[#1E2A4A]">{total}</span> {label}
      </span>
      <div className="flex items-center gap-2">
        <span className="hidden sm:inline">Rows per page</span>
        <Select value={String(pageSize)} onValueChange={v => setPageSize(Number(v))}>
          <SelectTrigger className="h-8 w-[72px] bg-white text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{PAGE_SIZES.map(n => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="outline" size="sm" className="h-8 gap-1 bg-white" onClick={() => setPage(page - 1)} disabled={page === 0}>
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Button>
        <span className="whitespace-nowrap">Page <span className="font-semibold text-[#1E2A4A]">{page + 1}</span> of {totalPages}</span>
        <Button variant="outline" size="sm" className="h-8 gap-1 bg-white" onClick={() => setPage(page + 1)} disabled={page >= totalPages - 1}>
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
