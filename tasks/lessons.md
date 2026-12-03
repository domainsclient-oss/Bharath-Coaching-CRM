# Lessons

## Never `git stash` to get a "clean baseline" in this repo

**What happened:** To compare typecheck errors before/after a change, I ran
`git stash && tsc && git stash pop`. The pop **failed** — `tsconfig.tsbuildinfo`
is a *tracked* build artifact that `tsc` had just rewritten, so git refused to
overwrite it. That left ~75 files of the user's uncommitted work sitting in a
stash entry with the working tree reverted to HEAD.

**Why it's dangerous here:** This repo habitually carries a large uncommitted
working tree, and it tracks generated files (`tsconfig.tsbuildinfo`) that build
commands mutate. Any stash/pop cycle around a build command can deadlock.

**How to apply:**
- Don't stash to establish a baseline. Read the HEAD version directly
  (`git show HEAD:path/to/file`) or just scope the check to the files touched:
  `npx tsc --noEmit | grep -E "file-a|file-b"`.
- If a stash is genuinely unavoidable, `git stash -u` and verify the pop
  succeeded before doing anything else — a failed pop is silent unless checked.
- Recovery: the stash entry is *kept* on a failed pop. Discard the blocking
  artifact (`git checkout -- tsconfig.tsbuildinfo`) then pop again.

## Radix modal layers leak a body lock across navigation

**What happened:** After logout the `/login` page rendered but was completely
inert — inputs unfocusable until a hard refresh.

**Root cause:** Radix locks `<body>` with `pointer-events: none` while a modal
layer (AlertDialog/DropdownMenu) is open and undoes it in its close cleanup.
Logout ran `router.push('/login')` from *inside* the confirm dialog, unmounting
the whole layer before that cleanup could run, so the lock leaked onto the next
page.

**How to apply:** Any time an action navigates away from inside a Radix overlay,
the overlay's cleanup is not guaranteed to run. Release the lock explicitly —
see `src/lib/release-ui-lock.ts`. Symptom to recognise: "page looks fine but I
can't click or type, works after refresh" ⇒ check `document.body` inline styles,
not the component.

## Firestore date fields in this repo are not reliably strings

**What happened:** The notification feed typed `enquiries.followUpDate` and
`fees.dueDate` as `string` — which is what the current forms write — and sorted
with `.localeCompare()`. It crashed in production data with
`localeCompare is not a function`: older records hold **Firestore Timestamps**
in those same fields.

**Why it's easy to miss:** The `interface FeeDoc` declarations scattered across
the page components all say `dueDate?: string`, so TypeScript happily agrees.
Those interfaces describe what the *newest* writer produces, not what the
collection actually contains — Firestore has no schema to enforce them, and this
project has been through several form rewrites.

**How to apply:**
- Treat any date read from Firestore as `unknown`. Normalise it before you
  compare, sort, or call string methods on it — `toDateKey()` in
  `src/hooks/use-notifications.tsx` handles string / Timestamp / Date / ISO.
- The same caution applies to numbers (`balance` shows up as `"2500"`); coerce
  with `toNumber()` rather than trusting the declared type.
- A `string` in a Firestore doc interface is a *hope*, not a guarantee. Don't let
  a clean `tsc` run stand in for runtime safety on data you didn't write.

## `data-[disabled]:` is wrong for cmdk — it greys out and blocks *every* item

**What happened:** Every row in the command palette rendered at 50% opacity and
ignored mouse clicks. It looked like a styling bug; it was also a functional one.

**Root cause:** shadcn's `CommandItem` ships with
`data-[disabled]:pointer-events-none data-[disabled]:opacity-50`. Tailwind
compiles that to the *attribute-presence* selector `[data-disabled]`. cmdk 1.1.1
renders `"data-disabled": !!disabled` — a boolean — so React writes
`data-disabled="false"` on enabled items. The attribute is always present, so the
rule always matched.

**Why the Radix components nearby are fine:** Radix emits
`"data-disabled": disabled ? "" : void 0`, so the attribute is *omitted* when
enabled and the presence selector is correct. Don't "fix" dropdown-menu.tsx,
menubar.tsx or select.tsx to match — they are already right.

**How to apply:**
- For cmdk, always match the value: `data-[disabled=true]:`.
- More generally: before using a `data-[attr]:` presence selector, check how the
  underlying library emits the attribute. `false` and `""` are both truthy as
  *attributes*; only `undefined` removes them.
