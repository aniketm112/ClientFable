# LeadPilot AI

An admissions CRM for Indian coaching institutes: every student enquiry, counsellor
follow-up and pipeline move in one workspace, with an assistant that answers only
from institute-approved information.

Built on Freebuff Sites with Sign in with Freebuff, D1 for data and R2 for files.
The codebase is a single multi-tenant SaaS: several businesses share one database,
every record is scoped to a `workspace_id`, and each request's workspace and role
are resolved and enforced on the server.

## What is inside

- **Dashboard** — total leads, new enquiries, conversions, pending and overdue
  follow-ups, conversion rate, an 8-week enquiry trend, pipeline funnel, source mix,
  counsellor leaderboard and a live follow-up queue.
- **Leads** — add, edit, search, filter by stage/source/counsellor, paginate, and open
  a drawer with contact details, stage moves, assignment, notes and follow-ups.
- **Pipeline** — drag-and-drop board across New, Contacted, Interested, Demo scheduled,
  Converted and Lost.
- **Follow-ups** — schedule calls, WhatsApp drafts, emails and campus visits; overdue
  items are grouped at the top and completing one updates the lead's next date.
- **Counsellors** — add and edit the team, see assigned leads, conversions, conversion
  rate, open/overdue follow-ups and progress against a monthly target.
- **FAQ manager** — approved answers with categories, keywords and languages; a
  review queue for imported answers; Excel (.xlsx/.xls) and CSV import with column
  mapping, duplicate detection and row-level errors. Imported answers stay pending
  until a Business Admin approves them.
- **AI assistant** — matches a question against the workspace's approved answers and
  cites the source. If nothing matches it says so and asks the counsellor to escalate.
  There is **no external AI provider and no API key**.
- **Public FAQ page** — opt-in shareable page (`/faq/<slug>`) with search, categories
  and a customer chatbot that answers only from approved FAQs, falling back to the
  business's contact details instead of guessing.
- **WhatsApp** — official Cloud API connection prepared: encrypted credential storage,
  templates, a student picker, human-approved drafts, a local outbox and webhook
  receipt handling. Sending is **disabled by default**; nothing is transmitted and no
  Meta charges are incurred until the owner enables it.
- **Analytics** — lead sources with conversion rates, monthly enquiry/conversion trend,
  pipeline distribution, team performance, demand by course/service/property and city
  mix, with CSV export. Labels and stages follow the workspace's industry.
- **Platform dashboard** — businesses, onboarding, suspension, users and audit for the
  platform administrator (not visible to business users).

A new workspace is seeded with fictional demo data: five counsellors, 32 enquiries,
follow-ups (including overdue ones), notes, four WhatsApp templates and 14 approved
answers. Settings can restore or clear it. The public FAQ page is off until an admin enables it.

## Run it

```sh
npm ci             # installs from package-lock.json (npm is the package manager)
npm run dev        # http://127.0.0.1:5173 with local D1 and R2 (Miniflare)
npm run build      # dist/client (assets) + dist/crm/index.js (Worker)
npm run typecheck
npm test           # bun test tests — Bun runs the tests only
```

On localhost without a `FREEBUFF_CLIENT_ID`, the app signs you in as a local
development user so everything works before auth is provisioned.

## Where things are

- `src/worker/` is the Hono API. `db.ts` owns the schema (created on first request),
  `seed.ts` the demo data, `auth.ts` the Freebuff integration and the loopback-only
  development user, `routes/*` the endpoints.
  - `leads.ts`, `counsellors.ts`, `followups.ts` — the admissions core.
  - `assistant.ts` — approved-answer matching and knowledge-base CRUD.
  - `whatsapp.ts` — templates and the local outbox.
  - `insights.ts` — dashboard and analytics aggregation.
- `src/app/` is the React app. `components/ui.tsx` holds the primitives (buttons,
  inputs, dialogs, drawer, menus, toasts); `components/leadpilot.tsx` the shared lead,
  counsellor, follow-up and knowledge-base forms plus the lead drawer;
  `pages/*` the screens; `lib/api.ts` the data hooks (TanStack Query).
- `src/shared/types.ts` is the contract between the two.
- `src/styles.css` holds the design tokens. Everything rounded is a squircle via
  `corner-shape`; true circles use the `round` class.

## Connect it to Freebuff

1. `sites_create`, then `sites_add_storage` for D1 named `DB` and R2 named `FILES`.
2. `sites_enable_auth` (pass `http://localhost:5173` as the local origin while
   developing). Copy the development variables into `.dev.vars` (see
   `.dev.vars.example`) to use real accounts locally.
3. `bun run build`, then `sites_deploy` with `deploy.json`. The deploy injects
   `FREEBUFF_CLIENT_ID`, `FREEBUFF_ISSUER` and `APP_ORIGIN`, and attaches the
   `DB` and `FILES` bindings.

If a binding is missing the app says so instead of failing: Settings shows what is
connected, and file uploads are hidden until R2 is attached.

## Honest integration status

- **AI assistant**: local keyword matching over the workspace's `kb_entries`. No model,
  no outbound request. Answers must be approved in Settings before they can be quoted.
- **WhatsApp**: no WhatsApp Business API client, token or phone number is configured.
  Queued messages stay in `wa_queue` and are labelled "not sent" everywhere.
- **Demo data**: every institute, student, counsellor and phone number is fictional.

## Industries

One CRM core serves every industry. `src/shared/industries.ts` defines eight profiles
(education, healthcare, real estate, salon & beauty, fitness, automobile, professional
services, other). A profile supplies vocabulary, which lead fields appear, enquiry
categories, source lists, FAQ categories and default pipeline stages. A workspace may
override its pipeline (name, add, remove stages and mark each open/won/lost); analytics
use the stage *kinds*, so conversion stays correct for any pipeline. Lead records store
`category` and validated `custom_fields` for the industry's extra fields.

A new industry is a new entry in that registry plus optional fields; no separate app.

## Workspaces, roles and platform admin

- `users` are Freebuff identities. `workspace_members` joins them to workspaces with
  a role: **Business Admin** (runs one workspace), **Staff** (day-to-day CRM, no
  settings, exports, resets or team management) and **Viewer** (read-only, used for
  audited platform visits to a tenant the admin does not belong to).
- `workspace_invites` holds email invitations. An invitation becomes a membership
  when that address signs in with a verified account.
- Platform Super Admin is granted only by `PLATFORM_ADMIN_SUBS` /
  `PLATFORM_ADMIN_EMAILS` (comma-separated). The first person to sign in is never
  promoted. Platform admins use `/api/platform/*`.
- The browser may send `x-workspace-id` to pick a workspace it belongs to; the
  Worker checks membership and otherwise falls back to the user's first active
  workspace. It never trusts a workspace or role from the client.
- `audit_log` records invitations, role changes, suspensions and privileged actions.
- Platform Super Admins use the separate `/platform` dashboard: businesses, create/
  suspend/reactivate, users, audit and health. Businesses are created by the platform
  admin; a signed-in account with no invitation sees "Access pending" and gets no
  workspace of its own in production.

See `MILESTONE-1.md` and `MILESTONE-2.md` for decisions, tests and known limitations.

## Security notes

Every `/api/*` route requires a signed-in user, then resolves the tenant and role.
All data queries scope by `workspace_id`; foreign records return 404 and foreign
workspace selection returns 403. Route groups enforce capabilities for writes,
deletes, settings, backups, resets, members and platform administration.
Mutations must be same-origin (`isSameOriginRequest`). Files are addressed by database
row, never by R2 key. Personalised responses are `Cache-Control: private, no-store`.
Suspending a user or workspace is enforced on the next request.
