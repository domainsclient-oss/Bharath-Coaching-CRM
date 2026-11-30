# Online exams — students take real exams end to end (2026-11-17)

- [x] `src/lib/onlineExam.ts` — marking (MCQ index / True-False / short answer, case-insensitive),
      grade bands, exam window, time left (never past closing), answer text
- [x] Take page: real questions from `questions`, saves progress to `testAttempts/{exam}_{student}`,
      auto-submit at 0, blocks before open / after close / second attempt; fixed "Previous" (moved by 0)
- [x] Submit → `testResults/{exam}_{student}` (score, %, grade, correct/wrong/skipped, per question)
- [x] Student Tests list: "Completed" from `testResults`; result page with question review (was mock data)
- [x] Admin results page on real data (rank, distribution, not attempted, per-student answers, CSV) +
      "Results" button per exam on Online Exam (page was unreachable and used mock data)
- [x] firestore.rules: testAttempts own-only by id; testResults create-once, own-only

## Review
- 17/17 rules checks on the Firestore + Auth emulators (own progress ok, others' denied,
  result create-once, no edit/delete, own list only)
- 14/14 marking/timer checks (esbuild bundle of lib/onlineExam)
- tsc: no new errors. Not run in a browser. Rules NOT deployed — needs `firebase deploy --only firestore:rules`
- Known limit: marking runs in the student's browser and questions (incl. correct answers) are
  readable by students — a determined student could read answers/forge a score. Fix = Cloud Function.

---

# Discontinued → Lead flow + Academic-year history (2026-11-16)

## Already in place (keep)
- Discontinue → `ensureLeadForStudent` creates/reopens ONE linked enquiry
  (student.leadId ↔ lead.studentId) — no duplicates; student record + history kept

## 1. Discontinued students in Lead Flow
- [x] New lead status **"Discontinued"** (first pipeline column, red) — a
      discontinued student's lead starts there instead of "New"
- [x] Lead gets `discontinued: true` + date/reason/academic year/app no; the flag
      stays while staff move it through the pipeline → card/row/name shown RED
      with a "Discontinued" badge everywhere (kanban, list, lead profile)
- [x] Reactivate → lead "Admitted", flag cleared
- [x] Not counted as a new enquiry: dashboard "Today's enquiries", reports
- [x] Older discontinued leads (filed as "New"): banner + confirm "Move to Discontinued"
- [x] Every `Record<LeadStatus,…>` (report, sources, website-enquiry) gets the new status

## 2. Academic year on promotion
- [x] `src/config/academicYear.ts`: year label "2026-2027", start month, helpers
- [x] Student gets `academicYear`; set on admission/import/reactivation
- [x] Promote/complete appends a snapshot to `academicRecords[]`
      (year, class, board, mode, subjects, promoted to, date) — never overwritten;
      then sets class + academicYear (+1). Same doc id, no new profile
- [x] Students without a year: assumed = year of the promotion date (shown in dialogs)
- [x] Profile: "Academic History" card, year-wise table (previous + current)
- [x] Student list: academic year shown under the class

## Review
- 30/30 checks pass against an in-memory Firestore stub (esbuild bundle of
  studentLifecycle + discontinuedLeads + academicYear): June-start years, promote
  7→8 saves a 2026-2027 record + moves year, 2nd promotion appends without
  touching the 1st, no duplicate profile, missing year taken from promotion date,
  discontinue → ONE lead in "Discontinued" with name/phone/class/year/app no,
  red flag survives pipeline moves, reactivate clears it, re-discontinue reuses
  the lead and keeps staff notes, older "New" leads detected, alumni record.
- tsc: no new errors (4 pre-existing in subjects, teachers, hr/yearly, website/enquiries)
- Not run in a browser.
- Fix found while building: re-discontinuing used to OVERWRITE the lead's notes; now appends.

---

# Alumni – automatic student status

Active → (promote 10→11→12) → Completed 12th → **Alumni**
Active → Discontinued → **Leads** (enquiry, source "Old Students") → Reactivate → Active

## Decisions
- One shared module `src/lib/studentLifecycle.ts` owns every status change;
  each appends to `students.history` (admitted/promoted/completed/discontinued/
  reactivated, with from/to class, date, staff) — nothing is overwritten
