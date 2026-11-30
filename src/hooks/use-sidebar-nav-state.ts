"use client";

/**
 * Which sidebar group and modules are expanded, remembered in localStorage.
 *
 * - Only one (non-pinned) group is open at a time.
 * - Modules inside groups open/close independently.
 * - Whenever the page changes, the group and module holding the current page
 *   are opened, so the active link is always visible.
 *
 * The first render uses only the current page (same on server and client);
 * the saved preference is applied right after mounting.
 */

import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "ba:admin-sidebar:v1";

interface Saved { openGroup: string | null; openModules: string[] }

function read(): Saved | null {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return null;
    return {
      openGroup: typeof raw.openGroup === "string" ? raw.openGroup : null,
      openModules: Array.isArray(raw.openModules) ? raw.openModules.filter((m: unknown) => typeof m === "string") : [],
    };
  } catch {
    return null;
  }
}

function write(s: Saved) {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
}

export function useSidebarNavState(active: { groupId: string | null; moduleKey: string | null; pathname: string }) {
  const [openGroup, setOpenGroup] = useState<string | null>(active.groupId);
  const [openModules, setOpenModules] = useState<string[]>(active.moduleKey ? [active.moduleKey] : []);
  const loaded = useRef(false);

  // Saved preference, with the current page's group/module forced open.
  useEffect(() => {
    const saved = read();
    if (saved) {
      setOpenGroup(active.groupId ?? saved.openGroup);
      setOpenModules(active.moduleKey && !saved.openModules.includes(active.moduleKey)
        ? [...saved.openModules, active.moduleKey]
        : saved.openModules);
    }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Navigating somewhere else reveals that page's group and module.
  useEffect(() => {
    if (!loaded.current) return;
    if (active.groupId) setOpenGroup(active.groupId);
    if (active.moduleKey) {
      const key = active.moduleKey;
      setOpenModules(prev => (prev.includes(key) ? prev : [...prev, key]));
    }
  }, [active.pathname, active.groupId, active.moduleKey]);

  useEffect(() => {
    if (loaded.current) write({ openGroup, openModules });
  }, [openGroup, openModules]);

  const toggleGroup = useCallback((id: string) => setOpenGroup(prev => (prev === id ? null : id)), []);
  const toggleModule = useCallback((key: string) =>
    setOpenModules(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])), []);

  return { openGroup, openModules, toggleGroup, toggleModule };
}
