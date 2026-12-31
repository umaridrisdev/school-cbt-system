# LAN pilot runbook (Phase 5)

Goal: finish with **measured** evidence that the system is ready for wider use, not an opinion.
Work through the stages in order and stop at the first failure — fix it, then repeat that stage.

## What each tool does

| Tool | Where it runs | Purpose |
| --- | --- | --- |
| `npm run pilot:seed -- --students 60 --questions 40 --minutes 30` | server | Creates disposable `pilot001…` students, a `pilot.teacher`, and a **new published exam**. Prints the shared pilot password once. |
| `node scripts/pilot/load-test.mjs --base http://<server-ip>:3000 --password '…' --students 60` | server or any PC on the LAN | Simulates N students over the real API: login, start, answer every question (including changed, duplicated and out-of-order saves), submit. Prints latency percentiles and PASS/FAIL. Needs only Node. |
| `npm run pilot:verify` | server | Audits the database afterwards: every stored answer equals the last acknowledged save, scores equal a fresh recalculation, nothing left unfinished. |
| `scripts\pilot\monitor.ps1` | server (PowerShell) | CPU, free memory, node/postgres memory, connections, health latency every 5 s → CSV + summary. |
| `scripts\pilot\recovery-drill.ps1` | server (PowerShell) | Backs up, restores into a scratch database, compares row counts. |
| `scripts\deployment\install-service.ps1` | server (admin PowerShell) | Installs the app as an auto-starting, auto-restarting Windows service (needs NSSM). |
| `npm run pilot:seed -- --cleanup` | server | Deletes **all** pilot accounts, exams and attempts. Do this when the pilot ends. |

`--think "2,6"` (seconds between questions, the default) imitates real students. `--think "0.1,0.6"` is a
stress run (several times the real load). Each load-test run needs a fresh `pilot:seed` (one attempt per student per exam).
Logins are limited to 120 per minute per IP address; the default `--stagger 10` spreads 60 logins safely.

## Before Stage 1 — prepare the server (tick every box)

- [ ] Windows power plan: **High performance**, sleep and hibernate **never**, screen off is fine.
- [ ] Windows Update **Active hours** cover exam times; no restart pending.
- [ ] Server has a DHCP reservation (or verified static IP) on the ZTE K10; Wi-Fi network profile is **Private**.
- [ ] Firewall rule allows TCP 3000 on the **Private** profile only.
- [ ] App installed as a service (`install-service.ps1`) — reboot the PC once and confirm `http://<server-ip>:3000` comes back without anyone logging in.
- [ ] `/api/health` answers `{"ok":true,"db":true,…}` from a student PC.
- [ ] Backup folder is on a **different physical drive** (external disk); `recovery-drill.ps1` passes once.
- [ ] Internet disconnected from the router and the app still works.
- [ ] Server and router on a UPS if available. Other applications closed during tests.
- [ ] Wi-Fi password is not shared with students beyond the pilot group. (The pilot uses plain HTTP: anyone on the Wi-Fi can read passwords. Keep the pilot Wi-Fi private; plan HTTPS before production.)
- [ ] Look up the **maximum number of Wi-Fi clients** the ZTE K10 supports (admin page or spec sheet) and write it down. Consumer routers often start dropping devices well below the advertised figure.

## Stage plan

| Stage | Who | What to do | Pass when |
| --- | --- | --- | --- |
| 0. Baseline | Server only | `pilot:seed --students 5`, then load test against `localhost` with `--students 5`, then `pilot:verify`. | Load test PASS, verify PASS. Proves the install works before any student is involved. |
| 1. Five real students | 1 teacher, 1 admin, 5 students on Wi-Fi | Use the **real workflow, not pilot data**: admin creates the class, subject, teacher, students (CSV import); teacher builds a bank (10–20 questions) and an exam, publishes; 5 students sit it. Run `monitor.ps1` in the background. | Every item in the acceptance checklist below is ticked; no student needed help beyond instructions. |
| 2. Ten real students | 10 students | Repeat with a new exam. Include one deliberate disruption (below). | Same, plus no confirmed answer lost during the disruption. |
| 3. Fifteen to twenty students | 15–20 students | Repeat with a full-length exam. Watch the monitor window. | Same; peak CPU, memory and latency inside the limits below. |
| 4a. 60 sessions, server | Server (`localhost`) | `pilot:seed --students 60 --questions 40`, then load test `--students 60` at default think time, then once more with `--think 0.1,0.6`. `pilot:verify` after each. | Load test PASS and verify PASS both times. |
| 4b. 60 sessions, through the router | A laptop on the **Wi-Fi** | Same as 4a with `--base http://<server-ip>:3000`. Run while 15–20 real devices are connected if possible. | Load test PASS. Compare latency with 4a: a big jump means the router/Wi-Fi, not the server, is the limit. |
| 4c. Router association test | 60 devices (phones count) | Everyone joins the Wi-Fi and opens the login page, then stays connected for 10 minutes. Count dropped devices and failed page loads. | No device dropped or unable to load the page. |
| 5. Recovery drills | Server | All drills below. | Every drill behaves as described. |