- Final level = Class 12 (`FINAL_CLASS`). Promoting a Class 12 student, or
  "Mark Completed", sets status **Alumni** + completedDate. Below 12 → next class
- Alumni pages show only status "Alumni" (previously Discontinued too)
- Discontinuing creates/reopens a linked enquiry (studentId ↔ leadId); existing
  Discontinued students get a "Move to Leads" button (no silent backfill)
- Reactivate (from student page, or from the linked lead) = same record, new
  class/board/mode, status Active, lead → Admitted
- Trigger is staff action (Promote page / buttons), not a calendar date

## Files
- [x] `src/lib/studentLifecycle.ts` — new
- [x] `src/app/admin/students/promote/page.tsx` — new bulk promotion page + nav
- [x] `src/app/admin/students/[id]/page.tsx` — Promote / Complete / Reactivate, History tab
- [x] Alumni pages (list, manage, whatsapp, report) + `src/lib/alumni.ts` — Alumni only
- [x] `src/app/admin/students/discontinued/page.tsx` — Move to Leads / Reactivate
- [x] `src/app/admin/leads/[id]/page.tsx` — Reactivate for leads from old students
- [x] Students list status filter: add Alumni
## Review
- 14/14 lifecycle checks pass against a stubbed Firestore (promote, Class 12 →
  Alumni, Class 11 refused, discontinue → linked lead, idempotent Move to Leads,
  reactivate → Active + lead Admitted, history timeline, old fields kept)
- tsc clean; all touched pages load on the dev server
- Manage Alumni shows a one-click move for records it used to save as
  "Discontinued" (no reason) — not migrated silently
- Not verified with a real login / live Firestore

# Dashboard: Today’s Leads & Follow-ups + reminder popup

## Decisions
- New `followUps` collection: { enquiryId?, enquiryName, enquiryNo, phone,
  dueDate "YYYY-MM-DD", dueTime "HH:mm", note, status pending|completed,
  completedAt, auto, branchId, createdByName }
- Auto reminder per enquiry has a fixed id `auto_<enquiryId>`, upserted when the
  enquiry form is saved with a follow-up date (new Follow-up Time + Note fields)
- Existing enquiries with only followUpDate appear as virtual reminders at
  10:00 (no backfill). Acting on one writes its real record
- Completing an auto reminder clears enquiry.followUpDate (same as the existing
  Reminders page "Mark done"), so the header notifications stay consistent
- Overdue = pending and due time passed; Pending = due later; Completed
- Popup: admin/super_admin, every admin page, checked every 15 s; reminders due
  today whose time has come; Complete / Snooze 10 min / Open enquiry / Dismiss

## Files
- [x] `src/lib/followUps.ts` — types, helpers, `useFollowUps` hook
- [x] `src/components/followups/follow-up-dialog.tsx` — add/edit
- [x] `src/components/followups/reminder-popup.tsx` — popup, mounted in admin layout
- [x] `src/components/dashboard/today-leads-card.tsx` — dashboard section
- [x] `src/app/admin/leads/add/page.tsx` — time + note fields, sync on save
- [x] `src/app/admin/leads/reminders/page.tsx` — keep Mark done/Reschedule in sync
## Review
- tsc clean for all touched files; dashboard, leads, add-enquiry and reminders
  pages compile and load on the running dev server (200, no server errors)
- Not verified in a browser with a login: popup timing, chime, Firestore writes

# Staff report download (work done + student performance)

Admin downloads a per-teacher report, monthly or yearly, as PDF with bar charts.

## Decisions (agreed with user)
- Performance = marks of students whose class + board + subject the teacher
  logged work for in the same month (no new setup)
- PDF via the browser print dialog, like every other report here

## Files
- [x] `src/components/work-done/teacher-report.tsx` — new printable report
- [x] `src/app/admin/teaching-plans/work-done/page.tsx` — Work Log / Report tabs, Monthly/Yearly, ?view=report
- [x] `src/components/dashboard/today-work-card.tsx` — "Download Staff Report" button

## Review
- tsc clean; both pages compile on the running dev server (200)
- Not verified: actual PDF output in a browser, real data (needs login)

# Staff Work Done report

Teachers log what they taught each day (date, class, board, subject,
description). Admins see a monthly report: teachers list → pick a teacher →
their entries grouped by class (e.g. "Class 9 · CBSE"). Dashboard gets a
"Today's Work Done" card.

