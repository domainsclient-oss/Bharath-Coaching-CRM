/**
 * Admin navigation tree — the single source of truth for the sidebar and for
 * the header's global search. Both render from this list and apply the same
 * `hasAccess` role gating, so a route can never appear in one and not the other.
 */

import type { ComponentType } from 'react';
import { STUDENT_DELETE_ENABLED } from '@/config/studentBin';
import {
  Banknote, BarChart3, BookMarked, BookOpen, Building2, ClipboardList, FlaskConical, Globe, GraduationCap, IndianRupee, LayoutDashboard, Library, Megaphone, MessageSquare, Package, PenLine, Settings, Trash2, UserCog, Users, Video
} from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface FlatNavItem {
  href: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  roles?: string[];
}

export interface SubNavItem {
  href: string;
  label: string;
  roles?: string[];
}

export interface FlatSection {
  label: null;
  roles?: string[];
  items: FlatNavItem[];
}

export interface GroupSection {
  label: string;
  icon?: ComponentType<{ className?: string }>;
  roles?: string[];
  items: SubNavItem[];
}

export type NavSection = FlatSection | GroupSection;

// ─── Nav structure ────────────────────────────────────────────────────────────

export const navSections: NavSection[] = [
  {
    label: null,
    items: [
      { href: '/admin/dashboard', icon: LayoutDashboard, label: 'Dashboard', roles: ['super_admin', 'admin', 'teacher'] },
    ],
  },
  {
    label: 'Students Records',
    icon: Users,
    roles: ['super_admin', 'admin', 'teacher'],
    items: [
      { href: '/admin/students', label: 'All Students' },
      { href: '/admin/students/application', label: 'View Application', roles: ['super_admin', 'admin'] },
      { href: '/admin/students/discontinued', label: 'Discontinued', roles: ['super_admin', 'admin'] },
    ],
  },
  {
    label: 'Academics',
    icon: BookOpen,
    roles: ['super_admin', 'admin', 'teacher'],
    items: [
      { href: '/admin/academics/classes', label: 'Classes & Subjects', roles: ['super_admin', 'admin'] },
      { href: '/admin/academics/teachers', label: 'Assign Class Teachers', roles: ['super_admin', 'admin'] },
      { href: '/admin/academics/class-timetable', label: 'Class Timetable' },
      { href: '/admin/academics/teacher-timetable', label: 'Teacher Timetable' },
      { href: '/admin/academics/monthly-report', label: 'Monthly Report', roles: ['super_admin', 'admin', 'teacher'] },
    ],
  },
  {
    label: 'Attendance',
    icon: ClipboardList,
    roles: ['super_admin', 'admin', 'teacher'],
    items: [
      { href: '/admin/attendance/students', label: 'Student Attendance' },
      // Staff Attendance lives under Human Resource (one menu entry for one page).
    ],
  },
  {
    // One home for every online-session screen. The G Meet pages used to sit in
    // a section of their own, but they read and write the same `onlineClasses`
    // collection, so they are submenus here rather than a parallel menu.
    label: 'Online Classes',
    icon: Video,
    roles: ['super_admin', 'admin', 'teacher'],
    items: [
      { href: '/admin/online-classes', label: 'Live Classes' },
      { href: '/admin/online-classes/attendance', label: 'Students Attendance' },
      { href: '/admin/online-classes/timetable', label: 'Online Timetable' },
    ],
  },
  {
    label: 'Front Office',
    icon: Building2,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/leads', label: 'Lead Pipeline' },
      { href: '/admin/leads/phone-log', label: 'Phone Call Log' },
      { href: '/admin/leads/reminders', label: 'Lead Reminder' },
      { href: '/admin/leads/website-enquiry', label: 'Website Leads' },
      { href: '/admin/leads/report', label: 'Detailed Report' },
    ],
  },
  {
    label: null,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/leads/sources', icon: Megaphone, label: 'Lead Sources' },
    ],
  },
  {
    label: 'Fees',
    icon: IndianRupee,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/fees/collect', label: 'Collect Fees' },
      { href: '/admin/fees/reminder', label: 'Fees Reminder' },
      // One-to-One fees and overdue aging are filters on Collect Fees (Fee Type / Overdue).
      { href: '/admin/fees/receipt', label: 'Fees Receipt' },
      { href: '/admin/fees/analytics', label: 'Fees Analytics', roles: ['super_admin'] },
    ],
  },
  {
    label: 'Examination',
    icon: PenLine,
    roles: ['super_admin', 'admin', 'teacher'],
    items: [
      { href: '/admin/examination', label: 'Exam Schedule' },
      { href: '/admin/examination/marks', label: 'Mark Entry' },
      { href: '/admin/examination/student-marks', label: 'Student Mark List' },
      { href: '/admin/examination/report', label: 'Report' },
    ],
  },
  {
    label: 'Online Assessment',
    icon: FlaskConical,
    roles: ['super_admin', 'admin', 'teacher'],
    items: [
      { href: '/admin/assessment/create', label: 'Online Exam' },
      { href: '/admin/assessment/question-bank', label: 'Question Bank' },
    ],
  },
  {
    label: 'Human Resource',
    icon: UserCog,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/hr', label: 'Staff Directory' },
      { href: '/admin/attendance/staff', label: 'Staff Attendance' },
      { href: '/admin/hr/payroll', label: 'Pay Roll' },
    ],
  },
  {
    label: 'Alumni',
    icon: GraduationCap,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/alumni',          label: 'Alumni Records' },
      { href: '/admin/alumni/whatsapp', label: 'WhatsApp Alumni' },
    ],
  },
  {
    label: 'Inventory',
    icon: Package,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/inventory/store',      label: 'Item Store' },
      { href: '/admin/inventory/issue',      label: 'Issue Item' },
      { href: '/admin/inventory/stock',      label: 'Add Item Stock' },
      { href: '/admin/inventory/categories', label: 'Item Category' },
    ],
  },
  {
    label: 'Library',
    icon: Library,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/library/books', label: 'Book List' },
      { href: '/admin/library/issue', label: 'Book Issue / Return' },
    ],
  },
  {
    // One page: summary, categories and the full searchable list (Search Expenses was merged in).
    label: null,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/expenditure', icon: Banknote, label: 'Expenditure' },
    ],
  },
  {
    label: 'Website Download Center',
    icon: Globe,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/website/uploads', label: 'Upload Content' },
      { href: '/admin/website/gallery', label: 'Gallery' },
      { href: '/admin/website/downloads', label: 'Download Report' },
      { href: '/admin/website/events', label: 'Events' },
      { href: '/admin/website/news', label: 'News' },
      { href: '/admin/website/banners', label: 'Banner Images' },
    ],
  },
  {
    label: 'Teaching Plans',
    icon: BookMarked,
    roles: ['super_admin', 'admin', 'teacher'],
    items: [
      { href: '/admin/teaching-plans', label: 'Lesson Plans' },
      { href: '/admin/teaching-plans/homework', label: 'Homework' },
      { href: '/admin/teaching-plans/study-materials', label: 'Study Materials' },
      { href: '/admin/teaching-plans/work-done', label: 'Daily Work Done' },
    ],
  },
  {
    label: 'WhatsApp',
    icon: MessageSquare,
    roles: ['super_admin', 'admin'],
    items: [
      { href: '/admin/whatsapp', label: 'Broadcast & Schedule' },
      { href: '/admin/whatsapp/templates', label: 'Message Templates' },
    ],
  },
  {
    // One entry: the Reports page shows every report as a card.
    label: null,
    items: [
      { href: '/admin/reports', icon: BarChart3, label: 'Reports', roles: ['super_admin', 'admin', 'teacher'] },
    ],
  },
  {
    label: null,
    items: [
      // Hidden while student delete is switched off (config/studentBin).
      ...(STUDENT_DELETE_ENABLED ? [{ href: '/admin/students/bin', icon: Trash2, label: 'Bin', roles: ['super_admin', 'admin'] }] : []),
      { href: '/admin/settings', icon: Settings, label: 'Settings', roles: ['super_admin'] },
    ],
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function hasAccess(roles: string[] | undefined, userRole: string) {
  if (!roles) return true;
  return roles.includes(userRole);
}

// ─── Sidebar grouping ─────────────────────────────────────────────────────────
// The sidebar shows the modules above inside a few top-level groups. Groups
// only arrange modules — routes, icons and role gating still come from
// `navSections`, so global search and the sidebar can't drift apart.
//
// A module is referred to by its section label (e.g. 'Fees') or, for a single
// link without a section label, by the link's label (e.g. 'Dashboard').

export interface NavGroupDef {
  id: string;
  label: string;
  /** Always open, no collapse toggle (used for Overview). */
  pinned?: boolean;
  modules: string[];
}

export const navGroups: NavGroupDef[] = [
  { id: 'overview', label: 'Overview', pinned: true, modules: ['Dashboard'] },
  {
    id: 'students', label: 'Student Management',
    modules: ['Students Records', 'Attendance', 'Academics', 'Examination', 'Online Assessment', 'Online Classes', 'Alumni'],
  },
  { id: 'administration', label: 'Administration', modules: ['Front Office', 'Human Resource', 'Inventory', 'Library'] },
  { id: 'finance', label: 'Finance & Operations', modules: ['Fees', 'Expenditure', 'Lead Sources'] },
  { id: 'communication', label: 'Communication & Resources', modules: ['Teaching Plans', 'WhatsApp', 'Website Download Center'] },
  { id: 'system', label: 'System', modules: ['Reports', 'Bin', 'Settings'] },
];

/** One sidebar entry: either a direct link (`href`) or a module with sub-pages (`items`). */
export interface NavModule {
  key: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  href?: string;
  items: SubNavItem[];
}

export interface NavGroup {
  id: string;
  label: string;
  pinned: boolean;
  modules: NavModule[];
}

/** Every module the role may see, in `navSections` order. */
function visibleModules(userRole: string): NavModule[] {
  const out: NavModule[] = [];
  navSections.forEach(section => {
    if (!hasAccess(section.roles, userRole)) return;
    if (section.label === null) {
      section.items.forEach(item => {
        if (hasAccess(item.roles, userRole)) out.push({ key: item.label, label: item.label, icon: item.icon, href: item.href, items: [] });
      });
      return;
    }
    const items = section.items.filter(item => hasAccess(item.roles, userRole));
    if (items.length) out.push({ key: section.label, label: section.label, icon: section.icon, items });
  });
  return out;
}

/**
 * The sidebar tree for a role: groups → modules → sub-pages, empty groups
 * dropped. A module not listed in `navGroups` lands in a trailing "More" group,
 * so adding a section to `navSections` can never make it unreachable.
 */
export function buildNavTree(userRole: string): NavGroup[] {
  const modules = visibleModules(userRole);
  const byKey = new Map(modules.map(m => [m.key, m]));
  const placed = new Set<string>();
  const groups: NavGroup[] = navGroups.map(g => ({
    id: g.id,
    label: g.label,
    pinned: !!g.pinned,
    modules: g.modules.flatMap(key => {
      const m = byKey.get(key);
      if (!m) return [];
      placed.add(key);
      return [m];
    }),
  }));
  const rest = modules.filter(m => !placed.has(m.key));
  if (rest.length) groups.push({ id: 'more', label: 'More', pinned: false, modules: rest });
  return groups.filter(g => g.modules.length > 0);
}

/** Every link in a module (a direct link counts as one). */
export const moduleHrefs = (m: NavModule): string[] => (m.href ? [m.href] : m.items.map(i => i.href));

/**
 * The one link that best matches the current page: an exact match, otherwise
 * the longest link the path sits under (so /admin/students/bin highlights
 * "Bin", not "All Students").
 */
export function findActiveHref(hrefs: string[], pathname: string): string | null {
  if (hrefs.includes(pathname)) return pathname;
  return hrefs
    .filter(h => pathname.startsWith(h + '/'))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}
