"use client";

/**
 * Admin sidebar navigation: groups → modules → pages.
 *
 * Expanded sidebar: collapsible groups (one open at a time), collapsible
 * modules, a search box that filters everything. Icon-only sidebar: one icon
 * per module; a module with sub-pages opens a fly-out menu of them.
 *
 * Routes, icons and role gating come from `admin-nav.ts`; nothing here
 * decides who can see what.
 */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import {
  SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
  SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, SidebarSeparator, useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  buildNavTree, findActiveHref, moduleHrefs, type NavGroup, type NavModule,
} from "@/components/layout/admin-nav";
import { useSidebarNavState } from "@/hooks/use-sidebar-nav-state";
import { Collapse } from "./collapse";

// ─── Search ───────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Keep what matches the query. A matching group or module keeps all its pages;
 * otherwise only the matching pages are kept.
 */
function filterTree(tree: NavGroup[], query: string): NavGroup[] {
  const q = norm(query);
  if (!q) return tree;
  return tree.flatMap(group => {
    if (norm(group.label).includes(q)) return [group];
    const modules = group.modules.flatMap(m => {
      if (norm(m.label).includes(q)) return [m];
      const items = m.items.filter(i => norm(i.label).includes(q));
      return items.length ? [{ ...m, items }] : [];
    });
    return modules.length ? [{ ...group, modules }] : [];
  });
}

// ─── Styles (existing sidebar palette) ────────────────────────────────────────

const ACTIVE_LINK = "bg-[#0D7C8F]/10 text-[#0D7C8F] font-semibold hover:bg-[#0D7C8F]/15 hover:text-[#0D7C8F]";
const IDLE_MODULE = "text-[#1E2A4A] hover:bg-slate-100 hover:text-[#0D7C8F]";
const IDLE_SUB    = "text-slate-500 hover:bg-slate-100 hover:text-[#0D7C8F]";

// ─── Component ────────────────────────────────────────────────────────────────

export function SidebarNav({ userRole }: { userRole: string }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { state, isMobile, setOpen, setOpenMobile } = useSidebar();
  const iconOnly = state === "collapsed" && !isMobile;

  const tree = useMemo(() => buildNavTree(userRole), [userRole]);

  // The current page's link, module and group.
  const active = useMemo(() => {
    const hrefs = tree.flatMap(g => g.modules.flatMap(moduleHrefs));
    const href = findActiveHref(hrefs, pathname);
    for (const g of tree) for (const m of g.modules) {
      if (href && moduleHrefs(m).includes(href)) return { href, groupId: g.id, moduleKey: m.key };
    }
    return { href: null, groupId: null, moduleKey: null };
  }, [tree, pathname]);

  const { openGroup, openModules, toggleGroup, toggleModule } =
    useSidebarNavState({ groupId: active.groupId, moduleKey: active.moduleKey, pathname });

  const [query, setQuery] = useState("");
  const searching = !!query.trim();
  const visible = useMemo(() => filterTree(tree, query), [tree, query]);
  const searchRef = useRef<HTMLInputElement>(null);

  const afterNavigate = () => {
    setQuery("");
    if (isMobile) setOpenMobile(false);
  };

  const firstMatch = () => {
    for (const g of visible) for (const m of g.modules) {
      const href = m.href ?? m.items[0]?.href;
      if (href) return href;
    }
    return null;
  };

  // ── Icon-only sidebar ─────────────────────────────────────────────────────
  if (iconOnly) {
    return (
      <div className="flex flex-col gap-1 py-2">
        <SidebarGroup className="py-0 px-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="Search menu"
                className={IDLE_MODULE}
                onClick={() => { setOpen(true); setTimeout(() => searchRef.current?.focus(), 250); }}
              >
                <Search className="h-4 w-4" />
                <span>Search menu</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        {tree.map((group, gi) => (
          <div key={group.id}>
            {gi > 0 && <SidebarSeparator className="my-1" />}
            <SidebarGroup className="py-0 px-2">
              <SidebarMenu>
                {group.modules.map(m => (
                  <IconModule key={m.key} module={m} activeHref={active.href} isActive={active.moduleKey === m.key} onNavigate={afterNavigate} />
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </div>
        ))}
      </div>
    );
  }

  // ── Expanded sidebar ──────────────────────────────────────────────────────
  return (
    <div className="flex flex-col pb-2">
      {/* Search */}
      <div className="sticky top-0 z-10 bg-sidebar px-3 pt-2 pb-1.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter") {
                const href = firstMatch();
                if (href) { router.push(href); afterNavigate(); }
              }
            }}
            placeholder="Search menu..."
            aria-label="Search menu"
            autoCapitalize="off"
            className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-7 text-xs text-[#1E2A4A] placeholder:text-slate-400 outline-none transition-colors focus:border-[#0D7C8F] focus:ring-1 focus:ring-[#0D7C8F]/30"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-[#1E2A4A]">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {searching && visible.length === 0 && (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">No menu matches &quot;{query.trim()}&quot;</p>
      )}

      {visible.map(group => {
        // While searching, every matching group and module is shown open.
        const open = searching || group.pinned || openGroup === group.id;
        return (
          <SidebarGroup key={group.id} className="py-0 px-2">
            {group.pinned ? (
              <p className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#1E2A4A]/50">{group.label}</p>
            ) : (
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={open}
                disabled={searching}
                className={cn(
                  "mt-1 flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition-colors",
                  active.groupId === group.id ? "text-[#1E2A4A]" : "text-[#1E2A4A]/50 hover:text-[#1E2A4A]",
                )}
              >
                <span className="truncate">{group.label}</span>
                {!searching && <ChevronRight className={cn("h-3 w-3 flex-shrink-0 transition-transform duration-200", open && "rotate-90")} />}
              </button>
            )}

            <Collapse open={open}>
              <SidebarMenu className="pb-1">
                {group.modules.map(m => (
                  <ExpandedModule
                    key={m.key}
                    module={m}
                    open={searching || openModules.includes(m.key)}
                    onToggle={() => toggleModule(m.key)}
                    activeHref={active.href}
                    isActive={active.moduleKey === m.key}
                    onNavigate={afterNavigate}
                  />
                ))}
              </SidebarMenu>
            </Collapse>
          </SidebarGroup>
        );
      })}
    </div>
  );
}

