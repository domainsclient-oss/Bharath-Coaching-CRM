"use client";

import { CLASS_FILTER_OPTIONS } from "@/config/academics";
import { useState, useMemo, useRef, useEffect } from "react";
import { downloadSheetsAsPdf } from "@/lib/domToPdf";
import { toast } from "@/hooks/use-toast";
import { studentStatus } from "@/lib/studentStatus";
import Link from "next/link";
import { ChevronRight, Search, Printer, FileText, User, BookOpen, Phone, MapPin, Mail, Download, Loader2 } from "lucide-react";
import { SharedHeader } from "@/components/layout/shared-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBranch } from "@/context/BranchContext";
import { useSettings } from "@/context/SettingsContext";
import { useFirestoreCollection } from "@/hooks/useFirestoreCollection";
import { Skeleton } from "@/components/ui/skeleton";

interface Student {
  id: string;
  appNo?: string;
  rollNo?: string;
  name: string;
  class: string;
  board: string;
  mode: string;
  status: string;
  admissionDate?: string;
  school?: string;
  previousSchool?: string;
  subjects?: string[];
  /** Course fee and the handbook fee charged on admission */
  totalFee?: number | string;
  handbookFee?: number;
  /** Items given on admission, with their price (Add Student) */
  admissionItems?: { itemId: string; name: string; price: number }[];
  dob?: string;
  gender?: string;
  email?: string;
  fatherName?: string;
  fatherOccupation?: string;
  motherName?: string;
  motherOccupation?: string;
  address?: string;
  city?: string;
  pincode?: string;
  parentName?: string;
  phone?: string;
  whatsapp?: string;
  photo?: string;
  branchId: string;
}

