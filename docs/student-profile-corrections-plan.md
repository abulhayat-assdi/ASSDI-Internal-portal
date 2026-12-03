# Student profile corrections — plan

Branch: `feature/student-profile-corrections` (worktree `../asm-portal-v2-profile-corrections`)

## 1. English name on first visit
- New column `batch_students.name_confirmed_at` (null for everyone, so every student is asked once).
- Student dashboard: card "Edit your correct name" while not confirmed; shows "waiting for approval" once sent.
- Profile page: a prompt opens on entry asking for the full name in English (letters, space, `.`, `-`, `'`).
  - Sending a different name → a correction request (admin approves).
  - "My name is already correct" → confirms directly when the current name is valid English.
- Approving a request that contains a name sets `name_confirmed_at`.

## 2. Corrections for everything except roll
- Student can request changes to every profile field incl. name; roll and batch are never editable.
- Server whitelists fields, takes "current" values from the DB (not the client), drops unchanged fields,
  and merges into the student's existing pending request (one pending request per student).
- Profile shows the pending request and the last rejection note.

## 3. Admin review with checkboxes
- Student Updates page: per-row checkbox, select-all, Approve selected / Reject selected (with note),
  search, "name changes only" filter. API accepts a list of ids; each is applied in its own transaction.

## 4. Batch form submissions: Approve All
- Checkboxes + select-all + "Approve all pending" / approve/reject selected in the submissions panel.
- New `POST /api/admin/student-form-submissions/bulk`; approval logic shared with the single route.

## 5. One correction updates everywhere
`src/lib/studentIdentity.ts` — every change to a student's name / roll / phone goes through it:
users (display name, roll — session re-reads these), attendance records + correction requests, homework,
feedback, contact messages, chat threads, exam results, exam batch records, form submissions, leave
requests, library loans, typing-exam attempts/sessions, quiz attempts, competition submissions/procurement
(batch-scoped competitions), incubation members, field tracking/session names, deployments, pending
update requests, and the typing game's roll (best effort; its name re-syncs from the roster on open).
Roll changes check for a clash in the batch first.

## 6. All Batch Info sheet (admin Excel grid)
- Rows carry their database id, so changing a roll/name/phone in the sheet **updates** that student
  (and propagates) instead of creating a new row and deleting the old one. Roll swaps are done in two
  phases via temporary rolls. Duplicate rolls in the sheet are rejected before saving.
- Paste: proper Excel clipboard parsing (quoted cells with line breaks/tabs no longer shift columns,
  blank lines keep their place); when the pasted block starts with a header row, columns are matched by
  header name; `-` placeholders ignored; salary `৳ 25,000` → 25000; Excel date serials and
  dd/mm/yyyy etc. → `YYYY-MM-DD`; phone numbers that lost their leading 0 get it back.
- Import an `.xlsx`/`.csv` file into the grid (header-matched, merged by roll).
- Only Roll + Name stay frozen; wider Date of Birth column; full cell value on hover.
- Export: student list on its own sheet with the header in row 1 (re-importable), frozen header and
  Roll/Name, autofilter, text-typed Phone/DOB/NID cells (Excel no longer turns them into numbers/####),
  blank instead of `-`, numeric salary, fixed column widths (Guardian Email was missing, shifting widths).