## Decisions (agreed with user)

- **Teachers enter their own.** A login is matched to its staff record by
  email (case-insensitive) — no new linking field. If no staff record has the
  login's email, the page says so and tells them to ask admin to fix it in the
  Staff Directory
- **Admins read and delete**, they don't author entries
- **New page + dashboard card.** Page lives under Teaching Plans (the group
  teachers can already see): `/admin/teaching-plans/work-done`
- Firestore: new `workLogs` collection, branch-scoped like every other. The
  catch-all staff rule already covers it, so firestore.rules is unchanged

## Files

- [x] 1. `src/app/admin/teaching-plans/work-done/page.tsx` — new. Entry form
      (teacher), month report (teacher: own; admin: teacher list → by class)
- [x] 2. `src/components/layout/admin-nav.ts` — one item under Teaching Plans
- [x] 3. `src/app/admin/dashboard/page.tsx` — "Today's Work Done" card
- [x] 4. Typecheck the touched files

## Review

- Shared type + date helper in `src/lib/workLogs.ts`; dashboard card is its own
  component (`src/components/dashboard/today-work-card.tsx`)
- tsc clean for all touched files; dev server compiles both pages (200, no errors)
- Not verified with a real teacher login (needs Firebase credentials)

# CSV import for /admin/students

Add a way to import student records from a CSV file, leaving the existing page
exactly as it is.

## Constraint

"Without affecting existing UI and content." So the students page gains one
button beside Export CSV and nothing else. All the new work lives in its own
files, and the existing table, filters, cards and actions are untouched.

## Files

- [ ] 1. `src/lib/parseCSV.ts` — new. Text to rows, handling quoted fields,
      embedded commas and newlines, escaped quotes, CRLF and the Excel BOM
- [ ] 2. `src/components/students/import-students-dialog.tsx` — new. The whole
      flow: pick a file, map the columns, validate, preview, write
- [ ] 3. `src/app/admin/students/page.tsx` — one Import CSV button and the
      dialog. No other change

## Decisions

- **Round trips with the existing export.** A file exported from this page can
  be imported straight back. Column names are matched loosely, so "App No",
  "appNo" and "app_no" all land in the same field, and "Class 9" reduces to "9"
  through the same helper the rest of the portal uses
- **Only what the file says.** Missing optional columns are left empty rather
  than filled with assumptions. The system fields are set the way the Add
  Student form sets them: generated application and roll numbers, status Active,
  mode Offline, today's admission date, the current branch
- **Name and class are required.** A row missing either is reported, not written
- **Duplicates are skipped, not merged.** Matched on application number when the
  file gives one, otherwise on name plus phone, both against existing students
  and against earlier rows in the same file
- **`createdAt` is written explicitly.** The list orders by it, and Firestore
  drops documents that lack the field it is ordering on, so an imported student
  without it would never appear on the page that imported them
- **Nothing is written until the preview is confirmed.** Errors are listed with
  their row numbers first
- **Batched in chunks.** Firestore allows 500 writes per batch

## Verify

- [ ] 4. Parser against quoted commas, embedded newlines, escaped quotes, CRLF, BOM
- [ ] 5. Round trip: export columns map back to the right fields
- [ ] 6. Validation and duplicate rules
- [ ] 7. Typecheck, build, page loads, existing UI unchanged

## Review

(to be filled in)

## Review — completed 2026-09-11

Done. The students page gained one button; everything else is new files.

**What changed on the existing page** — four additions and no deletions:
an icon import, the dialog import, one piece of state, the Import CSV button
beside Export CSV, and the dialog mounted next to the delete confirmation. The
table, filters, cards, pagination and every existing action are byte for byte
what they were.

**New files**
- `src/lib/parseCSV.ts` — the counterpart to `exportToCSV`. Walks the text once
  so a quoted field can hold a comma, a newline or an escaped quote, and copes
  with CRLF and the byte order mark Excel writes
- `src/components/students/import-students-dialog.tsx` — the whole flow

**How it behaves**
- Choose a CSV, and the file is read and checked before anything is saved. The
  dialog shows rows in the file, ready to import, and skipped, then lists every
  skipped row with its line number and the reason, then previews what would be
  written. Only then does the Import button do anything
- Column names are matched loosely, so "App No", "appNo" and "app_no" all land
  in the same field, and a column nobody recognises is listed as ignored rather
  than silently dropped
