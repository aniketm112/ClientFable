# Milestone 2 — platform dashboard, controlled onboarding and industry customisation

Status: implemented and tested locally. **Not deployed**, no production database touched,
no paid service activated.

## 1. Features completed

### Industry profiles (one CRM, many businesses)

`src/shared/industries.ts` is the industry registry. Eight profiles ship today:
Education, Healthcare, Real estate, Salon & beauty, Fitness, Automobile, Professional
services and Other. Adding a ninth industry is one entry there.

Each profile defines:

- **Terminology** — lead/enquiry/patient enquiry, staff/counsellor/receptionist,
  course/service/model/plan, pipeline title. Used by the sidebar, lead pages, forms,
  dashboard and analytics.
- **Lead fields** — which core fields are shown (parent/guardian, grade, exam, city)
  plus industry-specific fields with types (`text`, `number`, `date`, `select`) and
  select options. Examples: healthcare age / preferred time / referral; real estate
  budget / property type / bedrooms / locality; automobile variant / exchange.
- **Enquiry categories** — education "Demo class", healthcare "Appointment",
  real estate "Site visit", automobile "Test drive", etc.
- **Sources** — default enquiry source list per industry.
- **Pipeline stages** — key, label, short label and `kind` (`open` / `won` / `lost`).
  Won/lost semantics drive conversion, pipeline value, funnel and counsellor stats.
- **FAQ categories** — used by Milestone 3's FAQ management and page.

A workspace stores its `industry` and may override its `stages`. `src/worker/workspace-config.ts`
merges them and is the single source of truth for the API.

### Industry-aware CRM

- Lead records gained `category` and `custom_fields` (validated against the active
  profile; unknown keys are dropped, invalid values are refused).
- Lead create/edit accepts any key in the workspace's pipeline; an unknown stage
  falls back to the first stage instead of being silently stored.
- Existing leads keep stages that a later pipeline removes — editing other fields
  never rewrites history.
- Analytics and the dashboard compute won/lost/open from stage kinds, not from
  hard-coded education stage names. Counsellor conversion counts follow the same
  rule.
- CSV export uses the workspace's stage and field labels.

### Platform Super Admin dashboard (`/platform`)

A separate surface, not inside the business workspace shell:

- **Overview** — businesses, active, pending, suspended, users, records; billing is
  explicitly reported as not connected.
- **Businesses** — industry, status, mode (sample/uninitialized/live), users, records,
  pending invitations, created date. Actions: create, suspend, reactivate and
  "Open" (switches to an audited read-only view of that workspace).
- **Users** — searchable list with workspace count, platform role, status and
  suspend/reactivate; you cannot suspend yourself.
- **Audit & security** — invitations, role changes, suspensions, industry/pipeline
  changes and platform access.
- **Platform health** — database, file storage, authentication mode and billing
  status (no fake "healthy" claims).

### Controlled business onboarding

- Only a platform admin creates a business (`POST /api/platform/workspaces`), choosing
  its name, industry and the Business Admin email. The workspace starts empty and
  uninitialised; no sample data is ever created for it.
- The invitation is stored server-side and becomes a membership only when that
  exact address signs in with a **verified** Freebuff account. No account is looked
  up or merged by email.
- **Production gate:** a signed-in account with no membership and no invitation now
  gets `403 workspace_pending` and the "Access pending" screen. Self-service
  workspace creation exists only for the loopback development identity and platform
  admins (needed to run the app locally). This is the controlled-onboarding rule.
- The Business Admin lands on the setup checklist: business type, business details,
  contact/timings, courses/services & fees, team, approved answers; then "Finish
  setup".
- Business admins get a **Team access** panel in Settings: invite by email, assign
  Business Admin / Staff / Viewer, revoke invitations, remove members, with the
  last-admin guard enforced on the server.

### Pipeline and industry configuration UI

