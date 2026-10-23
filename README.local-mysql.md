# Run this project with local MySQL

1. Install MySQL Server on your laptop.
2. Create a database named `ecom_erp`.
3. Copy `.env.local.example` to `.env.local` and update the MySQL credentials.
4. Install dependencies:
   npm install
5. Start the app:
   npm run dev

The app will auto-create the needed tables on first run.

### Activity Reports after moving or upgrading the app

Copying code does not upgrade an existing database until the new app process
initializes its schema. Older installations may have `activity_events` without
the nullable `details` JSON column used by reports and activity snapshots.
Startup now adds that column automatically and preserves existing activity rows.
Historical events without snapshots remain readable; their missing details cannot
be reconstructed by this upgrade.

On the destination system, stop the old app process, install the updated code,
run `npm install`, then `npm run build` and `npm run start` for production
(or restart `npm run dev` for development). Generate the report again.
The configured database user needs permission to perform the schema upgrade.
If reports still fail, inspect the server terminal for
`[activity-reports] Request failed: <code>`; this diagnostic omits SQL and credentials.

Schema initialization is shared by concurrent requests and runs once per Node
process, with a retry after failure. Restart the application after deploying
schema changes. The MySQL pool is also shared within a process, including during
development reloads. Its default maximum is 5 connections; set
`MYSQL_CONNECTION_LIMIT` (1–100) to override it. Idle connections are cleaned up
after 60 seconds, and at most 100 requests can wait for a pool connection.

Each server process or serverless instance has its own pool. Budget the total
across all instances and other database clients against MySQL's `max_connections`
and any account connection limit. Changing the pool limit requires an app restart;
it does not change MySQL's server settings.

Purchase materials are unique per company, item code and color. For example,
`501 / White` and `501 / Ivory` can coexist. Startup also upgrades the old
code-only index on existing databases without changing material IDs or purchase
links. Color matching ignores case and outer spaces; blank colors count as one
variant. If existing duplicate variants prevent the upgrade, initialization
reports the conflict without deleting or merging records.

After updating the code, restart the app (`npm run dev`, or rebuild and restart
for production) and open Purchase. The schema upgrade runs automatically on the
next database request. Purchase-entry Excel imports now accept a `Color` column;
it is required when the item code has multiple variants. Download a new template
from Purchase to include this column.

Run `node tests/purchase-variants.cjs` for the MySQL integration checks. These use
the configured MySQL connection to create and remove a separate, randomly named
test database, so the test user needs database creation privileges.

## Server access controls

After this update, existing users must sign in once again. Existing passwords
continue to work; successful login upgrades legacy password hashes to salted
scrypt hashes. New accounts are created by an administrator with a password of
at least eight characters. Public signup and automatic company assignment are
disabled. An account without company access cannot sign in.

Sessions use a server-verified HttpOnly cookie and expire after 12 hours. Logout
revokes the server session. Cookies are marked Secure when the app is served over
HTTPS. Ten sign-in attempts per account are allowed within a 15-minute window.
Configure the reverse proxy to preserve the app's public request origin.

Database reads are restricted to assigned companies. Existing dashboard and
lookup read visibility is retained within those companies. Admins can edit their
company data; managers can edit operational data; data executives can edit
purchases, procurement, payments and SKU/pricing records; content and image
executives can edit content/images; viewers cannot edit. Pricing policy changes
require admin access. User access changes require admin rights in the target
company. Global account deletion, company creation and AI SQL reports require
admin access to every company. An administrator cannot delete their own account
or change their own access through these APIs.

The generic API rejects raw SQL, unlisted tables, SQL expressions in selected
columns, credential columns, cross-company record links, and updates/deletes
without explicit filters. Imports and storage mutations use the same server
session. Product-image URLs remain public for their existing catalog use. Sales
sync continues to use its separate server token.

Keep real credentials in `.env` or deployment secrets. The example config and
Apps Script template contain placeholders. If credentials previously included in
those files were shared, replace them with new service credentials and update
the connected Apps Script token at the same time.

Run `node tests/server-security.cjs` for isolated MySQL integration checks covering
sessions, permissions, SQL/filter validation, imports, storage and revocation.

Uploaded product images are stored locally on this laptop inside:

```
public/uploads
```

The `images` MySQL table stores only the relative file path and metadata.