- A file exported from this page imports straight back. "Class 9" reduces to "9"
  through the same helper the rest of the portal uses
- Name and class are required. Duplicates are skipped, matched on application
  number when the file gives one and on name plus phone otherwise, against both
  the existing students and earlier rows in the same file
- Blank optional columns stay blank. Only the fields the CRM needs to file a
  record are filled in: generated application and roll numbers, status Active,
  mode Offline, today's admission date, the current branch
- A template with the full column list and one filled-in example is downloadable
  from the dialog
- Writes go in batches of 400, under Firestore's limit of 500

**One trap worth recording:** the students list orders by `createdAt`, and
Firestore leaves out documents that lack the field it is ordering on. `batchWrite`
only sets `updatedAt`, so an imported student would have been written correctly
and then been invisible on the very page that imported them. The import sets
`createdAt` explicitly.

**Verification**
- Parser: 15 checks covering quoted commas, embedded newlines, escaped quotes,
  CRLF, the Excel byte order mark, blank lines, empty cells, a header-only file
  and empty text. All pass. Run against the compiled module, not a copy of it
- Mapping and rules: an eight row file exercising a loose header, a stray column,
  "10th" as a class, a duplicate application number, a duplicate name and phone,
  a missing name, a missing class and a row repeated inside the file. Two rows
  accepted, five skipped with the right reason each, exactly as intended
- `tsc --noEmit` clean, page loads, no errors in the dev log

---

## Merge "Due Fees" into "Balance Fees"

Two pages read the same `fees` collection for the same branch and differed only
by a `balance > 0` filter. Balance Fees additionally showed fully paid records
under a heading that said "Balance Dues", which duplicated Search Fees, and the
two pages disagreed on "Students with Dues" — Balance counted distinct students,
Due counted rows.

**What the merged page keeps**
- From Due Fees: data-driven Class and Board dropdowns, the Subjects column,
  Bill No first, the Overdue Only pill with its count, the working WhatsApp
  reminder, the Collect button with its icon
- From Balance Fees: the Status dropdown, the Status badge column, the Clear
  Filters button, the distinct-student count, the "+ Add Fee Record" empty state
- The two scopes are now a toggle: Outstanding Only (default, `balance > 0`) and
  All Records. Nothing either page could show is unreachable

**Fixes folded in**
- "Students with Dues" counts distinct students everywhere
- Overdue is one string comparison on `YYYY-MM-DD` — Balance used a `Date`
  built once at module load, so a tab left open overnight judged it wrong
- Summary cards follow the filters and carry the branch-wide figure alongside,
  so a narrowed list never hides the real total

**Files**
- `src/app/admin/fees/balance/page.tsx` — merged page
- `src/app/admin/fees/due/page.tsx` — redirect to `/admin/fees/balance`, so
  bookmarks and the notification link in `use-notifications.tsx` keep working
- `src/components/layout/admin-nav.ts` — one entry, "Balance / Due Fees"

**Verification**
- `tsc --noEmit` clean for both files; remaining errors are pre-existing and in
  unrelated pages
- `npm run build` compiles; `/admin/fees/balance` builds at 5.43 kB and
  `/admin/fees/due` at 143 B, the size of the redirect stub

**Still open:** `/admin/fees/due-tracking` is not in the nav and still runs on
`mockFeeRecords`. It is the only page with instalment-level aging buckets.

---

## Collect Fees: show the list on arrival

The table was gated behind a `searched` flag, so `/admin/fees/collect` opened
empty until someone pressed Search. Once pressed, filtering was already live.

- Removed the gate: every fee record for the branch is listed on arrival, and
  Name / Class / Board narrow it as you type
- Search button and Enter still work; since filtering is live they just leave
  the input
- Clear appears whenever a filter has a value, rather than only after a search
- Added a loading spinner, so the table no longer flashes "No fee records found"
  while Firestore answers; the empty message now says whether filters caused it

**Verification:** `tsc --noEmit` clean for the file; the page returns 200 from the
running dev server. No production build was run while dev was up (see lessons.md).

---

## One board list: CBSE, SAMACHEER, ICSE, IGCSE, IB, ONE TO ONE

Board dropdowns were hard-coded separately on 17 pages, with spellings that
disagreed ("State", "State Board", "Samacheer"), and three more were built from
whatever values happened to be in Firestore.

