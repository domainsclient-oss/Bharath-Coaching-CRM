"use client";

/**
 * Safety net for a page that freezes after closing a popup.
 *
 * Radix modal layers (Dialog, AlertDialog, Sheet, DropdownMenu, Select,
 * Popover) set `pointer-events: none` on <body> while open and remove it when
 * they close. This app has two versions of Radix's layer package installed
 * (1.1.11 for Dialog, 1.1.5 for Select / Menu / Popover / AlertDialog …), so
 * when they are combined — e.g. a Select inside a Dialog — the lock is
 * sometimes not removed on close and the whole page stays unclickable until a
 * reload.
 *
 * This watches <body>: whenever it is locked but no modal layer is actually
 * open, the stale lock is released (same as lib/release-ui-lock).
 */

import { useEffect } from "react";
import { releaseUiLock } from "@/lib/release-ui-lock";

/** Anything that legitimately keeps the page locked while it is open. */
const OPEN_LAYER = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="menu"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
  "[data-radix-popper-content-wrapper]",
].join(",");

export function isPageStuck(doc: Document = document): boolean {
  const locked = doc.body.style.pointerEvents === "none" || doc.body.hasAttribute("data-scroll-locked");
  return locked && !doc.querySelector(OPEN_LAYER);
}

export function UiLockGuard() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Check a little after things settle, so close animations can finish and
    // a layer opening in the same moment is already in the page.
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (isPageStuck()) releaseUiLock(); }, 350);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      attributes: true, attributeFilter: ["style", "data-scroll-locked"], childList: true,
    });
    // A click on a frozen page is the clearest sign — check then too.
    document.addEventListener("pointerdown", schedule, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", schedule, true);
      if (timer) clearTimeout(timer);
    };
  }, []);
  return null;
}
