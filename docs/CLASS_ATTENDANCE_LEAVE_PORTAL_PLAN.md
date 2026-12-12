# Per-session attendance + Leave Portal integration — implementation plan

Branch `feature/class-attendance-leave-portal` (worktree `asm-portal-v2-class-attendance`). Decided with the owner on 2026-12-12.

## Decisions

**Roll calls**
- Attendance is taken once per **session**, not once per day.
- A session is a **CLASS**, which needs a topic, or a **PRACTICE**, which has an optional label.
- A batch can have any number of sessions a day.
- The teacher who is present takes the roll call. They pick their name and type their password, the same shared-device flow as now.
- The session time (`taken_at`) is set by the server on the first save.
- There is no routine or schedule set-up, and no QR scanning of any kind.

**Statuses**
- Each student is marked PRESENT, ABSENT, LATE, EXCUSED (On Leave) or **FIELD** (new).
- Lateness is recorded per session.

**Percentage and reports**
- Every session counts as one unit: attended = PRESENT + LATE + FIELD, and EXCUSED is left out of the count.
- A daily view shows the day's sessions, how many the student attended, and topic-wise totals.

**Old data and emails**
- Existing daily roll calls stay as one CLASS session each.
- The streak emails (late ×N, absent ×N) count **sessions**, not days.

**Field work**
- Field work is an Official (bulk) leave in the leave portal, where the gate scans record when the student goes out and comes back.
- Our side shows it as **Field Practical**: the number of trips and the time outside. Roll calls pre-fill FIELD for students who are out on it.

**Leave portal**
- The leave portal is <https://github.com/lavlu1211/Gate-Access-Portal>, running on Supabase **cloud** with the frontend on Cloudflare Pages.
- It keeps running on its own and its own approval flow is used.
- For mapped ("integrated") batches, our side does the following:
  - **Links students and staff by mobile** to existing leave-portal accounts, or **creates** an account when none exists.
  - Maps our teacher → leave-portal **Teacher** of the mapped course, and our course admin → leave-portal **Incharge** of the mapped course.
  - Opens the portal through **SSO**, with no password: a one-time magic-link token whose hash goes to `/sso` in the leave portal.
- The old Student Leave UI is replaced when the course feature `leave_portal` is on.
- Old leave data is not migrated and stays readable for admins.
- Our leave emails (new / confirm / pending / decision / on-leave digest) are turned off when `leave_portal` is on, because the leave portal sends its own. The attendance streak emails stay, and leave days from the portal still break no streak.
- The leave portal's device limit (1 mobile + 1 desktop) also applies to SSO logins. Accepted.

## Foundation (done first, committed)

- `prisma/schema.prisma` + migration `202612120001_class_sessions_leave_portal`:
  - Enum `AttendanceSessionKind` (CLASS, PRACTICE), and `AttendanceStatus.FIELD`.
  - `attendance_sessions.kind` and `taken_at`. The unique key (course, batch, date) is dropped and an index is kept.
  - New tables `leave_portal_course_maps`, `leave_portal_batch_maps` and `leave_portal_accounts`, with RLS (`course_isolation`).
- `src/lib/attendance.ts`:
  - Adds FIELD, the session kind labels and `isSessionKind`.
  - The tally counts FIELD as attended.
  - `today()` / `dhakaDate()` / `dhakaTime()` now work on Asia/Dhaka time.
- `src/lib/leavePortal/feed.ts` is the **read contract** (`isLeavePortalActive`, `presenceAt`, `leaveDays`, `fieldTrips`). Other workstreams import only this. `server.ts` holds placeholder implementations.
- Feature flag `leave_portal` (default OFF) in `src/lib/features.ts`.

## Workstreams (parallel)

### A. Roll call (API + teacher page)

**`src/app/api/attendance/sessions/route.ts`**
- GET `?batchName&date` → **list** of that day's sessions. Each has its records, kind, subject, takenAt and taker.
- GET `?id=` → one session.
- Range list stays as it is.
- POST creates a **new** session every time. The body is `{ batchName, date, kind, subject, records, teacherId, password, note }`.
  - CLASS requires a subject.
  - `date` must be today (Dhaka) or earlier.
  - The same teacher password check and rate limit apply.