- Setup: Business type selector.
- Settings → Industry & pipeline: change industry (resets custom stages to that
  industry's default, audited) and edit the pipeline — rename stages, mark open/won/
  lost, add and remove stages (2–12, at least one won and one lost, unique keys).
- Sidebar, leads list/form/drawer, pipeline board, dashboard and analytics all read
  the active configuration.

## 2. Files changed

**New**
- `src/shared/industries.ts` — industry registry, stage helpers and pipeline validation.
- `src/worker/workspace-config.ts` — merged workspace configuration and stage queries.
- `src/app/pages/Platform.tsx` — platform dashboard.
- `tests/industries.test.ts` — profile and pipeline validation tests.
- `MILESTONE-2.md` — this report.

**Modified**
- `src/worker/db.ts` — `workspaces.stages`, `leads.category`, `leads.custom_fields`;
  custom-field parsing; counsellor conversion counts by stage kind.
- `src/worker/routes/workspace.ts` — `/me` returns config; `PATCH /workspace/industry`;
  `PATCH /workspace/stages`; audit entries.
- `src/worker/routes/leads.ts` — category/custom-field validation, stage validation
  against the workspace pipeline, won/lost conversion timestamps.
- `src/worker/routes/insights.ts` — stage-kind based dashboard and analytics.
- `src/worker/routes/counsellors.ts` — won-stage keys in counsellor statistics.
- `src/worker/tenant.ts` — production `workspace_pending` gate for accounts with no
  invitation.
- `src/app/App.tsx`, `src/app/pages/SignIn.tsx` — platform route and "Access pending".
- `src/app/components/Shell.tsx` — industry-aware navigation and Platform admin link.
- `src/app/components/leadpilot.tsx` — industry labels, fields, categories, pipeline
  badges/board, drawer.
- `src/app/pages/{Leads,Pipeline,Dashboard,Analytics,Setup,Settings}.tsx` — industry
  vocabulary and configuration UI; team access.
- `src/app/lib/api.ts` — workspace config hook, member list hook, workspace switching.
- `src/shared/types.ts` — `WorkspaceConfig`, `Lead.category`, `Lead.customFields`,
  `Me.config`, industry/role/member types.
- `README.md`, `DEPLOYMENT.md`.

## 3. Database migrations

Additive and idempotent (runtime schema, same mechanism as Milestone 1):

| Change | Notes |
| --- | --- |
| `workspaces.stages TEXT` | Null = industry default; JSON array when customised |
| `leads.category TEXT` | Enquiry category from the industry profile |
| `leads.custom_fields TEXT` | JSON object of industry field values |

No existing column was renamed or dropped in this milestone; all existing demo and
test data stayed readable (verified: 32 demo leads).

## 4. Tests performed and results

- `npx tsc --noEmit` — **exit 0**
- `bun test tests` — **11 passed, 0 failed** (permissions, auth rules, industry
  profiles, stage validation)
- `npm run build` — **exit 0**
- `bun run /tmp/leadpilot/m2.test.ts` — **22 passed, 0 failed**, covering:
  - new workspace starts on the education profile with 8 default stages;
  - switching to healthcare yields its terminology, fields, categories and stages;
  - lead accepts category + custom fields; unknown custom keys dropped;
  - invalid category, invalid field value and invalid pipeline refused (400);
  - unknown stage falls back to the first stage;
  - custom pipeline accepted; custom won stage counted by dashboard and analytics;
  - counsellor statistics work with a custom pipeline;
  - staff cannot change industry or pipeline, but can add a lead with the new category;
  - a non-member cannot select another workspace (403);
  - platform creates a business with industry + admin invite; it appears in the
    platform list with the pending invite;
  - the existing demo workspace still has 32 leads.
- Browser: `/platform` rendered with overview, business table (including newly created
  QA businesses) and no console errors; all four platform API calls returned 200.
  Settings shows the Industry & pipeline section with the active industry and stages.
- Not tested/limitation: real production sign-in (no credentials), invitation email
  delivery (no provider), visual review of every industry's layout.

## 5. Security checks

- Tenant and role resolution unchanged and still server-side; all new lead/config
  queries filter by `workspace_id` from `withTenant`.
- `PATCH /workspace/industry` and `/workspace/stages` require `settings.write`
  (Business Admin); verified staff receives 403.
- Platform APIs require the explicitly bootstrapped platform role; business admins
  receive 403.
- Platform access to a tenant it does not belong to is read-only and audited.
- Custom fields are allow-listed by key and type, with length caps; unknown keys
  are discarded rather than stored.
- Pipeline changes are validated server-side (unique keys, 2–12 stages, one won and
  one lost) and audited.
- Production onboarding gate prevents a new sign-in from acquiring a workspace.
- No secrets added; no new external calls.

## 6. Outstanding limitations

1. Invitation and notification emails are not sent — the admin must tell the invited
   person to sign in with that address.
2. Industry changes reset a custom pipeline (documented in the UI); existing records
   keep their stage keys, which may not be visible as columns until the stage is
   added back.
3. Staff permissions are workspace-wide; "only my assigned leads" scoping is still
   not implemented.
4. The platform dashboard has no billing, backup or support modules yet (Milestone 4
   for billing/backups; support is out of scope until requested).
5. No platform-level "pending approvals" queue yet: businesses are created active.
   The `pending` status exists and is shown/filterable, but no self-service request
   screen exists because registration is closed.
6. Demo workspace still has zero course rows (historical); its leads display their
   legacy free-text course.
7. Per-industry dashboard *metric selection* is terminology-driven; there are no
   industry-unique KPI formulas yet.
8. No production deployment or production migration has been performed.

## 7. Owner actions

1. None required to continue. No paid service, Cloudflare account or production
   database is needed for Milestone 3 development.
2. Before launch: decide the production platform admin email, then follow the
   bootstrap steps in `DEPLOYMENT.md` once you create the Cloudflare/D1 resources.
3. Optional business decision: initial plan names and limits (Starter/Growth) for
   Milestone 4; pricing is configurable and not hard-coded.