// ─── Module rows ──────────────────────────────────────────────────────────────

interface ModuleProps {
  module: NavModule;
  activeHref: string | null;
  isActive: boolean;
  onNavigate: () => void;
}

function ExpandedModule({ module: m, open, onToggle, activeHref, isActive, onNavigate }: ModuleProps & { open: boolean; onToggle: () => void }) {
  const Icon = m.icon;

  if (m.href) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={false} className={isActive ? ACTIVE_LINK : IDLE_MODULE}>
          <Link href={m.href} onClick={onNavigate} aria-current={isActive ? "page" : undefined}>
            {Icon && <Icon className="h-4 w-4 flex-shrink-0" />}
            <span>{m.label}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={false}
        onClick={onToggle}
        aria-expanded={open}
        className={cn(IDLE_MODULE, isActive && "font-semibold")}
      >
        {Icon && <Icon className={cn("h-4 w-4 flex-shrink-0", isActive && "text-[#0D7C8F]")} />}
        <span className="truncate">{m.label}</span>
        <ChevronRight className={cn("ml-auto h-3.5 w-3.5 flex-shrink-0 text-slate-400 transition-transform duration-200", open && "rotate-90")} />
      </SidebarMenuButton>
      <Collapse open={open}>
        <SidebarMenuSub className="mr-0 pr-0 py-0.5">
          {m.items.map(item => {
            const current = item.href === activeHref;
            return (
              <SidebarMenuSubItem key={`${item.href}-${item.label}`}>
                <SidebarMenuSubButton asChild isActive={false} className={current ? ACTIVE_LINK : IDLE_SUB}>
                  <Link href={item.href} onClick={onNavigate} aria-current={current ? "page" : undefined}>
                    <span>{item.label}</span>
                  </Link>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            );
          })}
        </SidebarMenuSub>
      </Collapse>
    </SidebarMenuItem>
  );
}

function IconModule({ module: m, activeHref, isActive, onNavigate }: ModuleProps) {
  const Icon = m.icon;
  const cls = isActive ? ACTIVE_LINK : IDLE_MODULE;

  if (m.href) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={false} tooltip={m.label} className={cls}>
          <Link href={m.href} onClick={onNavigate} aria-current={isActive ? "page" : undefined}>
            {Icon && <Icon className="h-4 w-4" />}
            <span>{m.label}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  // Sub-pages open in a fly-out next to the icon.
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton isActive={false} tooltip={m.label} className={cls}>
            {Icon && <Icon className="h-4 w-4" />}
            <span>{m.label}</span>
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" sideOffset={8} className="min-w-48">
          <DropdownMenuLabel className="text-xs text-[#1E2A4A]">{m.label}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {m.items.map(item => {
            const current = item.href === activeHref;
            return (
              <DropdownMenuItem key={`${item.href}-${item.label}`} asChild
                className={cn("cursor-pointer text-sm", current && "bg-[#0D7C8F]/10 text-[#0D7C8F] font-semibold")}>
                <Link href={item.href} onClick={onNavigate} aria-current={current ? "page" : undefined}>{item.label}</Link>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}
