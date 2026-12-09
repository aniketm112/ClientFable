# LeadPilot AI — deployment and first-institute runbook

This document covers authentication, environment configuration, onboarding a real
institute, backups and the checks to run before handing the workspace over.

## 1. Authentication model

The Worker wraps its fetch handler once per isolate with `@freebuff/auth`
(`src/worker/index.ts`). Sign in with Freebuff owns `/auth/freebuff/*`:

- `/auth/freebuff/signin?returnTo=/path` starts sign-in.
- `/auth/freebuff/callback` is the only callback path.
- `/auth/freebuff/signout` is a POST-only sign-out.

Every API request is authenticated by `requireUser` (`src/worker/auth.ts`), then
`withTenant` (`src/worker/tenant.ts`) resolves the workspace and role. The tenant
key is `workspaces.workspace_id`, stored per row; the old `owner_sub` column is
renamed in place on upgrade. No API accepts a workspace id, role or owner id from
the body: `x-workspace-id` is honoured only for a member (or a read-only platform
admin), and every role check runs on the server.

When `FREEBUFF_CLIENT_ID` and `APP_ORIGIN` are absent **and** the request is on
loopback, the app runs with one development identity (`dev-user`). This cannot
activate on a deployed site because deployed origins are not loopback.

For local multi-tenant testing only, a loopback development request may set
`x-dev-user: <slug>` (3–40 lowercase letters/digits/hyphens). It creates the
identity `dev-<slug>`. It is ignored entirely whenever real auth is configured
and on any non-loopback origin. Never rely on it in production.

## 2. Environment variables

| Name | Required | Where | Purpose |
| --- | --- | --- | --- |
| `FREEBUFF_CLIENT_ID` | Yes, for real sign-in | Worker var (injected by Freebuff Sites auth) | Public OAuth client ID |
| `FREEBUFF_ISSUER` | Yes, for real sign-in | Worker var | Token issuer |
| `APP_ORIGIN` | Yes, for real sign-in | Worker var | Canonical https origin, e.g. `https://crm.example.com`. Must match the registered callback origin exactly |
| `DB` | Yes | D1 binding | All workspace data |
| `FILES` | Optional | R2 binding | File storage (capability shown in Settings) |
| `ASSETS` | Yes | Static assets binding | SPA assets |
| `WHATSAPP_VERIFY_TOKEN` | No | Worker secret | Enables the Meta webhook verification handshake only |
| `WHATSAPP_APP_SECRET` | No | Worker secret | Enables webhook signature verification only |
| `PLATFORM_ADMIN_SUBS` | Yes, for platform admin | Worker var, comma-separated Freebuff `sub` values | Explicit platform super admin bootstrap |
| `PLATFORM_ADMIN_EMAILS` | Yes, for platform admin | Worker var, comma-separated verified emails | Explicit platform super admin bootstrap |

### Super Admin bootstrap (never automatic)

1. Decide which Freebuff account(s) own the platform. Add their verified email to
   `PLATFORM_ADMIN_EMAILS` (or their `sub` to `PLATFORM_ADMIN_SUBS`) as a Worker
   variable for the deployed environment.
2. Sign in with that account; `/api/me` reports `platformRole: "super_admin"`.
3. Create the first business with `POST /api/platform/workspaces` (name, industry,
   Business Admin email). The admin is invited by email; the invitation becomes a
   membership when that address signs in with a verified account.
4. Removing an email from the list does not demote an existing admin. Use
   `PATCH /api/platform/users/:sub`; the last platform admin cannot be demoted.

Notifications (invite and renewal emails) are not sent yet: tell the Business
Admin which address to sign in with. Email delivery needs an owner-approved provider.

There is no client secret and no session secret for Freebuff auth. Never place
any of these values in `src/app` or in committed files; `FREEBUFF_CLIENT_ID`
and `APP_ORIGIN` are public, the WhatsApp values are secrets.

Configure auth (Freebuff Desktop): `sites_enable_auth` for the site, passing the
local Worker origin for development. It returns development variables for
local use and registers production callbacks at
`https://<canonical-origin>/auth/freebuff/callback`. Keep the development and
production client IDs separate; never point production at the development
client.

### Public FAQ page

Off by default. A Business Admin enables it in **Settings → Public FAQ page** (or the
FAQ manager); the server generates a slug and serves only approved answers at
`/faq/<slug>`. Disabling returns 404 immediately and keeps the slug. The page needs no
auth and no extra binding. Chatbot rate limiting is per isolate (best-effort); add a
Cloudflare WAF rate-limit rule on `/api/public/faq/*` for a hard global limit.

### WhatsApp Cloud API

Nothing is sent until all of these are set **and** the owner flips sending on:

| Variable | Purpose |
| --- | --- |
| `WHATSAPP_VERIFY_TOKEN` | Webhook subscription challenge |
| `WHATSAPP_APP_SECRET` | HMAC verification of webhook payloads |
| `WHATSAPP_TOKEN_KEY` | base64 32-byte AES-GCM key for stored access tokens (`openssl rand -base64 32`) |
| `WHATSAPP_SEND_ENABLED` | `true` only when outbound messaging is authorised and funded |
| `WHATSAPP_API_VERSION` | optional, defaults to `v23.0` |

Create a Meta app with the WhatsApp product, a WhatsApp Business Account, a verified
phone number and a permanent system-user token, then enter the WABA ID, phone number ID
and token in **WhatsApp → Cloud API connection** (the token is encrypted server-side and
never returned). Register `https://<origin>/api/whatsapp/webhook` in Meta. Free-form text
sending is implemented; Meta requires approved templates outside a 24-hour window, so
add template sending before relying on outbound messages. Keep sending disabled until
then.