A single laptop running the load test is **one** Wi-Fi client. It proves the server and the app, not the router's
capacity for 60 real devices. Only real devices (stages 3 and 4c) test that.

## Disruption drills (do 1–4 during Stages 2–3, with students mid-exam)

| # | Drill | Expected |
|---|---|---|
| 1 | Close a student's browser tab, reopen, sign in again. | Exam resumes on the same question list, earlier answers are shown, clock kept running. |
| 2 | Turn a student PC's Wi-Fi off for 30 s, answer two questions while offline, turn it back on. | Banner says answers are not saved; after reconnecting it turns to "All answers saved"; the two answers are present after a refresh. |
| 3 | Restart the app service (`nssm restart DarussaadaCBT`) while students answer. | Students see "not saved" for a few seconds, then it recovers automatically. Nothing lost. (Reproduce with the load test: add `--expect-outage`.) |
| 4 | Power-cycle the router for ~1 minute. | Same as drill 2 for everyone at once. After the router is back everyone recovers without signing in again (sessions last 8 h). |
| 5 | After hours, back up, then pull the server's power plug (or hold the power button) mid-exam; start it again. | Windows starts, the service and PostgreSQL start by themselves, `/api/health` is OK, students resume. Run `pilot:verify` (pilot exam) or compare answer counts. |
| 6 | Let a student leave without submitting. | At the deadline (+5 s) the server auto-submits and marks it; the attempts table shows "Auto-submitted". |
| 7 | `recovery-drill.ps1` | PASS, and the restore time is written in the report. |
| 8 | Unplug the router's WAN/internet. | No effect on the exam. |

## Acceptance checklist (plan section 11)

Tick only what you personally observed.

- [ ] An administrator can create accounts and assign students to classes (including CSV import).
- [ ] A teacher can prepare and schedule an objective exam.
- [ ] Students on the ZTE K10 can log in and take the same exam at the same time.
- [ ] Answers are saved and acknowledged by the server (the green "All answers saved" state).
- [ ] Refresh and brief disconnection do not silently discard confirmed answers (drills 1–3).
- [ ] The server enforces the deadline and prevents duplicate submissions (drill 6; double-click Submit).
- [ ] Scores match the configured marking rules (`pilot:verify` PASS; manually mark one real student's paper and compare).
- [ ] Results are restricted until authorized release. **Not yet fully testable: the release screen is Phase 4.** Today, exams set to "after approval" show students "submitted" only; staff see scores in the attempts table.
- [ ] The system works with no internet (drill 8).
- [ ] Backups restore successfully (drill 7).

## Proposed go / no-go limits

These are suggestions to adapt, not facts about your hardware. Record what you measure against them.

| Measure | Limit | Source |
|---|---|---|
| Load test at 60 students (default think time) | PASS on all lines | `load-test.mjs` |
| Answer save latency | p95 < 500 ms, p99 < 1000 ms | `load-test.mjs` |
| `pilot:verify` | All checks pass | `pilot:verify` |
| Lost confirmed answers | 0 | `pilot:verify`, drills |
| Peak CPU (sustained, not a spike) | < 80 % | `monitor.ps1` |
| Lowest free memory | > 1.5 GB | `monitor.ps1` |
| DB connections | well below 100 (PostgreSQL default max) | `monitor.ps1` |
| Devices dropped by the router at 4c | 0 | observation |
| Server comes back by itself after power loss | yes | drill 5 |
| Restore verified | yes, time recorded | drill 7 |

If a limit fails, record it as a finding. A measured "not ready, because X" is a valid pilot result.

## When the pilot is over

1. `npm run pilot:seed -- --cleanup` — removes the shared-password pilot accounts and all pilot data.
2. Keep the CSV files and load-test JSON reports; attach them to `docs/pilot-report-template.md`.
3. Change the administrator password and rotate the database password if they were shared during testing.
