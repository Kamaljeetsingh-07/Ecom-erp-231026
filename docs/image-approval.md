# Image approval

Open Image Management and select a SKU. Each physical image (Amazon, A+ Amazon,
Flipkart and Raw Photo) has its own Pending, Approved or Disapproved status.
Disapproval requires remarks of up to 2,000 characters. Everyone with image view
access can see the current decision, remarks, reviewer and review time.

Company administrators can review images automatically. To delegate reviews,
open User Management, select the user and company, then enable Image Management
View and Approve / Disapprove. Save permissions; the user signs in again to load
the new rights. Review access does not require upload/edit/delete access.

Existing and newly uploaded images start Pending. On the first database request,
the existing MySQL schema initializer adds the approval columns automatically.
Changing an image's storage path, SKU or platform resets its approval. Existing
file paths cannot be overwritten. Text content tabs are excluded from review.
The SKU list and CSV export include counts for each approval status.

Review writes are company-scoped and record the authenticated reviewer's email
and server UTC time. The dedicated endpoint also writes an audit entry. The
generic database API rejects client-supplied approval fields.

Verification: `node --test tests/image-approval.cjs tests/mysql-pool.cjs`.
