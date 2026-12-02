"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { MARK_PRINT_CSS, MarkListBody, MarkListHeader, printElement } from "./MarkListSheet";
import type { MarkListRow } from "./markList";

// Print just the open mark list (see printElement in MarkListSheet).
function printMarkList() {
  const target = document.getElementById("mark-list-detail");
  if (target) printElement(target);
}

export default function MarkListDialog({ row, onClose }: { row: MarkListRow | null; onClose: () => void }) {

  return (
    <Dialog open={!!row} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent
        id="mark-list-detail"
        className="max-w-4xl max-h-[90vh] overflow-y-auto p-0 gap-0 bg-white [&>button]:text-white print:[&>button]:hidden"
      >
        <style>{MARK_PRINT_CSS}</style>
        {row && (
          <>
            {/* Same sheet wrapper as bulk print, so both print the same way */}
            <div className="mark-sheet-page">
              <MarkListHeader
                title={
                  <DialogTitle className="text-sm font-semibold tracking-wide text-blue-100">
                    STUDENT MARK LIST
                  </DialogTitle>
                }
              />
              <MarkListBody row={row} />
            </div>

            <div className="bg-slate-50 border-t px-6 py-3 flex justify-end print:hidden">
              <Button className="bg-[#1E2A4A] hover:bg-[#0D7C8F] gap-2" onClick={printMarkList}>
                <Printer className="h-4 w-4" /> Print Mark List
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