- PUT `{ id, ... }` edits an existing session's records, subject and note. It needs a teacher password, records who edited it, and keeps `takenAt`.
- DELETE `?id=` is admin / `admin_attendance` only.
- Every write logs activity.

**`src/app/api/attendance/leaves/route.ts`**
- Keeps the old approved-leave lookup when `leave_portal` is off.
- When it is on, it uses `presenceAt(courseId, batchId, now)` and returns `{ studentId, status: 'EXCUSED' | 'FIELD' }`.

**`src/app/dashboard/attendance/page.tsx`**
- The page shows the day's sessions for the batch as cards: kind badge, topic, time, taker, and P/A/L/F/E counts.
- "New session" opens the session form:
  - Pick Class (with topic) or Practice.
  - The list is pre-filled: PRESENT by default, with EXCUSED / FIELD from leave.
  - Mark each student, then save with the teacher and password.
- Any session can be opened to edit it.
- The status buttons gain FIELD.

### B. Downstream (student page, reports, corrections, alerts)

**Pages and API**
- `src/app/api/attendance/me/route.ts` + the student attendance page:
  - Entries per session: date, time, kind, topic, status.
  - The page groups them by day, shows a topic-wise summary and Field Practical totals (via `fieldTrips`), and adds a FIELD label.
- `src/app/api/attendance/summary/route.ts` + `dashboard/admin/attendance-report`:
  - Per student: sessions held / attended, P/A/L/E/F, %, CLASS vs PRACTICE split, and field trips + minutes.
  - Topic-wise breakdown.
  - The XLSX export includes a per-session sheet.
- Correction requests already key on `session_id`. Show the session kind, topic and time in both the student and admin UIs. The student options exclude FIELD (already in `correctionOptions`).
- `src/app/api/reports/overview/route.ts`: per-session percentage (already per record) and the FIELD status.

**Emails**
- `src/lib/emailAlerts/daily.ts` streaks:
  - Order the student's records by `(date, takenAt)`, so a streak counts sessions.
  - EXCUSED and FIELD break nothing.
  - Leave days come from `leaveDays()` when `leave_portal` is on.
  - Dedupe key per streak start session.
- `src/lib/jobs/attendanceAlerts.ts`: same counting.
- Leave emails are gated off when `isLeavePortalActive(courseId)`:
  - `notifyNewLeaveRequest`
  - `runLeaveDigests`
  - `notifyStudentOfLeaveDecision`
- Update the affected tests: `test/attendance.test.ts`, `src/lib/emailAlerts/streak.test.ts` and `src/lib/attendanceCorrection.test.ts`.

**Per-student detail report** (owner request, 2026-12-12)
- Route: `dashboard/admin/attendance-report/student/[batchStudentId]`, with API `api/attendance/student-detail`.
- **Header:** identity, plus KPI cards: overall %, Class % vs Practice %, and counts of late, absent, on-leave and field trips with the time outside.
- **Day-by-day timeline:** every session with its time, kind, topic, status, who took it and the note, shown alongside the leave-portal leave windows and field exit→entry times.
- **Tables:** topic-wise table and current/longest streaks.
- **History:** correction history and emails sent.
- **Chart and output:** a daily chart, an Excel export and a print layout.
- **Leave-portal data:** `fieldTrips`, `leaveDays` and the new `studentLeaveHistory` (`src/lib/leavePortal/history.ts`, owned by C).

### C. Leave-portal integration (our portal)

**Environment** (server only; add to `.env.example` and `docker-compose.yml`)
- `LEAVE_PORTAL_SUPABASE_URL`
- `LEAVE_PORTAL_SERVICE_ROLE_KEY`
- `LEAVE_PORTAL_URL` (default `https://leave-portal.tasm-skill.asf.bd`)

