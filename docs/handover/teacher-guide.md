# Teacher guide

This guide follows the current teacher screens. Use the staff portal at `/staff` and sign in with your teacher account.

## Set up a term

Ask an administrator to create the academic session and term, create the class and subject, enrol students, and assign you to the class and subject. The term score sheet lists published or closed assessments for the selected class, subject and term.

## Create and publish the first CA

1. Open **Exams** and choose **Create exam**.
2. Enter the title, subject, term, class, duration, and the first CA's date and time window. Choose **CA** and set its weight.
3. Add questions from the question bank. Review the selected questions and the total marks.
4. Save the draft, check the date and class, then publish it.

![Teacher exam screen](../screenshots/teacher-essay-marking-1366x768.png)

## Create the second CA and the examination

Create the second CA as a separate assessment with its own date and time. Create the EXAM on its own date, choose **EXAM**, set its weight, and add its MCQ and essay questions. The system rejects a published CA and EXAM whose time windows overlap for the same class. An end time that exactly matches the other assessment's start time is accepted.

If you see the overlap message, read the named assessment and change one time window before publishing. Do not change the class assignment just to bypass the check.

## Mark essays by paper code

1. Open the exam's **Mark essays** screen.
2. Search using the five-character paper code. Lowercase letters and spaces are accepted. You can also search by student name.
3. Enter each essay score within its displayed maximum and choose **Save marks**. Scores below zero or above the question maximum are rejected.
4. The system records each score change with the previous and new values in the audit log.

![Essay marking screen](../screenshots/teacher-essay-marking-1366x768.png)

## Results, release and printing

Open **Results** for the assessment to review candidate scores. Results with essay questions remain blocked for a student until all that student's essay marks are entered. Use **Release** to show a student's result, **Release all results** for eligible students, or **Withdraw** to hide a released result again. The student sees a released result on their own account.

Use **Class Result Sheet** to print the class view and **Student Result Slip** to select and print an individual result. Check the print preview before sending it to a printer.

![Released results screen](../screenshots/results-released.png)

![Printable class result sheet](../screenshots/result-class-sheet.png)

![Printable student result slip](../screenshots/result-student-slip.png)

## Term score sheet

Open **Term score sheets**, then select the class, subject and term. The sheet combines each assessment's raw score with its configured weight and calculates the term total. A warning appears if configured weights do not total 100%. **Print Sheet** opens the browser print view; **Download CSV (Excel)** exports a UTF-8 BOM CSV for Excel.

![Term score sheet and weight warning](../screenshots/term-score-sheet.png)

## Staff sign-in help

The staff portal is `/staff`. Staff sign-in is limited by `STAFF_ALLOWED_CIDRS`; when unset, only localhost is allowed. Ask the administrator to add the teacher PC's fixed IPv4 address or CIDR and restart the API. Administrators can view the current allowlist and recent blocked IPs under **Staff access**.
