"use client";

/**
 * Everyone the WhatsApp screens can message, and the groups they fall into.
 *
 * Recipients come from two places:
 *   - Students (active only): the WhatsApp, father's and mother's numbers
 *     entered on the student form. When two of them are the same number
 *     (WhatsApp is usually "same as father's"), it is one row, not two.
 *   - Saved contacts (`whatsappContacts`): numbers added by hand on the page.
 *
 * Groups:
 *   - Class groups, automatic: every number of every student in the class.
 *   - Saved groups (`whatsappGroups`): a named list of members picked on the
 *     page, e.g. "Class 10 Parents".
 *   - Older contacts carry a free-text `group`; those still work as groups.
 *
 * Members are stored by a stable key (`stu:<studentId>:<kind>` or
 * `contact:<id>`), never by number, so editing a student's mobile number
 * keeps them in their groups.
 */

import { useMemo } from "react";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";

export type NumberKind = "whatsapp" | "father" | "mother";
export const NUMBER_KINDS: { kind: NumberKind; label: string }[] = [
  { kind: "whatsapp", label: "WhatsApp" },
  { kind: "father",   label: "Father" },
  { kind: "mother",   label: "Mother" },
];

export interface Recipient {
  /** Unique row id. */
  id: string;
  /** Member keys this row answers to (several when numbers were merged). */
  keys: string[];
  source: "student" | "contact";
  /** Student rows: which numbers this is. */
  kinds: NumberKind[];
  /** Student name, or the contact's name. */
  name: string;
  /** Parent's name for father/mother numbers. */
  parentName?: string;
  className?: string;
  /** As entered, for display. */
  phone: string;
  /** International digits for wa.me (e.g. 919876543210), null if not usable. */
  waPhone: string | null;
  /** Legacy free-text group on a saved contact. */
  tag?: string;
  contactId?: string;
}

export interface AudienceGroup {
  id: string;            // "class:<name>" | "saved:<docId>" | "tag:<text>"
  name: string;
  type: "class" | "saved" | "tag";
  members: Recipient[];
  /** Saved groups only. */
  docId?: string;
  memberKeys?: string[];
}

interface StudentDoc {
  id: string; name?: string; class?: string; status?: string;
  whatsapp?: string; fatherMobile?: string; motherMobile?: string; phone?: string;
  fatherName?: string; motherName?: string; parentName?: string;
}
export interface ContactDoc { id: string; name: string; phone: string; group?: string }
export interface SavedGroupDoc { id: string; name: string; members?: string[] }

/** wa.me wants the country code. Indian 10-digit numbers get 91 in front. */
export function toWaPhone(raw?: string | null): string | null {
  let d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) return "91" + d;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

export const studentKey = (studentId: string, kind: NumberKind) => `stu:${studentId}:${kind}`;
export const contactKey = (contactId: string) => `contact:${contactId}`;

export function useWhatsappAudience(branchId: string | null | undefined) {
  const { data: students, loading: l1 } = useFirestoreCollection<StudentDoc>("students", branchId);
  const { data: contacts, loading: l2 } = useFirestoreCollection<ContactDoc>("whatsappContacts", branchId);
  const { data: saved,    loading: l3 } = useFirestoreCollection<SavedGroupDoc>("whatsappGroups", branchId);

  const recipients = useMemo<Recipient[]>(() => {
    const rows: Recipient[] = [];

    students
      .filter(s => !s.status || s.status === "Active")
      .forEach(s => {
        const numbers: Record<NumberKind, string | undefined> = {
          whatsapp: s.whatsapp,
          father:   s.fatherMobile ?? s.phone,   // legacy records kept one `phone`
          mother:   s.motherMobile,
        };
        const byPhone = new Map<string, Recipient>();
        NUMBER_KINDS.forEach(({ kind }) => {
          const raw = numbers[kind]?.trim();
          const wa = toWaPhone(raw);
          if (!raw || !wa) return;
          const existing = byPhone.get(wa);
          if (existing) {
            existing.kinds.push(kind);
            existing.keys.push(studentKey(s.id, kind));
            if (!existing.parentName) existing.parentName = parentNameFor(s, kind);
            return;
          }
          byPhone.set(wa, {
            id: studentKey(s.id, kind),
            keys: [studentKey(s.id, kind)],
            source: "student",
            kinds: [kind],
            name: s.name?.trim() || "Student",
            parentName: parentNameFor(s, kind),
            className: s.class?.trim() || undefined,
            phone: raw,
            waPhone: wa,
          });
        });
        rows.push(...byPhone.values());
      });

    contacts.forEach(c => rows.push({
      id: contactKey(c.id),
      keys: [contactKey(c.id)],
      source: "contact",
      kinds: [],
      name: c.name?.trim() || "Contact",
      phone: c.phone,
      waPhone: toWaPhone(c.phone),
      tag: c.group?.trim() || undefined,
      contactId: c.id,
    }));

    return rows.sort((a, b) =>
      (a.className ?? "~").localeCompare(b.className ?? "~", undefined, { numeric: true }) ||
      a.name.localeCompare(b.name));
  }, [students, contacts]);

  const groups = useMemo<AudienceGroup[]>(() => {
    // Keyed by the label, so "10", "Class 10" and "class 10" make ONE group.
    const byClass = new Map<string, { name: string; members: Recipient[] }>();
    const byTag   = new Map<string, Recipient[]>();
    recipients.forEach(r => {
      if (r.className) {
        const name = classLabel(r.className);
        const key = name.toLowerCase();
        const g = byClass.get(key) ?? { name, members: [] };
        g.members.push(r);
        byClass.set(key, g);
      }
      if (r.tag)       byTag.set(r.tag,         [...(byTag.get(r.tag) ?? []), r]);
    });

    const classGroups: AudienceGroup[] = [...byClass.values()]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map(({ name, members }) => ({ id: `class:${name}`, name, type: "class", members }));

    const savedGroups: AudienceGroup[] = saved
      .filter(g => g.name?.trim())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(g => {
        const keys = new Set(g.members ?? []);
        return {
          id: `saved:${g.id}`, name: g.name.trim(), type: "saved", docId: g.id,
          memberKeys: g.members ?? [],
          members: recipients.filter(r => r.keys.some(k => keys.has(k))),
        };
      });

    const savedNames = new Set(savedGroups.map(g => g.name.toLowerCase()));
    const tagGroups: AudienceGroup[] = [...byTag.entries()]
      .filter(([name]) => !savedNames.has(name.toLowerCase()))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, members]) => ({ id: `tag:${name}`, name, type: "tag", members }));

    return [...classGroups, ...savedGroups, ...tagGroups];
  }, [recipients, saved]);

  return { recipients, groups, loading: l1 || l2 || l3 };
}

function parentNameFor(s: StudentDoc, kind: NumberKind): string | undefined {
  if (kind === "father") return s.fatherName?.trim() || s.parentName?.trim() || undefined;
  if (kind === "mother") return s.motherName?.trim() || undefined;
  return undefined;
}

/** "10" → "Class 10"; names that already say class/std are left alone. */
export function classLabel(name: string): string {
  return /^\d/.test(name.trim()) ? `Class ${name.trim()}` : name.trim();
}

/** "WhatsApp · Father" etc. */
export function kindsLabel(r: Recipient): string {
  if (r.source === "contact") return "Contact";
  return r.kinds.map(k => NUMBER_KINDS.find(n => n.kind === k)!.label).join(" · ");
}