## 3. Deployment checklist

1. D1 database bound as `DB`; R2 bound as `FILES` (optional).
2. `sites_enable_auth` run for the deployed origin; production callback matches
   `APP_ORIGIN` exactly.
3. Deploy and confirm `/api/auth/status` reports `{"mode":"freebuff"}`.
4. Signed out: `/api/me` returns 401 and the UI shows the sign-in page.
5. Sign in; confirm the workspace opens at `/setup` and is empty.
6. Confirm no demo data is inserted automatically (`SELECT COUNT(*) FROM leads`).
7. With a second Freebuff account, confirm both accounts see only their own data;
   selecting the other workspace returns 403 and reading another lead returns 404.
8. Invite the second account as Staff, sign in as it, and confirm writes are
   allowed but settings, backups, member management and course changes return 403.
9. Confirm only the configured platform admin address can reach `/api/platform/*`.
10. Suspend a workspace and a user in the platform API; both are refused on the
    next request. Reactivate them.
11. Send a state-changing request with a foreign `Origin`; expect 403.
12. Confirm responses carry `Cache-Control: private, no-store`.
13. Confirm no WhatsApp credentials are present unless messaging is being
    intentionally prepared; `WHATSAPP_SEND_ENABLED` is unset (the app never sends).
13a. Public FAQ: enable it, open `/faq/<slug>` signed out, confirm only approved
    answers appear, pending answers are absent, and the chatbot declines unknown
    questions. Disable it and confirm 404.
13b. Import a small CSV: rows arrive pending with duplicate/invalid counts, and
    nothing is public until approval.
14. Keep `x-dev-user` out of production expectations: it only works on loopback
    with auth unconfigured.
15. Confirm `audit_log` gained rows for the invitations, role changes and
    suspensions performed above.

Local Worker smoke test before deploying (workerd, not just the Vite dev server):

```sh
npx wrangler dev --config wrangler.jsonc --local
```

## 4. First-institute onboarding

1. The owner signs in with Freebuff. A new workspace is created as
   `uninitialized`, with no leads, counsellors, courses or sample records, and
   the app routes to `/setup`.
2. In **Set up your institute**, the owner enters:
   - Institute name, contact phone/email, address and office timings.
   - Courses with fees and batch timings (used by counsellors as the fee source).
   - Counsellors (reuses the existing counsellor form).
   - Approved AI knowledge-base answers (the assistant quotes only these).
3. **Finish setup** marks the workspace onboarded and `real`.
4. The owner can reach the checklist later from Settings or `/setup`.
5. If the workspace is still empty, the owner may explicitly choose
   **Explore with sample data**. This is the only way a new workspace receives
   demo records.

### Controlled onboarding (current model)

Public sign-up does **not** create a workspace in production. The flow is:

1. The platform Super Admin signs in and opens `/platform`.
2. **New business** → name, industry and the Business Admin's email. The workspace
   starts empty and uninitialised; an invitation is stored for that exact address.
3. The Business Admin signs in with that verified Freebuff account. The invitation
   becomes a Business Admin membership and `/setup` opens.
4. The admin selects the business type, fills details, courses/services, team and
   approved answers, then **Finish setup**.
5. Staff are invited from **Settings → Team access**. They sign in with the invited
   address; the invitation becomes a Staff membership. Invitation emails are not
   sent yet.

A signed-in account with no membership and no invitation receives
`403 workspace_pending` and the "Access pending" screen. The loopback development
identity and platform admins are the only accounts that auto-provision a workspace.

### Industry and pipeline configuration

- Business type is chosen by the platform admin at creation and can be changed by a
  Business Admin in Setup or **Settings → Industry & pipeline**. Changing it resets
  custom stages to that industry's default (audited); existing records keep their
  stage keys.
- Business Admins can rename stages, add/remove them and mark each open/won/lost
  (2–12 stages, at least one won and one lost). Analytics use these kinds for
  conversion and pipeline value.

### Converting the demo workspace to a real one

The sample workspace is marked `demo` in the sidebar and in Settings. To use it
for a real institute, first download a backup, then use **Clear workspace**
(type `CLEAR`). That removes the fictional records and marks the workspace
`real`; complete the setup checklist afterwards. Sample data is never restored
automatically.

## 5. Backups and exports

- **Full JSON backup:** Settings → Data & backups → Backup. The owner-scoped
  file contains the workspace profile, courses, counsellors, leads, lead notes,
  follow-ups, approved answers, templates and the (never-sent) outbox.
- **CSV analytics:** Analytics → Export CSV. Contains totals, monthly trend,
  sources, counsellors, stages, courses and cities from the live payload.
- **Operator database export:** with Cloudflare credentials, run
  `npx wrangler d1 export <database> --remote --output=backup.sql`. Do not store
  that file in the repository or commit it.
- Take a JSON backup before any clear, restore or import operation, and keep it
  outside the workspace.

## 6. Security invariants

- Every SQL statement on tenant data filters by `workspace_id`; joins also match
  `workspace_id`. Roles come from `workspace_members`, never from the request.
- Suspended users and suspended workspaces are refused on the next request.
- Every privileged action (invitations, role changes, suspension, platform
  workspace access) is written to `audit_log`.
- Foreign records return 404 for read, update and delete.
- Mutations require a same-origin `Origin` header.
- API responses are `private, no-store`.
- No secret is read by the frontend; the WhatsApp webhook is the only public
  write endpoint and answers 503 without credentials.
- The assistant performs local matching against approved answers only; it never
  calls an external model.
