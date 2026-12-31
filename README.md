# School CBT System

A configurable computer-based testing system for schools. Administrators can set the
school name, motto, logo, address, grading rules, classes, subjects, users, and exams.

Monorepo: `apps/api` (Express + Prisma + PostgreSQL), `apps/web` (React + Vite + Tailwind),
`packages/shared` (Zod schemas shared by both).

**Phase 1 delivers:** administrator sign-in, forced password change, school profile and grading
rules, academic sessions and terms, classes, subjects, teacher assignments, user management
(create, disable, reset password, CSV student import, enrolment) and an audit log.

Security basics in place: bcrypt password hashing, server-side sessions in an httpOnly cookie,
per-account lockout plus per-IP login throttling, role checks on every API route, audit trail.

See `docs/deployment.md` to install, `docs/recovery.md` to restore backups.
Development: `npm run dev:api` and `npm run dev:web` (web proxies `/api` to port 3000).

**Phase 2 adds:** question banks (per subject, owned by a teacher), multiple-choice questions with
CSV import, and an exam builder: classes, term, schedule, duration, shuffling, backtracking,
resume, negative marking and result-release rules. Publishing validates the exam and freezes a
copy of every question, so later edits to a bank never change a published exam.

Teachers can only create banks and exams for the subjects, and exams for the classes, an
administrator has assigned to them (Classes & subjects → Teacher assignments).

**Phase 3 adds:** the student exam engine. Students see the exams assigned to their class, read the
rules, and start; the server fixes the deadline (start + duration, never later than the exam's end
time) and shuffles questions and options once. Each answer is saved to the server and only shown as
"saved" after the server confirms it; failed saves are kept and retried, including after a page refresh.
Time runs from the server's clock. At the deadline, or when a student submits, the server marks the
attempt once (a background job also submits attempts of students who never came back). Correct answers
never leave the server. Staff get a live attempts table per exam with a "Reset" action (audit-logged).

**Phase 4 adds:** complete exam results and reporting suite.
- Teacher/Admin Results Screen: student scores, percentage, letter grades, pass/fail status, and class summary statistics (average, highest, lowest, pass rate).
- Question-level item analysis: percent correct per question, unattempted counts, and common misconception analysis (most-chosen wrong option).
- Controlled score release: bulk release/withdrawal and individual student score release for `AFTER_APPROVAL` exams.
- Auditable manual score adjustments: additive/deductive adjustments with mandatory audit reason; repeatability preserved.
- Printable result sheets: browser print-styled official Class Result Sheets and individual Student CBT Examination Slips with school stamp blocks.
- Excel CSV Export: UTF-8 with BOM format for spreadsheet compatibility.
- Fuller audit trail: filtering by action, actor, date range, and pagination.

**Production Hardening:**
- Server-side backtracking enforcement: attempt furthest index tracking prevents skipping backwards when `allowBacktrack` is false.
- Make-up sitting / retake management: auditable retake grants allowing multiple attempts per student (`attemptNumber`).
- Question diagram / figure uploads: local authenticated image storage and rendering in student exam runner.
- Self-service password change: voluntary password updating from user header.
- LAN TLS / HTTPS readiness: local CA and TLS certificate generation script (`scripts/deployment/generate-ssl.ps1`) with strict HSTS and secure cookies.
- Automated scheduled backups: Windows Task Scheduler registration script (`scripts/backup/schedule-backup.ps1`) for nightly external drive backups.

**Phase 5 tooling:** `docs/pilot-runbook.md` (staged 5 → 10 → 20 → 60 pilot, disruption drills, acceptance
checklist, go/no-go limits), `docs/pilot-report-2026-10-18.md` with measured evidence, a dependency-free load test
(`scripts/pilot/load-test.mjs`), a database audit (`npm run pilot:verify`), Windows monitoring and
backup-restore drill scripts, and a Windows service installer. Passwords use Node's built-in scrypt (legacy bcrypt hashes verified automatically).