- `src/config/boards.ts` holds `BOARDS` and `BOARD_FILTER_OPTIONS` ("All" first).
  Every board dropdown imports from it — 20 files
- Form dropdowns use `BOARDS`; filter dropdowns use `BOARD_FILTER_OPTIONS`
- fees/balance, reports/students and alumni no longer derive boards from data,
  so stray values stop appearing in their dropdowns
- academics/classes KPI card counted `"State"`; now counts `"SAMACHEER"`
- Badge colour maps in reports/students and reports/alumni gained SAMACHEER,
  IGCSE and ONE TO ONE; the old keys stay so existing records still colour

**Verification:** `tsc --noEmit` clean for all changed files (the one error in
academics/subjects line 105 is pre-existing — identical at HEAD, about `type`).
No hard-coded board list remains. 12 affected pages return 200 from dev.

**Still open — existing data:** records already saved with "Samacheer" or "State"
keep those values. Filters compare exactly, so choosing SAMACHEER
will not match a record stored as "Samacheer", and "State" records match no
option. Needs a one-off Firestore migration across students, fees, leads,
classes, subjects, alumni and exams.

---

## Batches: Class + Board + Mode

**Model**
- Class = grade 1–12, fixed list (`src/config/academics.ts`)
- Board = CBSE, SAMACHEER, ICSE, IGCSE, IB (`src/config/boards.ts`; ONE TO ONE removed)
- Mode = Offline, Online, One to One (`src/config/academics.ts`)
- Batch = one `classes` document per unique Class + Board + Mode

**Compatibility rule — why the site keeps working**
14 pages read the `classes` collection and use `name`, `board`, `mode`.
Attendance reads the grade by stripping "Class " from `name`; leads/add dedupes
on it. So a batch keeps `name: "Class 10"` exactly, and gains `classNumber: "10"`.
The full "Class 10 - CBSE - Offline" label is built for display, never stored.
No document shape changes, no field is removed.

**Plan**
- [ ] `academics.ts`: CLASSES, MODES, filter options, `batchLabel`, `batchKey`
- [ ] Remove ONE TO ONE from BOARDS
- [ ] Academics → Classes becomes Batches: Class / Board / Mode dropdowns, no
      free-text name, duplicate combinations refused, student count computed
      from real students, legacy records flagged "Needs update" (not deleted)
- [ ] Students list: Class 1–12 once each; Mode filter gains One to One
- [ ] Students online / offline / discontinued / application: Class 1–12
- [ ] Student form: Class 1–12; third mode card, One to One
- [ ] Verify: tsc on changed files, pages 200 on running dev server, no build

---

# Student Mark List as a table with View / Edit / Delete

- [x] `student-marks/markList.tsx` — shared types, grading and badges
- [x] `student-marks/page.tsx` — one row per student + exam: Exam Name, Student
      Name, Class, Roll No, Grade, Total Marks, then View / Edit / Delete
- [x] `student-marks/MarkListDialog.tsx` — View: the detailed mark list for that
      student and exam, printable on its own
- [x] `student-marks/EditMarksDialog.tsx` — Edit: per-subject marks and
      present/absent, grade recalculated with Mark Entry's bands
- [x] Delete: confirmation, then removes that row's subject mark documents

## Review

- `tsc` clean for the touched files; route returns 200 on the running dev server
- Helpers exercised in node (esbuild): totals, Incomplete/Fail results, grade
  bands, and a Timestamp-valued `date` no longer reaches `localeCompare`
- Not verified in a signed-in browser (no credentials in this session)

## Sidebar navigation regroup (2026-11-18)
- [x] Grouping layer `navGroups` + `buildNavTree` in admin-nav.ts (navSections unchanged; global search unaffected)
- [x] Collapsible groups (one open at a time), auto-open active group/module, localStorage memory (`ba:admin-sidebar:v1`)
- [x] Search box (filters groups/modules/pages, Enter opens first match, Esc clears)
- [x] Icon-only mode: one icon per module, fly-out menu for sub-pages
- [x] Verified: same routes per role (super_admin 64, admin 62, teacher 22), active-link matching, screenshots of expanded/icon/search states
- Note: headless Chromium in this sandbox hangs on any <input>, so search screenshots used a test copy with the input swapped for a div