export default function StudentApplicationFormPage() {
  const { currentBranch, branches } = useBranch();
  const { settings } = useSettings();
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  // ── Real Firestore data ───────────────────────────────────────────────────
  // Active students — status read the same way as every page ("active", "Active " count too).
  const { data: everyStudent, loading } = useFirestoreCollection<Student>("students", currentBranch);
  const allStudents = useMemo(() => everyStudent.filter(s => studentStatus(s.status) === "Active"), [everyStudent]);

  const students = useMemo(() =>
    allStudents.filter(s =>
      (classFilter === "all" || s.class === classFilter) &&
      (s.name.toLowerCase().includes(search.toLowerCase()) ||
        (s.appNo ?? "").toLowerCase().includes(search.toLowerCase()))
    ),
    [allStudents, classFilter, search]
  );

  const selected = useMemo(() =>
    allStudents.find(s => s.id === selectedId) ?? null,
    [allStudents, selectedId]
  );

  const handlePrint = () => {
    if (printRef.current) openPrintWindow(printRef.current.innerHTML, `Application Form — ${selected?.name ?? ""}`);
  };

  /** Print the given sheets in their own window (A4 portrait, one sheet per page). */
  const openPrintWindow = (html: string, title: string, opened?: Window | null): boolean => {
    // A window opened earlier (straight from the click, so it isn't blocked) is reused.
    const win = opened && !opened.closed ? opened : window.open("", "_blank", "width=900,height=1000");
    if (!win) {
      toast({ variant: "destructive", title: "Pop-up blocked", description: "Allow pop-ups for this site to print." });
      return false;
    }

    // Grab all stylesheet links from the current page
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .map(el => el.outerHTML)
      .join("\n");

    // The @page rule here comes after globals.css, whose A4 *landscape* rule
    // would otherwise apply and push the form onto a second page.
    win.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${title.replace(/</g, "&lt;")}</title>
          ${styles}
          <style>
            @page { size: A4 portrait; margin: 0; }
            html, body { margin: 0; padding: 0; background: #e2e8f0; }
            body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .a4-sheet { margin: 16px auto; }
            @media print {
              html, body { width: 210mm; background: white; }
              .a4-sheet { margin: 0 !important; box-shadow: none !important; break-after: page; page-break-after: always; }
              .a4-sheet:last-of-type { break-after: auto; page-break-after: auto; }
            }
          </style>
        </head>
        <body>
          ${html}
          <script>
            function printWhenReady() {
              // Safety net: an unusually long address or subject list shrinks
              // a sheet's content to fit rather than spilling onto an extra page.
              document.querySelectorAll('.a4-sheet .a4-body').forEach(function(body) {
                if (body.scrollHeight > body.clientHeight) {
                  body.style.zoom = String(body.clientHeight / body.scrollHeight);
                }
              });
              window.onafterprint = function() { window.close(); };
              window.print();
            }
            // In a document.write popup, onload can fire before remote images
            // (the student photo from Firebase Storage, the logo) have loaded,
            // so they'd print blank. Wait for every image explicitly.
            window.addEventListener('load', function () {
              var imgs = Array.prototype.slice.call(document.images);
              var pending = imgs.filter(function (img) { return !img.complete; });
              if (pending.length === 0) { printWhenReady(); return; }
              var left = pending.length, done = false;
              function finish() { if (!done) { done = true; printWhenReady(); } }
              pending.forEach(function (img) {
                img.addEventListener('load', function () { if (--left === 0) finish(); });
                img.addEventListener('error', function () { if (--left === 0) finish(); });
              });
              setTimeout(finish, 8000); // never hang if an image stalls
            });
          <\/script>
        </body>
      </html>
    `);
    win.document.close();
    return true;
  };

  // ── Bulk: every student in the current list (class filter + search) ──────
  // Their forms are drawn off-screen only while printing / saving.
  const bulkRef = useRef<HTMLDivElement>(null);
  const [bulk, setBulk] = useState<null | { mode: "print" | "pdf"; done: number; total: number }>(null);
  const printWinRef = useRef<Window | null>(null);
  const startBulk = (mode: "print" | "pdf") => {
    if (!students.length || bulk) return;
    if (mode === "print") {
      // Open now, while it's a click — a window opened after the forms are drawn would be blocked.
      printWinRef.current = window.open("", "_blank", "width=900,height=1000");
      if (!printWinRef.current) {
        toast({ variant: "destructive", title: "Pop-up blocked", description: "Allow pop-ups for this site to print." });
        return;
      }
      printWinRef.current.document.write("<p style=\"font:14px sans-serif;padding:24px\">Preparing application forms…</p>");
    }
    setBulk({ mode, done: 0, total: students.length * 2 });
  };
  useEffect(() => {
    if (!bulk || bulk.done > 0) return;
    let cancelled = false;
    (async () => {
      const box = bulkRef.current;
      try {
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (!box || cancelled) return;
        // Wait for the photos and logo, then shrink any over-full sheet to fit (as single print does).
        await Promise.all(Array.from(box.querySelectorAll("img")).map(img =>
          img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(null); setTimeout(res, 8000); })));
        box.querySelectorAll<HTMLElement>(".a4-sheet .a4-body").forEach(b => {
          if (b.scrollHeight > b.clientHeight) b.style.zoom = String(b.clientHeight / b.scrollHeight);
        });
        const tag = [classFilter !== "all" && `class-${classFilter}`, search.trim() && "search"].filter(Boolean).join("-") || "all";
        if (bulk.mode === "print") {
          printWinRef.current?.document.open();
          openPrintWindow(box.innerHTML, `Application Forms — ${students.length} students`, printWinRef.current);
          printWinRef.current = null;
        } else {
          const sheets = Array.from(box.querySelectorAll<HTMLElement>(".a4-sheet"));
          await downloadSheetsAsPdf(sheets, `Application-Forms-${tag}-${new Date().toISOString().slice(0, 10)}.pdf`,
            (done, total) => { if (!cancelled) setBulk(b => b && { ...b, done, total }); });
          toast({ title: "Application forms downloaded", description: `${students.length} student${students.length > 1 ? "s" : ""} · ${sheets.length} pages.` });
        }
      } catch (err) {
        console.error("[bulk application forms]", err);
        printWinRef.current?.close();
        printWinRef.current = null;
        toast({ variant: "destructive", title: "Could not create the forms", description: "Please try again." });
      } finally {
        if (!cancelled) setBulk(null);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulk?.mode]);

  const field = (label: string, value?: string | null, className = "") => (
    <div className={`border-b border-slate-300 pb-1 min-w-0 ${className}`}>
      <p className="text-[9px] text-slate-500 uppercase font-bold tracking-wide">{label}</p>
      <p className="text-[12px] font-medium text-[#1E2A4A] mt-0.5 break-words leading-snug">{value || "—"}</p>
    </div>
  );

  const section = (Icon: typeof User, title: string) => (
    <div className="flex items-center gap-2 mb-2.5 pb-1 border-b-2 border-[#0D7C8F]">
      <Icon className="h-3.5 w-3.5 text-[#0D7C8F]" />
      <p className="text-[11px] font-bold text-[#1E2A4A] uppercase tracking-wider">{title}</p>
    </div>
  );

  /** The two A4 sheets (front + back) of one student's application form. */
  const applicationSheets = (s: Student) => (
    <>
                  <div
                    className="a4-sheet mx-auto bg-white text-[#1E2A4A] shadow-md w-[210mm] h-[297mm] p-[12mm] box-border flex flex-col overflow-hidden"
                  >
                    {/* Header */}
                    {/* White header: logo + application no, the form title, one light line below */}
                    <div className="shrink-0 border-b border-slate-300 pb-3">
                      {/* Logo centred; Application No on the right (empty left column keeps the logo exactly centred) */}
                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
                        <div />
                        {/* The logo file is 200 × 85 px: shown at 72 px tall (below its real size) it stays sharp. */}
                        <img src="/Logo-bcc.webp" alt={settings.appName} width={200} height={85} decoding="sync"
                          className="h-[72px] w-auto max-w-none object-contain justify-self-center" />
                        <div className="text-right justify-self-end">
                          <p className="text-[9px] text-slate-500 uppercase font-bold tracking-wide">Application No</p>
                          <p className="text-base font-mono font-bold text-[#0D7C8F]">{s.appNo || "—"}</p>
                        </div>
                      </div>
                      <p className="text-center text-xs font-bold uppercase tracking-[0.25em] text-[#1E2A4A] pt-3">
                        Student Admission Application Form
                      </p>
                    </div>

                    <div className="a4-body flex-1 min-h-0 flex flex-col pt-5">
                      {/* Photo + name */}
                      <div className="flex items-start justify-between gap-4 mb-5">
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="h-[35mm] w-[28mm] border border-slate-400 rounded-sm flex items-center justify-center bg-slate-50 shrink-0 overflow-hidden">
                            {s.photo
                              ? <img src={s.photo} alt="" className="h-full w-full object-cover" />
                              : <span className="text-[9px] text-slate-400 text-center px-1 leading-tight">Affix passport size photo</span>
                            }
                          </div>
                          <div className="min-w-0">
                            <p className="text-[9px] text-slate-500 uppercase font-bold tracking-wide">Student Name</p>
                            <p className="text-xl font-bold leading-tight break-words">{s.name}</p>
                            <p className="text-xs text-slate-500 mt-1">Roll No: <span className="font-semibold text-[#1E2A4A]">{s.rollNo || "—"}</span></p>
                          </div>
                        </div>
                      </div>

                      {/* Section 1 — Academic Details */}
                      <div className="mb-5">
                        {section(BookOpen, "Academic Details")}
                        <div className="grid grid-cols-3 gap-x-5 gap-y-3">
                          {field("Class", `Class ${s.class}`)}
                          {field("Board", s.board)}
                          {field("Mode", s.mode)}
                          {field("Admission Date", s.admissionDate)}
                          {field("School", s.school)}
                          {field("Previous School", s.previousSchool)}
                          {field("Subjects Enrolled", (s.subjects ?? []).join(", ") || undefined, "col-span-3")}
                          {(Number(s.totalFee) || 0) > 0 && (() => {
                            const course = Number(s.totalFee) || 0;
                            // Items given on admission (handbook, bag …); older records kept one handbook fee.
                            const items = s.admissionItems?.length
                              ? s.admissionItems
                              : (Number(s.handbookFee) || 0) > 0 ? [{ itemId: "hb", name: "Handbook", price: Number(s.handbookFee) }] : [];
                            const itemsTotal = items.reduce((t, i) => t + (Number(i.price) || 0), 0);
                            const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
                            return (<>
                              {field("Course Fee", rs(course))}
                              {field("Items Given", items.length ? items.map(i => `${i.name} ${rs(Number(i.price) || 0)}`).join(", ") : "—")}
                              {field("Total Fee", rs(course + itemsTotal))}
                            </>);
                          })()}
                        </div>
                      </div>

                      {/* Section 2 — Personal Details */}
                      <div className="mb-5">
                        {section(User, "Personal Details")}
                        <div className="grid grid-cols-3 gap-x-5 gap-y-3">
                          {field("Date of Birth", s.dob)}
                          {field("Gender", s.gender)}
                          {field("Email", s.email)}
                          {field("Father's Name", s.fatherName)}
                          {field("Father's Occupation", s.fatherOccupation)}
                          <div />
                          {field("Mother's Name", s.motherName)}
                          {field("Mother's Occupation", s.motherOccupation)}
                          <div />
                          {field("Address", [s.address, s.city, s.pincode].filter(Boolean).join(", ") || undefined, "col-span-3")}
                        </div>
                      </div>

                      {/* Section 3 — Contact */}
                      <div>
                        {section(Phone, "Contact Details")}
                        <div className="grid grid-cols-3 gap-x-5 gap-y-3">
                          {field("Parent / Guardian", s.parentName)}
                          {field("Phone", s.phone)}
                          {field("WhatsApp", s.whatsapp)}
                        </div>
                      </div>

                      {/* Address footer pinned to the bottom of the front page */}
                      <div className="mt-auto pt-6">
                        <div className="text-center text-[10px] text-slate-500 border-t border-slate-300 pt-2">
                          <p className="flex items-center justify-center gap-1.5">
                            <MapPin className="h-2.5 w-2.5" /> {settings.address}
                          </p>
                          <p className="flex items-center justify-center gap-3 mt-0.5">
                            <span className="flex items-center gap-1"><Phone className="h-2.5 w-2.5" /> {settings.contactPhone}</span>
                            <span className="flex items-center gap-1"><Mail className="h-2.5 w-2.5" /> {settings.contactEmail}</span>
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Back side — refund policy, signatures at the bottom */}
                  <div
                    className="a4-sheet mx-auto bg-white text-[#1E2A4A] shadow-md w-[210mm] h-[297mm] p-[12mm] box-border flex flex-col overflow-hidden"
                  >
                    <div className="a4-body flex-1 min-h-0 flex flex-col text-[11px] leading-relaxed">
                      <h2 className="text-center text-sm font-bold uppercase tracking-[0.25em] pb-2 mb-4 border-b-2 border-[#0D7C8F]">
                        Refund Policy
                      </h2>

                      <div className="mb-4">
                        <p className="text-[12px] font-bold mb-1">1. Refund Criteria</p>
                        <p className="mb-2">The refund amount will be determined based on the time elapsed from the applicable reference date, as specified below.</p>
                        <table className="w-full border-collapse border border-slate-400 text-[10.5px]">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-400 px-2 py-1.5 text-left">Withdrawal / Refund Request Period</th>
                              <th className="border border-slate-400 px-2 py-1.5 w-[28mm]">Registration Fee Refund</th>
                              <th className="border border-slate-400 px-2 py-1.5 w-[28mm]">Tuition Fee Refund</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[
                              ["Before the batch start date or enrolment date", "0%", "100%"],
                              ["Within 7 days of the batch start date, joining date, or enrolment date", "0%", "80%"],
                              ["Within 30 days of the batch start date, joining date, or enrolment date", "0%", "70%"],
                              ["After 30 days of the batch start date, joining date, or enrolment date", "0%", "0%"],
                            ].map(([period, reg, tuition]) => (
                              <tr key={period}>
                                <td className="border border-slate-400 px-2 py-1.5">{period}</td>
                                <td className="border border-slate-400 px-2 py-1.5 text-center">{reg}</td>
                                <td className="border border-slate-400 px-2 py-1.5 text-center font-semibold">{tuition}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="mb-4">
                        <p className="text-[12px] font-bold mb-1">2. How Is the Refund Calculated?</p>
                        <p className="font-semibold mt-1">Dates Considered</p>
                        <p>The following dates will be considered when calculating the refund:</p>
                        <ol className="list-decimal pl-5">
                          <li><span className="font-semibold">Applicable Start Date:</span> The latest of the batch start date, joining date, or registration date.</li>
                          <li><span className="font-semibold">Withdrawal Request Date:</span> The date on which the student submits the official application for withdrawal and refund.</li>
                        </ol>
                        <p className="font-semibold mt-2">Dates Not Considered</p>
                        <p>The following dates will not be used to determine refund eligibility:</p>
                        <ol className="list-decimal pl-5">
                          <li>The date on which the student attended their first class.</li>
                          <li>The date of the last class attended by the student.</li>
                        </ol>
                      </div>

                      <div>
                        <p className="text-[12px] font-bold mb-1">3. General Terms and Conditions</p>
                        <ul className="list-disc pl-5">
                          <li>Registration fees are non-refundable.</li>
                          <li>Tuition fee refunds will be calculated according to the applicable refund criteria stated above.</li>
                          <li>Students must submit a formal withdrawal and refund request to initiate the process.</li>
                          <li>The refund eligibility period will be calculated using the applicable start date and the date of submission of the withdrawal request.</li>
                          <li>Any refund will be processed in accordance with the institute&apos;s applicable refund policy.</li>
                        </ul>
                      </div>

                      {/* Signatures pinned to the bottom of the back page */}
                      <div className="mt-auto pt-6">
                        <div className="grid grid-cols-3 gap-8">
                          {["Student Signature", "Parent Signature", "Authorized By"].map(label => (
                            <div key={label} className="text-center">
                              <div className="h-12 border-b border-slate-500 mb-1" />
                              <p className="text-[10px] text-slate-600">{label}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
    </>
  );

  return (
    <div className="flex flex-col min-h-screen bg-[#F5F7FA]">
      <div className="print:hidden"><SharedHeader title="Student Application Form" /></div>
      <main className="p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-500 overflow-x-hidden">
        <div className="flex items-center text-xs text-muted-foreground gap-2 print:hidden">
          <Link href="/admin" className="hover:text-[#0D7C8F]">Dashboard</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/admin/students" className="hover:text-[#0D7C8F]">Students</Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">Application Form</span>
        </div>

        <h2 className="text-2xl font-bold text-[#1E2A4A] print:hidden">Student Application Form</h2>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left — student selector (hidden on print) */}
          <div className="space-y-4 print:hidden">
            <Card className="border-none shadow-sm">
              <CardContent className="p-4 space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Search Student</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input autoCapitalize="off" className="pl-10" placeholder="Name or App No..."
                      value={search} onChange={e => setSearch(e.target.value)} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Class</Label>
                  <Select value={classFilter} onValueChange={setClassFilter}>
                    <SelectTrigger><SelectValue placeholder="All Classes" /></SelectTrigger>
                    <SelectContent>
                      {CLASS_FILTER_OPTIONS.map(c => (
                        <SelectItem key={c} value={c}>{c === "all" ? "All Classes" : `Class ${c}`}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Bulk — every student in the list below (class filter + search) */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={() => startBulk("print")}
                    disabled={loading || !students.length || !!bulk}>
                    {bulk?.mode === "print" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                    Print All ({students.length})
                  </Button>
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={() => startBulk("pdf")}
                    disabled={loading || !students.length || !!bulk}>
                    {bulk?.mode === "pdf" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    {bulk?.mode === "pdf" && bulk.done > 0 ? `${bulk.done}/${bulk.total} pages` : `PDF All (${students.length})`}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Student list */}
            <Card className="border-none shadow-sm overflow-hidden">
              <div className="divide-y max-h-[500px] overflow-y-auto">
                {loading ? (
                  <div className="p-4 space-y-3">
                    {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                  </div>
                ) : students.length > 0 ? students.map(s => (
                  <button
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50 transition-colors ${selectedId === s.id ? "bg-[#0D7C8F]/5 border-l-2 border-[#0D7C8F]" : ""}`}
                  >
                    <div className="h-9 w-9 rounded-full bg-[#1E2A4A]/10 flex items-center justify-center flex-shrink-0 overflow-hidden">
                      {s.photo
                        ? <img src={s.photo} alt="" className="h-full w-full object-cover" />
                        : <User className="h-4 w-4 text-[#1E2A4A]" />
                      }
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1E2A4A] truncate">{s.name}</p>
                      <p className="text-xs text-muted-foreground">{s.appNo ?? s.id} · Class {s.class}</p>
                    </div>
                  </button>
                )) : (
                  <div className="p-8 text-center text-muted-foreground text-sm">
                    {allStudents.length === 0 ? "No active students in this branch." : "No students match your search."}
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Right — Application Form (full width on print) */}
          <div className="lg:col-span-2 print:col-span-full">
            {!selected ? (
              <Card className="border-none shadow-sm h-64 flex items-center justify-center">
                <div className="text-center text-muted-foreground">
                  <FileText className="h-12 w-12 mx-auto mb-3 opacity-20" />
                  <p className="text-sm">Select a student to view their application form</p>
                </div>
              </Card>
            ) : (
              <>
                <div className="flex justify-end mb-3 print:hidden">
                  <Button variant="outline" className="gap-2" onClick={handlePrint}>
                    <Printer className="h-4 w-4" /> Print Application
                  </Button>
                </div>

                {/* Two A4 sheets (front + back): exactly 210 × 297 mm on screen and on paper. */}
                <div className="overflow-x-auto pb-2">
                  <div ref={printRef} className="space-y-6">
                    {applicationSheets(selected)}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
        {/* Off-screen forms for bulk print / PDF (laid out at A4 size, never visible) */}
        {bulk && (
          <div aria-hidden style={{ position: "fixed", left: -10000, top: 0, width: "210mm", pointerEvents: "none" }}>
            <div ref={bulkRef}>
              {students.map(st => <div key={st.id}>{applicationSheets(st)}</div>)}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