**`src/lib/leavePortal/`**
- `client.ts`: a fetch wrapper for Supabase REST (`/rest/v1`) and GoTrue admin (`/auth/v1/admin/...`) with the service-role key. No new dependency; timeouts and clear errors.
- `server.ts`: the real implementations behind `feed.ts`. Reads `leave_requests` (approved, plus official / bulk_group columns when present), `scan_logs` (EXIT / ENTRY) and `profiles` by linked `lp_user_id`. Converts times to Dhaka.
- `provision.ts`: `ensureAccount(courseId, person)`:
  1. Look up `profiles` by mobile (`01XXXXXXXXX`). If found, link it (status LINKED).
  2. If not found, create it with `auth.admin.createUser`, using the same metadata the `admin-users` Edge Function sends. That covers the email `<mobile>@leave.assunnahfoundation.org`, a random password, `email_confirm`, user_metadata `{full_name, mobile, course_id, batch_id, course_ids, roll_number}` and app_metadata `{provisioned:true, role}`. Status CREATED.
  3. Students need a mapped and enabled batch. Teachers / Incharges need a course map.
  4. Errors (bad mobile, mobile used by another role, roll taken, inactive batch) are stored on `leave_portal_accounts`.
- `sso.ts`: `buildSsoUrl(session)`:
  1. Ensure the account exists.
  2. POST `/auth/v1/admin/generate_link {type:'magiclink', email}` and take `properties.hashed_token`.
  3. Return `${LEAVE_PORTAL_URL}/sso?token_hash=…&type=magiclink&next=<role home>`.

**Routes**
- `src/app/api/leave-portal/launch/route.ts`:
  - The session decides the role: student → student, teacher → teacher, admin → incharge. `?as=staff` is supported.
  - Redirects with `no-store` and `no-referrer`.
  - Public in the middleware like the pronunciation launch, checking the session itself.
- `src/app/api/admin/leave-portal/*`:
  - Read the leave portal's courses and batches, and save course / batch maps.
  - Bulk-sync a batch: ensure every roster student exists, with a preview first.
  - List accounts with errors and retry them.

**Pages**
- `dashboard/admin/leave-portal`: the mapping, sync and problem list.
- The student `student-dashboard/(portal)/leave` page shows the SSO launcher when `leave_portal` is on: an "Open Leave Portal" button, and an iframe like `PronunciationFrame` with `allow="camera"` for self-scan. Otherwise it keeps the current page.
- The staff "Student Leaves" menu entry opens the launcher when the flag is on. "Who's on Leave" reads from the portal too.
- Leave the old pages in place, hidden behind the flag.
- Register the menu item, permission and middleware public path.

### D. Gate-Access-Portal changes (separate repo; do not push without the owner's OK)

- `frontend`: a public `/sso` route.
  1. Call `supabase.auth.verifyOtp({ token_hash, type: 'magiclink' })`.
  2. Go through the normal post-login flow (profile load, `register_device`, forced password change skipped for provisioned SSO users).
  3. Navigate to `next`, limited to the role's own portal paths.
  4. Show a clear Bangla error when the link is expired or used.
- Allow being framed by `https://*.tasm-skill.asf.bd` (Cloudflare Pages `_headers`: `Content-Security-Policy: frame-ancestors 'self' https://*.tasm-skill.asf.bd https://tasm-skill.asf.bd`).
- If `handle_new_user` does not fill `staff_courses` from `course_ids`, add migration `0053` (with tests in `dev-tests/`) so provisioned Teacher / Incharge accounts get their courses.
- Make `must_change_password` false for accounts the integration creates, since they never use a password.
- Write a setup note with the env vars and the Supabase Auth settings to check.

## Rollout

1. Run the migration on the VPS (the entrypoint does it on deploy).
2. Set the leave-portal env vars in Coolify.
3. Deploy the leave-portal `/sso` page.
4. Per course: the super admin turns `leave_portal` on, then the admin maps the course and batches and runs sync.

`leave_portal` OFF = exactly the old leave behaviour. Per-session attendance is live for everyone as soon as the code is deployed.