## Monthly attendance report PDF (2026-11-18)
- [x] Data: existing `studentAttendance` (per day) + `workLogs` (portion per date/class/board/subject); no new collections
- [x] lib/attendanceReport.ts (pure builder, 17 unit checks), lib/attendanceReportPdf.ts (canvas → multi-page A4 PDF), reportFiles.jpegsToPdf
- [x] UI: Attendance → Students "Monthly Report (PDF)" (single / all students ZIP); student profile Attendance tab button
- [x] Verified with sample data in headless Chrome: 1-page and 3-page reports, totals, PDF xref structure
- [ ] Not yet checked against live Firebase data (no login in sandbox)

## Subject-wise attendance (2026-11-18)
- [x] Same `studentAttendance` doc per student/day + `subjects` map; day `status` derived (all present → Present, some → Half-Day, none → Absent, all leave → Leave)
- [x] Attendance → Students: Subject picker from Class Timetable (batch + weekday); teachers see only their own timetable subjects (or their profile subjects); admins also get "Whole Day"
- [x] Monthly PDF uses subject marks; older whole-day records fall back to day mark + Daily Work Done
- [x] 41 unit checks pass; tsc clean
- [ ] Browser click-through with live Firebase (needs login)

## Class 10 batches for Science & Maths (2026-11-26) — approved (one batch per student), built
Client: Class 10 only; 3 batches; Science + Maths only; classes AND tests; every day; admin edits timings.

- [x] lib/classBatches.ts (BATCH_CLASS, CLASS_BATCHES, BATCH_SUBJECTS, SESSION_KINDS, helpers)
- [x] standardTimetables: batch docs `<class doc id>_batch-1/2/3`; StandardRow.kind (Class/Test); doc.batch
- [x] StandardTimetable `batch` prop: own doc, no preset, subjects = Science/Maths, Type column, "Batch N" title, TEST tag
- [x] Class Timetable (Class 10): tabs Common | Batch 1 | Batch 2 | Batch 3
- [x] Add/Edit Student (Class 10): Batch dropdown + that batch's timings; old Maths/Science timing dropdowns replaced;
      saved `batchTimings` kept untouched; new `classBatch`
- [x] All Students: Batch filter (after picking Class 10, incl. "No batch yet") + Batch badge on the row
- [x] Student profile: batch in header + details
- [x] Student portal timetable: common chart + own batch chart (rules already allow reading standardTimetables)
- [x] tsc clean; helper/doc-id checks pass (7)
- [ ] Browser click-through with live Firebase (needs login)
- Later (only if asked): attendance filter by batch, WhatsApp group per batch

## Batches for any class (2026-11-26) — approved ("ok go"), built
Classes & Subjects gets an optional Batch (1/2/3) per class record: e.g. Class 11 · CBSE · Offline · Batch 1.
One batch concept: batch record `batchNo` ↔ student `classBatch` (the field Class 10 already uses).

- [x] config/academics: BatchFields.batchNo; batchKey/batchLabel include it; BATCH_NUMBERS
- [x] lib/classBatches.batchNumbersFor (class records; Class 10 always 1–3)
- [x] Classes & Subjects: Batch dropdown; duplicate check, student counts, "not in any batch" per batch; sorted by batch
- [x] Add/Edit Student: Batch dropdown whenever the class/board/mode has batches (Class 10 as before)
- [x] Class Timetable: Standard tabs Common | Batch N for any class with batches (Class 10 = Science/Maths only, others all
      subjects); weekly grid "Select Batch" (adding a period to a split class needs a batch)
- [x] Attendance → Students: picker shows full batch name; students matched by class number, board and batch
- [x] All Students: Batch filter for any class with batches; badge only when the batch exists for the student's class
- [x] Student profile + portal: batch shown / own batch timetable for any class
- [x] tsc clean; 9 rule checks pass
- [ ] Browser click-through with live Firebase (needs login)

## Staff Attendance — period filter (2026-11-27)
- [x] Period: Daily (default today, marking sheet) / Monthly / Yearly
- [x] Cards follow the period (month/year = saved staff-days totals + %)
- [x] Month/Year: per-staff summary table (marking stays on Daily)
- [x] Download Report menu: CSV for the chosen period + Monthly Register (PDF/CSV) on that month
- [x] "Today" uses local date (was UTC)
- Review: tsc clean. Not clicked through on live Firebase.
