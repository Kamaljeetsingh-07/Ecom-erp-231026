# Local Gmail activity digest

The app records server-confirmed business changes, then a separate local Node worker
sends daily Gmail summaries. No public scheduler URL or inbound mail port is needed.
Keep the PC awake, MySQL available and the worker running with outbound internet.

## Setup

1. Enable Google 2-Step Verification and create a dedicated App Password:
   https://support.google.com/accounts/answer/185833 . Availability can depend on account policy.
2. Add these private values to `.env.local` (already ignored by Git):

   ```dotenv
   GMAIL_USER=your-account@gmail.com
   GMAIL_APP_PASSWORD=your-16-character-app-password
   ```

   Use the existing MYSQL environment settings. Never put credentials in NEXT_PUBLIC variables.
   Do not share the password in chat. SMTP uses smtp.gmail.com:465 with TLS.
3. Run `npm run build`, restart the ERP, and run `npm run mail:worker` in the project.
4. Open Administration → Activity emails. Check Gmail configuration and worker heartbeat.
   Select daily recipients, set the time in IST and enable the schedule separately for each company.
   No recipients are selected by default. Select admins explicitly if they should receive team reports.
5. To register the worker for Windows sign-in, run
   `powershell -ExecutionPolicy Bypass -File scripts/install-digest-task.ps1`.
   The installer does not start or enable sending. Start the task through Task Scheduler.
   Default task runs while your Windows account is signed in. For operation after sign-out,
   set **Run whether user is logged on or not** in Task Scheduler and enter Windows credentials
   there. Keep the project path fixed. Restart the worker after changing environment values.

## Delivery and privacy

- Active users get only events whose authenticated actor ID matches their user ID.
  Only users selected in Activity emails receive the digest; the team summary still includes
  work performed by unselected users. New accounts are not automatically subscribed.
  Company admins receive all events for that company. Recipients are current account emails;
  there are no CC/BCC lists. Multiple company access yields separate emails per company.
- First period starts at midnight IST on the day settings are first saved. Subsequent periods are contiguous
  cutoff-to-cutoff, including activity after the previous evening's mail. There is no historical backfill.
- Offline periods catch up one period per worker cycle. A disabled schedule pauses processing;
  re-enabling catches up from its saved cutoff. Time edits apply to future cutoffs; an overdue
  period retains its original cutoff. No-activity emails are sent too.
- MySQL named locks and unique recipient/period keys prevent concurrent normal sends.
  Explicit SMTP rejections retry up to three times, at least one worker cycle apart.
  Network uncertainty/process crashes after sending are marked `uncertain`; never automatically
  resend these. Check the Gmail Sent folder before taking any manual action. SMTP cannot guarantee
  exactly-once delivery. `sent` means SMTP acceptance, not inbox receipt.
- Admin history shows the latest 50 deliveries. It includes sanitized error codes, not credentials.
  Gmail has sending limits; a large team or long offline catch-up may hit them.

## What is recorded

Generic company-scoped create/update/delete operations (SKUs, CMS, images, procurement,
payments, receipts, ledger records and other business tables), individual image review,
SKU/CMS/purchase imports, opening stock saves, pricing policy saves and automated sales sync.
Imports report row counts; repeated content autosaves count separately. Counts are actions/rows,
not unique objects. Emails group all activity by user and SKU, with action counts and no per-event timeline.
The log stores identifiers and actor names, never passwords or complete document contents.
User account/security management, login/page views, downloads and local unsaved edits are not
included in this business-activity report. Newly added write endpoints must call `logActivity`
inside their database transaction. Failed transactions roll back their activity entries too.

## Validation

`npm run typecheck`, `npm run lint`, `npm run build`, and
`node --test tests/activity-digest.cjs`. SMTP activation requires the real Gmail App Password.
Validate with a controlled company's schedule before enabling other companies.

## Notify mail

Administration → Notify mail lets a company admin choose active company users, write a
subject and plain-text message, preview the styled HTML, and queue the notification.
The same local mail worker sends it on its next cycle, independently of daily schedules.
The HTML escapes entered text and preserves line breaks. Each recipient receives a separate
email; addresses are never shared through CC/BCC. Selection here does not change digest subscriptions.
History shows pending/sent/failed/uncertain/skipped recipient counts for each subject.
The sender must still be an active company admin and recipients must still have active company
access when sending occurs. Removed access is skipped. Repeated submissions with the same request
ID and payload do not queue duplicates. Explicit delivery failures retry up to three times;
uncertain delivery is not resent automatically. No attachments or external email addresses are supported.
Restart both the ERP server and existing mail worker after installing these changes.
