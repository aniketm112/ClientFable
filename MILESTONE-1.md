# Milestone 1 — audit and security foundation

Status: implemented locally and tested; **not deployed**. Production infrastructure
belongs to the owner and is not created by this milestone.

## 1. Technical audit (December 2026)

### Implemented and working

- React 19 + Vite 8 SPA (`src/app`), Hono Worker API (`src/worker`), Cloudflare
  Vite plugin, D1 + R2 bindings, Sign in with Freebuff (`@freebuff/auth`) with a
  loopback-only development identity.
- Admissions CRM: leads (create, edit, search, filter, paginate, notes, stage
  moves, assignment), eight-stage pipeline, follow-ups, counsellors, courses with
  lead linking, dashboard, analytics + CSV, knowledge-base assistant with local
  matching, WhatsApp templates/outbox (never sent), workspace onboarding,
  demo/clear/restore, JSON backup export.
- Schema creation/migration at runtime (`src/worker/db.ts`), tenant scoping by a
  single tenant column, same-origin checks on mutations, `private, no-store` API
  responses, duplicate lead detection, phone/email validation.

### Partially implemented

- **Multi-tenancy** was one workspace per user (`owner_sub = user.sub`). No
  shared workspace, membership, invitation or role model.
- **Authentication** is real via Freebuff, but there was no account suspension,
  no invitation flow and no platform administrator.
- **Onboarding** exists per owner workspace, but no platform-level approval.
- **WhatsApp**: webhook verification code and signature check exist; no Meta
  credentials, no sender, no delivery.

### Missing (before this milestone)

- `users`, `workspace_members`, `workspace_invites`, `audit_log`; roles and
  server-enforced permissions; platform admin API/dashboard; industry selection;
  FAQ import/approval UI; public FAQ page/chatbot; real WhatsApp/Instagram;
  payments/subscriptions; scheduled remote backups; tests covering roles and
  isolation.

### Security weaknesses found

1. Tenant key was also the user id, which made shared workspaces impossible.
2. Every authenticated user automatically owned a workspace and full data access;
   no roles, so any user could reset/export data.
3. No account or workspace suspension.
4. No audit trail for privileged actions.
5. No explicit platform administrator bootstrap.
6. Staff-level scoping ("only assigned leads") was not enforced.
7. Sessions are stateless JWTs from the auth SDK: the app can suspend a user
   (immediate 403 on the next request) but cannot revoke an issued token itself.

### Data migration risks

- Renaming the tenant column on every table is a schema change. It is done in
  place, idempotently (`PRAGMA table_info` first), keeps row data and indexes,
  and was tested against a copy of the existing local database (32 demo leads
  preserved) and against an empty database.
- A production D1 must be backed up (`wrangler d1 export`) before the first
  deploy of this version. No production database exists yet.

### Required infrastructure

- Cloudflare account + D1 (`DB`) + optional R2 (`FILES`) owned by the business
  owner; Freebuff Sites hosting; Freebuff auth client for the production origin.
- Nothing paid is needed for Milestone 1.

## 2. What this milestone implements

### Tenant model

- `workspaces.workspace_id` is the tenant key. Every workspace-owned table stores
  it in its (renamed) `workspace_id` column. The old `owner_sub` column is renamed
  in place on upgrade and every query now uses workspace ids.
- `users` — one row per signed-in Freebuff account (sub, name, email, verified,
  platform_role, status, last_seen).
- `workspace_members` — (workspace_id, user_sub, role, status). Several users can
  belong to one workspace; one user can belong to several workspaces.
- `workspace_invites` — an invitation by email and role. It becomes a membership
  only when that email signs in with a **verified** account; no account is looked
  up or merged by email.
- `audit_log` — privileged actions, actor, workspace, target, detail, time.
- `workspaces` also has `industry`, `status` (active/pending/suspended), `plan`,
  `created_by`, `updated_at`.

### Authorisation

The Worker resolves the tenant and role on every request (`src/worker/tenant.ts`):

1. Identify the user from the Freebuff session (or the loopback development user).
2. Upsert `users`, apply the explicit platform admin allow-list, refuse suspended
   accounts.
3. Convert pending invitations for a verified email into memberships.
4. Honour `x-workspace-id` only for a member of that workspace; a platform admin
   who is not a member gets **read-only** access to it, and that access is audited.
5. Refuse suspended workspaces (except the audited platform read).
6. Resolve a default workspace; provision one only for a user with no membership.

Roles: `business_admin`, `staff`, `viewer` (platform visitors). Capabilities are a
fixed list (`leads.write`, `settings.write`, `members.manage`, `data.export`,
`data.reset`, `platform.manage`, …). Route groups are guarded by method:
reads by any member, writes by `write`, deletes by `delete` where defined. The
platform API needs `platform.manage`, which only the bootstrap allow-list grants.

### Super Admin bootstrap

No user is promoted by being first. Set `PLATFORM_ADMIN_SUBS` (Freebuff user ids)
and/or `PLATFORM_ADMIN_EMAILS` (verified addresses, comma-separated). The role is
applied to matching users at sign-in. Removing an address does not demote an
existing admin; use the platform API. At least one platform admin always remains.

### Platform API (UI in Milestone 2)

`GET /api/platform/overview`, `GET/POST /api/platform/workspaces`,
`PATCH /api/platform/workspaces/:id`, `GET /api/platform/users`,
`PATCH /api/platform/users/:sub`, `GET /api/platform/audit`.
Business-admin team API: `GET /api/members`, `POST /api/members/invite`,
`PATCH/DELETE /api/members/:sub`, `DELETE /api/members/invites/:id`
(the last Business Admin cannot be demoted or removed).

## 3. Tests performed

- `npx tsc --noEmit` — exit 0.
- `bun test tests` — 7 passed (auth rules + permission matrix).
- `npm run build` — exit 0.
- Integration run against the local Worker (`bun run m1.test.ts`, 35 assertions):
  demo data survived the migration; two identities get separate workspaces;
  non-member workspace selection → 403; cross-workspace read → 404; invitation →
  staff membership on sign-in; staff can add leads but cannot delete, change
  settings, export backups, list members or create courses; last admin protected;
  mutation without `Origin` → 403; platform overview/create/suspend/reactivate;
  platform read of a foreign tenant allowed, write refused; suspended workspace
  and suspended user → 403; audit log written; backup export allowed for admin.
- Fresh-database run (`wrangler dev --persist-to` a new directory): schema
  created, no `owner_sub` columns remain, first request provisioned one workspace
  and one membership.

## 4. Known limitations

- Platform dashboard **UI**, business onboarding wizard, industry customisation and
  FAQ/chatbot/WhatsApp/payments are not built yet (Milestones 2–4).
- Invitation emails are not sent: the Business Admin must be told to sign in with
  the invited address. Email delivery needs an owner-approved provider.
- There is no email-based account recovery: identity is Freebuff's.
- Session revocation is suspension-based (next request refused); the SDK's issued
  token lasts until it expires.
- Staff permissions are workspace-wide; per-counsellor "only my assigned leads"
  scoping is not implemented.
- No workspace-level audit page yet (platform audit API only).
- Demo workspace has no course rows (historical state), so its leads show their
  legacy free-text course.

## 5. Owner actions

1. Nothing is required to keep developing locally.
2. Before production: create the Cloudflare account, D1 database and Freebuff auth
   client (see `DEPLOYMENT.md`), then authorize deployment. No paid service is
   needed for Milestones 1–2.
3. Decide the platform admin email(s) that should be bootstrapped in production.