- Symptom to recognise: a whole list looks uniformly faded and unclickable, but
  keyboard navigation still works (`pointer-events-none` doesn't affect keys).

## Duplicate `react-dismissable-layer` copies freeze the page after a dialog closes

**What happened:** Opening the header's avatar menu → "Log out" → **Cancel** left
the whole dashboard inert: visible, but nothing clickable. Same as the earlier
logout-navigation leak, but triggered by *cancelling*, with no navigation at all.

**Root cause (deeper than the earlier entry):** `react-dismissable-layer` keeps
the body's pre-lock `pointer-events` value in a **module-level** variable:

```js
mount:   if (size === 0) { original = body.style.pointerEvents; body.style.pointerEvents = 'none' }
unmount: if (size === 1) { body.style.pointerEvents = original }
```

That is correct only while every layer shares one copy of the module. This repo
has **two**: `@radix-ui/react-menu/node_modules/@radix-ui/react-dismissable-layer`
and `@radix-ui/react-alert-dialog/node_modules/@radix-ui/react-dismissable-layer`.
So the menu locks the body, the dialog then mounts and records `'none'` as the
"original", and on Cancel restores `'none'` — permanently.

**How to apply:**
- Never open a Dialog/AlertDialog from inside a *modal* DropdownMenu here. The
  shared `DropdownMenu` wrapper now defaults to `modal={false}`, which prevents
  the body lock ever being set by a menu. Don't pass `modal` to undo that
  without re-reading this.
- Before blaming component code for a "page looks fine but I can't click"
  symptom, run
  `find node_modules -path "*react-dismissable-layer/package.json"`. More than
  one hit means overlapping Radix layers can corrupt each other's saved state.
- The durable fix is deduping the dependency (an `overrides` entry pinning one
  version, then `npm install`) — that is a lockfile change, so ask first.
- `releaseUiLock()` remains the escape hatch for the navigation case; it does not
  help here, because the stale lock is re-applied by the dialog's own cleanup.

---

## A guard must send people to the door they knocked on

**What happened:** The `RequireStudent` guard bounced any signed-in non-student
off /student/* to `/admin/dashboard`. With a staff session open — which is the
normal state while working on the CRM — opening /student/dashboard landed on
the admin dashboard. It looked like the student portal was broken. It shipped
to production before the behaviour was noticed.

**Why it was wrong:** I invented a destination instead of asking what the
request meant. Someone opening the student portal is asking for the student
portal. The right answer is the student sign-in form, whatever session happens
to be open in that browser. Redirecting to a *different portal's* home turns a
sign-in prompt into a silent teleport, and the user cannot tell a routing bug
from a broken page.

**How to apply:**
- A guard answers "who may render this subtree" and, when the answer is no,
  sends the visitor to the login for *that* subtree — never to another area's
  home page.
- Redirect rules live in `src/lib/auth-routes.ts` as the pure
  `resolveAuthRedirect`. Guards must import from it and agree with it. Two
  components each holding their own opinion is how redirect ping-pong starts.
- Before shipping a redirect change, run every combination of {signed out,
  student, staff} × {student page, admin page, both login pages} through the
  real function and check each one *settles* rather than looping. `esbuild`
  compiles the module and plain node exercises it — no Firebase needed. This
  takes two minutes and would have caught it.
- "Verification Before Done" covers redirects too. A route returning 200 proves
  nothing about where the browser ends up.

---

## Never run `next build` while the dev server is running

**What happened:** to verify the Balance/Due merge I ran `npm run build` twice.
The user's `next dev` was live on port 9002. Both write to `.next/`, so the
production build overwrote the dev server's working files and every route —
`/login` included — returned a bare "Internal Server Error".

**Why it matters:** the failure looks like an application bug, and it surfaces
on pages the change never touched, so it sends everyone hunting in the wrong
place.

**How to apply:**
- Before any build, check `ps aux | grep "next dev"` or whether port 9002 answers.
  If it does, verify against the running dev server instead: `curl` the routes
  and read the dev log. That is the more faithful check anyway.
- Only build with nothing else using `.next/`. If a build is truly needed while
  dev runs, stop dev first and restart it afterwards.
- Every route returning 500 at once means a stale `.next/`, not the code.
  Stop dev, `rm -rf .next`, start dev.

## Branch IDs come from Firestore, not branch names
- Mistake: told the user demo fee records (branchId "Trichy") would show on Fees Receipt; the live branch ID is a Firestore doc ID, so the list was empty.
- Rule: before claiming data will appear for a branch, check where `currentBranch` comes from (`BranchContext` loads IDs from the `branches` collection). Pages filtering mock data by `branchId` will show nothing in a real deployment.

## Never start a second `next dev` in this repo while the user's is running

**What happened:** To smoke-test new pages I ran `npx next dev -p 9123` (webpack)
while the user's `npm run dev` (Turbopack, port 9002) was already running. Both
write to the same `.next/` directory; the webpack server overwrote Turbopack's
output and the user's server crashed with
`Cannot find module '../chunks/ssr/[turbopack]_runtime.js'`.

**How to apply:**
- Check first: `pgrep -af "next dev"`. If the user's server is up, curl *it*
  (port 9002) instead of starting another.
- If a separate server is truly needed, give it its own dist dir
  (`NEXT_DIST_DIR`/`distDir`) — never share `.next/` — and use `--turbopack`
  to match the user's setup.
- Recovery: stop the dev server, `rm -rf .next`, `npm run dev`.

## Firestore rejects `undefined` field values — strip them before writing

**What happened:** Saving a follow-up reminder showed "Could not save reminder".
The reminder was built from an enquiry with no `enquiryNo`/`phone`, so the
payload carried `enquiryNo: undefined`; `setDoc` threw "Unsupported field value:
undefined". This project does NOT set `ignoreUndefinedProperties`.

**How to apply:**
- Any payload assembled from optional fields (`doc.x`, `user?.name`, spreads of
  another record) must drop `undefined` first — see `defined()` in
  `src/lib/followUps.ts` — or use `?? ""`.
- Catch blocks must log the error and show `err.message` in the toast; a generic
  "Could not save" hid the cause.
- Verify payloads with the real SDK offline: `setDoc` validates synchronously,
  so a node script against a dummy project reproduces it without credentials.

## Do every part of a short, mixed request — re-read it before replying

**What happened:** The user wrote "in the application center the logo and remove
blue background for that top just add line". I removed the blue band and added
lines, but missed "center the logo" — they had to ask again.

**How to apply:**
- Non-native English requests often pack several asks into one sentence with
  missing verbs ("center the logo and …"). Split the message into each separate
  ask and tick every one off before replying.
- When a word could be a request ("center"), treat it as one rather than as a
  place name, unless it clearly names a page.
- In the reply, list each ask with what was done, so a missed part is visible.

## Clearing a selection must clear the state loaded from it

**What happened:** Mark Entry filters cleared the exam from the URL (`examId` → none), but the
component kept the exam and its student rows in `useState`, so the old student stayed on screen
under filters that matched no exam ("Choose the exam (0)"). The first fix only changed the URL.

**How to apply:**
- When a selection (URL param, id prop) can go back to "none", the effect that loads it must
  reset the derived state too (`setExam(null)`, `setRows([])`) — not just skip loading.
- Test the "goes back to nothing" path, not only "pick A → pick B".

## When adding a bulk feature, question the old eligibility rule it inherits

**What happened:** Fees Receipt bulk WhatsApp was built on the existing "records with a payment"
list (a code comment said "a receipt is proof of money paid"). The user's real need was to send
fee-due receipts too, then the fully-paid receipt after payment — so due records couldn't be ticked.

**How to apply:**
- A new action (send / notify) often has a different audience than the old one (print / proof).
  Before reusing a filtered list, ask "who is this new action for?", not "what did the old one use?".
- For "sent" tracking, store *what* was sent (e.g. `receiptSentFor: due | paid`), not only *when*,
  so a later stage (paid after due) is still found as "not sent yet".

## A new filter must go into every useMemo dependency list that reads it

**What happened:** Fees Receipt got a Status filter. The check was added inside the `records`
useMemo, but `statusFilter` was not added to its deps, so picking "Fee Due" changed nothing on
screen — the list only refreshed when some other filter changed. Typecheck can't catch this
(the project has no react-hooks lint running).

**How to apply:**
- When adding a state variable to a useMemo/useEffect body, edit the deps array in the same change.
- After adding a filter, grep the file for the other filters' names (e.g. `boardFilter`) and make
  sure the new one appears next to them everywhere — deps arrays included.
