# Administrator guide

## Set up a school term

1. Sign in at `/staff` with an administrator account.
2. Under **School profile**, enter the school name and details. Upload a PNG, JPEG or WebP crest no larger than 512 KB. SVG, oversized files and files with a mismatched image signature are rejected.
3. Under **Sessions & terms**, create the academic session and term and mark the current session.
4. Under **Classes & subjects**, create the classes and subjects. Under **People**, create or import student accounts, manage login details, and create teacher accounts. Assign teachers to classes and subjects under **Classes & subjects**.
5. Review **Question banks**, then help teachers set up and publish their CA and EXAM assessments.

![School profile and logo upload screen](../screenshots/admin-logo-invalid.png)

## Giving students their login details

Student usernames use the admission number when one is supplied; otherwise the system creates a name-based username and adds a number when needed. Student passwords are six readable lowercase letters or digits and are stored only as scrypt hashes. The generated password is shown once when the account is created or reset. It is never included in audit details.

From **People → Accounts and import**, create one student or import a CSV with `fullName` and optional `admissionNumber` columns. The existing one-time credential list stays on screen after import. Select **Print login slips** to print the student slips and supervisor class list. Give each slip privately; the print view warns that passwords are shown only at creation time.

Use **People → Find a student** to search by partial name, admission number, or username and filter by class. **Give new login details** changes the password, ends the student's other sessions, shows a printable slip, and records who issued the details without recording the password. **Disable** prevents future sign-in and ends current sessions.

From **Classes & subjects**, select **Reset logins** beside a class to issue new details for every enrolled student. Confirm the action before printing. The reset is refused while a student in that class has an assessment in progress.

Under **School profile → Student login rules**, administrators can require students to choose their own password at first sign-in (off by default), and can enable teacher-issued resets for students in teachers' assigned classes (off by default). Staff accounts always require a password change at first sign-in. The per-username-and-IP student throttle allows at most five failed guesses before a five-minute block: **up to 60 guesses per hour for one username/IP pair**. The global per-IP limiter also applies.

## Review staff access

Open **Staff access** to see the effective `STAFF_ALLOWED_CIDRS` and the last blocked staff sign-in IP addresses. If the setting is absent, the API allows localhost only. To allow a teacher PC, put its fixed IPv4 address or approved CIDR in `STAFF_ALLOWED_CIDRS` in `apps/api/.env`, separated by commas, then restart the API. The sign-in service does not trust forwarded proxy headers.

If a teacher cannot sign in, confirm they are using `/staff`, check this allowlist, and confirm their account is active and assigned. A blocked IP is recorded in the audit log without recording a password.

## Review results and term totals

Use **Exams** to manage published assessments and **Term score sheets** to review weighted scores. Confirm the CA and EXAM weights add to 100%; the score sheet displays a warning when they do not. Voided attempts remain in the history with answers and a reason, while only non-void submitted or expired sittings count toward results and term totals.

## Student exam guidance

The student exam header includes **Help**, which opens **How to Take Your Exam**. The guide covers selecting answers, automatic saving, paper essays and the paper code, the timer, and submission.

![Student exam guide](../screenshots/exam-guide-390x844.png)

## HTTPS on student and teacher PCs

For LAN HTTPS setup and CA installation on each student and teacher PC, follow [HTTPS certificate setup](../https-deployment.md). Keep the CA and server private keys on the server; distribute only `ca.crt`.
