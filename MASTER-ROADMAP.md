# LeadPilot — Master Milestone Tracker

Date: 2026-12-08
Product name: **LeadPilot** (temporary)
Owner: you. Implementer: Freebuff.
Scope of this document: inspection and planning only. No code, database, deployment, authentication,
secret, WhatsApp or paid service was changed to produce it.

## How to read the statuses

Only these six statuses are used, and they mean exactly this:

| Status | Meaning |
| --- | --- |
| **NOT STARTED** | No code, configuration or decision exists. |
| **IN PROGRESS** | Some work exists but the milestone is incomplete. |
| **IMPLEMENTED — NOT VERIFIED** | Code or configuration exists and may run, but has not been exercised against the stated acceptance criteria. |
| **VERIFIED LOCALLY** | Exercised successfully on a disposable local environment (tests, local Worker, local D1). **This is not production.** |
| **VERIFIED IN PRODUCTION** | Exercised successfully on the real Cloudflare/Freebuff production origin with real credentials. |
| **BLOCKED** | Cannot proceed without an external account, approval, credential or third-party decision. |

Rules applied throughout: code existing does **not** mean complete; local testing is never recorded as
production verification; WhatsApp, authentication, billing, backup automation and customer readiness
are **not** assumed complete anywhere in this document.

## What "verified locally" is based on (evidence, 2026-12-08)

| Evidence | Result |
| --- | --- |
| `npm ci` (npm, `package-lock.json`) | exit 0, 145 packages |
| `bun test tests` | **60 pass, 0 fail**, 323 assertions, 9 files |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0 |
| `bun scripts/verify-schema.ts` | `SCHEMA PREFLIGHT: 0 failure(s)` |
| Endpoint/security suite `scripts/references-e2e.ts` | **62 pass, 0 fail** against a disposable local Worker |
| Migration on fresh disposable D1 | 61 statements: 24 tables, 26 named indexes, 41 FKs (17 composite), 6 inline parent keys, 11 CHECK tables |
| Export → reorder → import drill | exit 0, restored counts match |
| `wrangler deploy --dry-run` | exit 0 (354.57 KiB / 81.71 KiB gzip) |

Not verified anywhere yet: any real production origin, real Freebuff sign-in, real Meta/WhatsApp
account, real payment provider, real customer data, real browser/UI behaviour, mobile devices.

## Milestone summary

| # | Milestone | Status | One-line truth |
| --- | --- | --- | --- |
| M1 | Multi-tenant foundation, auth architecture, permissions | **IN PROGRESS** | Tenant isolation and roles verified locally; production auth never registered or exercised |
| M2 | Business onboarding, workspace management, industry config | **VERIFIED LOCALLY** | Setup wizard, workspace settings and industry profiles work locally |
| M3 | CRM core (leads, contacts, companies, deals, tasks, activities, counsellors, courses, follow-ups) | **VERIFIED LOCALLY** | All surfaces implemented and exercised by local endpoint/unit tests |
| M4 | FAQ management, Excel/CSV imports, public FAQ page, chatbot | **IN PROGRESS** | FAQ lifecycle and public endpoint verified; import UI and public page not browser-tested; chatbot is deterministic matching, not an LLM |
| M5 | WhatsApp Business Cloud API | **BLOCKED** | Scaffolding only; sending hard-disabled, no Meta app, nothing ever sent |
| M6 | Production infrastructure (GitHub, Cloudflare, D1, auth, deploy, backups, recovery) | **IN PROGRESS** | Everything prepared and locally proven; nothing provisioned or deployed |
| M7 | Complete product testing (UI, mobile, security, isolation, workflows, industries) | **IN PROGRESS** | Server-side suites pass; UI, responsive and industry journeys untested |
| M8 | Commercial readiness (plans, payments, billing, legal, support, onboarding) | **NOT STARTED** | Plan catalogue and read-only billing view exist; no payments, invoices, legal pages or support |
| M9 | First-customer pilot | **NOT STARTED** | No real business, no production data, no pilot agreement |
| M10 | Launch readiness and scaling | **NOT STARTED** | No launch, no monitoring, no scale testing |

---

## M1 — Multi-tenant foundation, authentication architecture and permissions

**Status: IN PROGRESS** (tenant model and roles verified locally; real auth unverified)

### 1. Features required
- User identity from a real provider, with a stable `sub`, verified email and display name.
- Workspace (tenant) model: memberships, roles, invitations, suspension.
- Server-side tenant resolution; no client-supplied tenant trust.
- Role capability matrix (Business Admin / Staff / Viewer) enforced on every route.
- Platform (super admin) layer with explicit bootstrap and audit.
- Session handling: sign-in, refresh, sign-out, no tokens in browser storage.
- Protection against cross-origin mutation and cache leakage.

### 2. Features actually implemented
- `@freebuff/auth` SDK wrapped once per isolate (`src/worker/auth.ts`); `/auth/freebuff/*` handled before SPA fallback.
- Loopback-only development identity, selected with `x-dev-user`, impossible on a deployed origin.
- `withTenant` resolves workspace from membership rows; `x-workspace-id` only selects among memberships; non-members get 403; platform admins downgraded to read-only `viewer` and audited.
- Fixed `ROLE_PERMISSIONS` matrix; `guard()` and `requirePermission()` per route group.
- Invitations by verified email (`acceptInvites`), last-admin protections, suspension handling.
- Allow-list platform admin bootstrap (`PLATFORM_ADMIN_SUBS` / `PLATFORM_ADMIN_EMAILS`) that now **revokes** on removal (R-5 fix) with an audit entry, while an empty allow-list keeps existing admins.
- `Cache-Control: private, no-store`, same-origin enforcement on mutations, security headers.

### 3. Features tested successfully (locally)
- 62-check endpoint suite: two disposable identities, separate workspaces, foreign-reference rejection on every affected endpoint, cross-tenant restore refusal.
- Unit suites: auth mode/loopback rules, role matrix, platform-role resolution (grant/revoke/no-lockout).
- Schema probes: cross-tenant reference rejected at the database layer.

### 4. Features not implemented
- Real provider registration for the production origin (no client ID, no callback).
- Any second identity provider, password login, MFA, session listing/revocation UI, account recovery.
- Invitation **email delivery** (invites are created in-app; nothing is emailed).
- Tenant deletion/transfer, per-workspace SSO.

### 5. Outstanding bugs and risks
- **R-5 residual**: if *both* admin allow-list variables are cleared, existing super admins stay. Deliberate (lockout protection), but it means revocation requires a configured list.
- **R-6 (accepted)**: a super admin with no membership self-provisions a personal workspace.
- **R-8**: rate limiting is per-isolate memory; no WAF on `workers.dev`.
- Real cookie/session behaviour is completely unverified until M6.
- Admin lockout risk if `PLATFORM_ADMIN_SUBS`/`EMAILS` are misconfigured in production.

### 6. Dependencies
M6 (production origin + auth registration) before any production verification. Nothing in M1 blocks local work.

### 7. What you must personally do
- Confirm the production origin (workers.dev subdomain or custom domain).
- Register the production auth client for that exact origin and callback (separate approval).
- Bootstrap the Super Admin with your verified email.
- Decide who else becomes a platform admin, and keep the allow-list configured.

### 8. What Freebuff can do
- Verify the integration code against the registered client (local/staging), add tests for cookie/session behaviour where possible, maintain the role matrix, and run isolation suites on demand.
- Prepare the exact registration and bootstrap steps (`PRODUCTION-AUTH-SETUP.md`, `SUPER-ADMIN-BOOTSTRAP.md`).

### 9. Acceptance criteria for completion
- Production sign-in → callback → session → sign-out works on the real origin; signed-out private calls return 401.
- Two real accounts in two workspaces: A cannot read or write B's rows through any endpoint, header or id (documented evidence).
- A removed allow-list entry loses `/platform` on the next request; audit row exists.
- Staff cannot delete leads/settings/members/export; Viewer is read-only (evidence on the real origin).
- No token is present in `localStorage`/`sessionStorage`.

### 10. Effort and cost
- Remaining local work: ~0.5 day (tests around session/cookie behaviour).
- Production verification: ~1–2 hours of your time; Freebuff ~0.5 day of guidance.
- Cost: **₹0** (Freebuff auth; Free Workers plan).

---

## M2 — Business onboarding, workspace management and industry configuration

**Status: VERIFIED LOCALLY** (no production workspace has been created)

### 1. Features required
- Controlled onboarding: no public self-signup; a platform admin invites a business.
- First-run wizard: business profile, industry, pipeline, courses/team, FAQ, public link.
- Workspace settings: name, contact details, address, timings, pipeline stages, plan, mode.
- Industry profiles that rename terminology and set default stages (education, real estate,
  healthcare, services, retail, etc.).
- Demo data seed and a safe "clear data" path.

### 2. Features actually implemented
- `POST /api/setup/complete`, setup state endpoint, and a `Setup` page with checklist.
- Workspace profile settings page; contact/address/timings fields; pipeline editor with validation.
- `src/shared/industries.ts` profiles: labels, terminology, default stages, seeded demo content;
  changing industry optionally resets the pipeline with an audit entry.
- Demo seeding (`/workspace/demo`) and destructive reset/clear behind `data.reset`.
- Platform onboarding surface (`Platform.tsx`) for businesses, plans, suspension, users, audit.

### 3. Features tested successfully (locally)
- Endpoint suite: setup completion, demo seed, workspace clear, restore, pipeline and settings writes.
- Unit tests: industry profile mapping and stage definitions.
- Schema: `workspaces` constraints, plan/mode/status CHECKs, cascade deletion of a workspace.

### 4. Features not implemented
- Branding (logo upload depends on R2), custom email sender, subdomain per workspace.
- Bulk team import, multiple pipelines per workspace, workspace cloning between businesses.
- Guided data migration from another CRM (CSV lead import is **not** implemented).

### 5. Outstanding bugs and risks
- Pipeline stage keys are free-form; leads can keep stages that no longer exist (intended history
  behaviour, but the UI must tolerate unknown keys — only partially exercised in a browser).
- "Clear data" is irreversible except via backup/Time Travel; the confirmation flow needs a real
  UI test.
- Onboarding is unverified with a real Business Admin account.

### 6. Dependencies
M1 (identity/roles) for the admin path; M6 for production onboarding; M8 for plan selection to mean
something commercially.

### 7. What you must personally do
- Decide the plan for the first real business and whether to invite them from `/platform`.
- Approve the industry list and default stages for your first customer segment.

### 8. What Freebuff can do
- Adjust industry profiles/defaults, add the missing lead-import flow, write setup regression tests,
  and rehearse the wizard against a disposable local Worker.

### 9. Acceptance criteria for completion
- A brand-new business can be onboarded end to end on the **production** origin: invite → sign-in →
  setup wizard → profile saved → demo data seeded or cleared → pipeline visible.
- Industry change renames terminology and stages without breaking existing leads.
- No public self-signup path exists (verified by attempted access).
- Reset/clear is protected by role + confirmation and is audited.

### 10. Effort and cost
- Remaining: ~0.5–1 day local polish/tests + ~1 hour production rehearsal.
- Cost: **₹0**.

---

## M3 — CRM functionality

**Status: VERIFIED LOCALLY** (server-side verified; UI not browser-tested)

Scope: leads, contacts, companies, deals, tasks, activities, counsellors, courses, follow-ups.

### 1. Features required
- Leads: lifecycle stages, ownership, source, priority, fee, consent, custom fields, notes, search,
  filters, CSV export, reassignment, conversion to a customer.
- Companies, contacts, deals with pipeline stages and values; tasks; activities timeline.
- Counsellors and courses with safe deletion that preserves history snapshots.
- Follow-ups with due dates, overdue views, per-counsellor assignment.
- Per-workspace plan limits on leads and seats.

### 2. Features actually implemented
- Routes for all nine entities with role guards, pagination/search where relevant, audit entries.
- `deals` (pipeline + kanban page), `tasks`, `activities` (company derived from contact),
  `contacts` + `companies` with detail pages, `counsellors`, `courses`, `followups`, `leads`.
- Lead → customer conversion, fee tracking, consent flag, custom fields, CSV export, demo seed
  (5 counsellors, 32 enquiries, notes, follow-ups).
- Plan limits enforced server-side (`usage.ts`); upgrade message is generic, no billing leak.
- Workspace-scoped reference validation on create and update (R-3) and safe delete paths that keep
  course-name/counsellor-name snapshots.

### 3. Features tested successfully (locally)
- Endpoint suite: create/patch/delete for contacts, deals, tasks, activities, files, follow-ups;
  foreign-workspace and nonexistent references rejected; valid references accepted; multi-id checks;
  course deletion keeps the snapshot; counsellor deletion blocked while leads are assigned (409).
- Unit tests: role matrix, faq matching, backup/restore round trips, dump ordering.
- Schema probes: RESTRICT/CASCADE behaviour, CHECK constraints on money/hue/enums, workspace cascade.

### 4. Features not implemented
- Lead CSV/Excel **import** (only export) and bulk edit.
- Global search across entities, saved views, mentions, @-notifications, email/SMS reminders.
- Attachments (upload returns `503 storage_missing` — no R2 bucket in production).
- Calendar sync, duplicate detection/merge, lead scoring, custom pipeline per deal type.
- Mobile-specific layouts for these screens (unverified).

### 5. Outstanding bugs and risks
- UI behaviour (forms, validation copy, empty states, keyboard use) is **not** browser-tested.
- Concurrent edits use last-write-wins (no optimistic locking).
- Large workspaces: list queries are paginated, but no load/perf test exists.
- Deleting a company/contact with linked records is blocked or unlinks by design; the UI copy for
  these refusals has not been seen by a human.

### 6. Dependencies
M1 (roles, tenant) and the schema (M6 for production). Independent of M4/M5.

### 7. What you must personally do
- Walk through one realistic admissions day in a browser as Business Admin and as Staff, and record
  any friction (this is the fastest source of UI bugs).

### 8. What Freebuff can do
- Fix UI/routing issues found, add lead import, add optimistic-lock or conflict messaging, write
  regression tests for anything repaired.

### 9. Acceptance criteria for completion
- On the production origin, a Business Admin and a Staff user complete: create lead → assign
  counsellor/course → add note → follow-up → move stage → convert; a company/deal/task/activity flow;
  export CSV.
- Deleting a course/counsellor preserves history and never blocks a legitimate delete.
- Plan limits stop the 301st lead with a clear, non-billing error.
- No cross-tenant record is reachable via id, header or reference (production evidence).

### 10. Effort and cost
- Remaining verification: ~1–2 days of browser walkthroughs + fixes.
- Lead import (optional): ~1 day. Cost: **₹0**.

---

## M4 — FAQ management, Excel/CSV imports, public FAQ page and chatbot

**Status: IN PROGRESS**

### 1. Features required
- FAQ entries with category, question, answer, keywords, language, status (pending/approved/archived).
- Approval workflow: imported answers never auto-publish; Business Admin approves.
- Bulk import from Excel/CSV with validation, limits and a per-row report.
- Public FAQ page at an unguessable, explicitly enabled slug; approved entries only.
- Public chatbot that answers from approved entries and never invents business facts.
- Abuse protection: per-slug rate limit, monthly question quota, no plan leakage.

### 2. Features actually implemented
- FAQ manager page + API: create/edit/approve/archive/reopen/delete, categories, language, keywords.
- Bulk import endpoint `/assistant/kb/import`: the browser parses the spreadsheet (SheetJS `xlsx`),
  the server validates rows, enforces the FAQ plan limit, stores everything as **pending**, and writes
  an import report (`faq_imports`, `faq.imported` audit).
- Public endpoints `GET /api/public/faq/:slug` and `POST /api/public/faq/:slug/ask`; slug must match
  `^[a-z0-9][a-z0-9-]{2,79}$`, workspace must be enabled and not suspended, only approved entries.
- Public page (`PublicFaq.tsx`) with categories/search and a question box.
- Deterministic matcher (`faq-match.ts`): keyword/token scoring, returns `matched`, answer, related
  entries and a "not answered yet, contact the business" guidance when nothing matches.
- **This is not an LLM/AI model.** There is no OpenAI/paid API call anywhere; cost is ₹0 and answers
  are reproducible. Calling it "AI chatbot" is marketing language for a keyword matcher.
- Strict request validation on the ask endpoint (400/413/415, 8 KB cap, non-object bodies), `no-store`
  on answers, per-slug 20/min limit, monthly public question counter.

### 3. Features tested successfully (locally)
- Endpoint suite: enabling the public page, malformed/empty/oversized/wrong-content-type/missing-
  question bodies, valid question, no-store header, unknown slug 404, rate limit → 429.
- Unit tests: FAQ matching, industries, plan limits.
- Restore: `kb_entries` round-trip (unknown status → pending), FAQ limits.

### 4. Features not implemented
- Import **UI verification with a real spreadsheet** (no browser test yet; the parser is client-side).
- Import for leads/contacts (only FAQ import exists).
- Generative AI answers, multi-turn conversation, language auto-detection, answer analytics.
- Scheduled re-approval, FAQ version history, bulk approve UI beyond a single action.
- Public page SEO/social metadata, custom theming, embeddable widget.

### 5. Outstanding bugs and risks
- The import path is the least-tested feature in the product: a real `.xlsx`/`.csv` with messy headers,
  duplicate questions and 101 rows has never been exercised end to end.
- Matcher quality on real questions is unmeasured (no precision data, no customer questions yet).
- Slug is unguessable but not secret; content is public by design once enabled.
- Keyword matcher can return a plausible but wrong answer if keywords are sloppy — mitigated by
  approval-only serving, not by model guardrails.

### 6. Dependencies
M1 (roles), M3 (FAQ quota), M6 (production). M5 is independent.

### 7. What you must personally do
- Test one real spreadsheet export from your own FAQ data (or a mock) through the import UI.
- Decide the public page policy: on by default for pilots, or opt-in per business.
- Approve the wording of the "not answered" guidance (it is customer-facing).

### 8. What Freebuff can do
- Write import fixture tests (valid, duplicate, over-limit, malformed), harden the client parser,
  improve matcher precision and add matched/unmatched analytics for the owner.

### 9. Acceptance criteria for completion
- A real Excel **and** a real CSV import of ≥50 rows each produce the expected pending entries plus a
  report; over-limit rows are refused with a clear message; nothing is auto-approved.
- The public page and chatbot work in a browser on the production origin for an enabled slug, and are
  404 for a disabled or unknown slug.
- Rate limit and monthly quota both observed working (429 / generic 503).
- Every published answer originates from an approved entry (spot-check 10).

### 10. Effort and cost
- Import verification + fixes: ~1–1.5 days. Matcher tuning: ~1 day. Public page browser test: 0.5 day.
- Cost: **₹0** (no AI API). A future real LLM would introduce per-request cost and needs your approval.

---

## M5 — WhatsApp Business Cloud API

**Status: BLOCKED** (external account and credentials required; sending is hard-disabled)

### 1. Features required
- Meta business verification, WhatsApp Business Account, phone number, permanent token.
- Template creation and approval by Meta.
- Consent capture per lead, opt-out handling, message log and status webhooks.
- Outbound send path (queue → Cloud API), retries, failure surfacing.
- Inbound message storage and handoff to a human.

### 2. Features actually implemented
- Schema: `whatsapp_accounts` (token stored encrypted at rest with `WHATSAPP_TOKEN_KEY`),
  `wa_templates`, `wa_queue`, `wa_inbox` with a unique dedupe index.
- Sending gate: `WHATSAPP_SEND_ENABLED` must be exactly `'true'` **and** credentials must exist
  **and** the lead must have consent **and** an approved draft; otherwise `sending_disabled`/refusal,
  with an explicit "nothing was transmitted and no Meta charges were incurred" message.
- Webhook verification (`hub.challenge` + verify token) and `X-Hub-Signature-256` HMAC verification in
  constant time; receipts acknowledged, unknown numbers ignored, duplicates deduped.
- Templates + outbox UI (`WhatsApp.tsx`); consent flag on leads; audit entries.
- The webhook answers 503 until `WHATSAPP_VERIFY_TOKEN` / `WHATSAPP_APP_SECRET` exist.

### 3. Features tested successfully (locally)
- Unit/e2e: send refusal path (disabled), webhook unconfigured 503, signature rejection logic.
- No real Meta payload has ever been received; no message has ever been sent.

### 4. Features not implemented
- Meta app, business verification, phone number, template approval, permanent token — none exist.
- Real send call to `graph.facebook.com`, retry/backoff, delivery status UI, opt-out keywords,
  media messages, conversation pricing controls, per-message cost reporting.

### 5. Outstanding bugs and risks
- **Completely unverified against Meta.** The webhook contract, signature header and payload shape are
  implemented from documentation, not from a live call.
- Token encryption key lifecycle: rotating `WHATSAPP_TOKEN_KEY` makes stored tokens unreadable.
- Meta charges per conversation and has its own policy review; enabling anything could incur cost and
  obligations. Not to be switched on without your explicit, cost-aware approval.
- Template rejection by Meta would break the intended UX; no fallback copy exists.

### 6. Dependencies
M1/M2 (accounts), M6 (public HTTPS origin for the webhook), external Meta approval. Independent of
M4/M8 otherwise.

### 7. What you must personally do
- Decide whether WhatsApp is sold as a feature at all. If yes: create the Meta app, complete business
  verification, obtain the phone number and permanent token, submit templates, and accept Meta's
  pricing and policy terms.
- Never paste the token or app secret into chat.

### 8. What Freebuff can do
- Complete the send path, retries and status handling behind the existing gate; build webhook fixture
  tests from Meta's documented payloads; add cost/consent guardrails. Cannot create the Meta account.

### 9. Acceptance criteria for completion
- A message is sent to one test number through the Cloud API and a delivery status returns; the log
  shows it; the gate can be turned off and blocks sending immediately.
- An authentic inbound webhook is stored once (dedupe proven), a forged signature is rejected, and an
  unknown number is ignored.
- Consent and opt-out are honoured; no message is sent without both.
- Meta charges for the test are understood and accepted by you.

### 10. Effort and cost
- Engineering: ~2–4 days once credentials exist.
- External: Meta verification (days to weeks of your time) and **per-conversation charges** that vary
  by country/category. Cost is **not** ₹0 and needs your approval before enabling. Keep it off for the
  ₹0 launch.

---

## M6 — Production infrastructure: GitHub, Cloudflare, D1, auth, deployment, backups, recovery

**Status: IN PROGRESS** (everything prepared and locally proven; nothing provisioned or deployed)

### 1. Features required
- Private GitHub repository, branch protection optional, Actions enabled.
- Cloudflare account, production Worker, production D1, no R2 needed yet.
- Reviewed one-shot migration applied to the production D1; schema locked (`SCHEMA_AUTO_MIGRATE=false`).
- Production auth registration and Super Admin bootstrap.
- Deployment of the Worker + assets to a stable origin.
- Nightly encrypted backup workflow, retention, restore drill; Time Travel as the live net.
- Runbooks for rollback and recovery; no secrets in the repo.

### 2. Features actually implemented
- `wrangler.prod.jsonc` (DB binding, `ENVIRONMENT=production`, `SCHEMA_AUTO_MIGRATE=false`,
  `run_worker_first`, SPA assets), `wrangler.staging.jsonc`, `wrangler.e2e.jsonc`.
- Final migration `migrations/0001-initial-schema.sql`: **61 statements, 24 tables, 26 named indexes,
  41 FKs (17 composite), 6 inline parent keys, 11 CHECK tables**; one-shot; no destructive SQL.
- Backup workflow hardened and YAML-validated: `npm ci`, age recipient check, ≥24 table gate,
  reorder-before-encrypt, checksum verification, fail-if-plaintext, 90-day artifacts, `contents: read`.
- `scripts/reorder-dump.ts` makes exports replayable; restore drill succeeded locally.
- Docs: `PRODUCTION-MIGRATION-CHECKLIST.md`, `PRODUCTION-AUTH-SETUP.md`, `SUPER-ADMIN-BOOTSTRAP.md`,
  `BACKUP-AND-RESTORE.md`, `RECOVERY-RUNBOOK.md`, `DEPLOYMENT.md`, `SECURITY.md`, `GITHUB-SETUP.md`.
- `.gitignore` covers `node_modules`, `dist`, `.wrangler`, `.env*`, `.dev.vars*`; no secrets in the tree.

### 3. Features tested successfully (locally)
- Fresh disposable D1 migration, index/FK/CHECK counts, cross-tenant rejection, cascade/restrict
  behaviour, one-shot re-apply failure.
- Export → reorder → import into a second empty D1 with matching counts.
- `wrangler deploy --dry-run` exit 0; production config parses and binds the right database name.

### 4. Features not implemented
- **No GitHub repository exists and nothing is pushed.**
- **No production deployment has happened.** The Worker has never run on Cloudflare.
- **Production D1 has not been migrated** (state deliberately unqueried).
- **Production auth is not registered; no Super Admin exists.**
- **The backup workflow has never run**; no artifact, no age key, no drill with a real key.
- No monitoring/alerting (BACKUP-ALERTING.md is a plan), no WAF, no custom domain, no R2.
- No secret rotation procedure executed; no incident log.

### 5. Outstanding bugs and risks
- The age encrypt/decrypt round trip is unproven (no age CLI/key locally); the workflow installs age and
  fails closed, but only your drill proves recovery.
- The workflow YAML was machine-validated with `js-yaml`, but GitHub-specific semantics (expressions,
  retention ceilings) are only proven by the first real run.
- `bun.lock` was removed; CI installs with `npm ci`, but Bun is still required to run the reorder script
  in CI (script is Bun-executed TypeScript).
- Migration ordering vs Worker deploy is safe either way, but applying twice fails at `approved_at`.
- No rollback rehearsal: Time Travel restore has never been executed, even locally against a copy.

### 6. Dependencies
M1 (auth registration) and owner approvals gate the production half. M5 webhooks need the public origin.
M8 does not depend on it, but real payments would.

### 7. What you must personally do
- Create the private repo, push, add `CLOUDFLARE_API_TOKEN` (D1:Edit), `CLOUDFLARE_ACCOUNT_ID`,
  `AGE_RECIPIENT`; generate and store the age private key offline.
- Approve and run the migration; deploy the Worker; register production auth; bootstrap Super Admin.
- Run one backup workflow, download an artifact, decrypt it and restore it into a disposable D1.
- Record the Time Travel bookmark before the migration.

### 8. What Freebuff can do
- Guide each command, verify outputs (counts, health JSON, headers), prepare the exact SQL queries,
  diagnose failures, and write/repair runbooks. Cannot create accounts, hold your key, or apply
  production changes without your approval.

### 9. Acceptance criteria for completion
- Push exists in a **private** repo with no secrets; Actions enabled.
- Production migration applied: 24 tables, 26 named indexes, 58 FK key-columns, 11 CHECK tables;
  `/api/health` returns `schema:"ready"`, `migrations:"locked"`.
- Worker deployed; the SPA loads; security headers present; HSTS/CSP active in production.
- Production sign-in works for you; a second test account cannot see your workspace.
- Backup workflow green, artifact decrypts with your key, restore into a disposable D1 matches counts;
  Time Travel bookmark recorded.
- A written rollback has been rehearsed at least once on a copy.

### 10. Effort and cost
- Your time: ~2–4 hours across the steps; Freebuff: ~1 day of guided execution and fixes.
- Cost: **₹0** on Workers Free / D1 Free / GitHub Free (2,000 private-repo Actions minutes/month;
  the backup job is minutes). Optional later: custom domain (~₹800–1,200/year) and Workers Paid ($5/mo)
  if limits are reached — **not needed for launch, requires your approval**.

---

## M7 — Complete product testing

**Status: IN PROGRESS** (server-side suites pass; browser + axe audit complete and the six High findings fixed and verified locally — 82 pass / 2 fail / 3 blocked (87 checks), 2 Medium/Low issues and 1 transient control-name issue remain, real auth untested)

> Evidence: `M7-BROWSER-ACCESSIBILITY-AUDIT.md` (8 Dec 2026 audit; §12 remediation, 9 Dec 2026), `audit/audit-data.json`, `audit/screenshots/`.

### 1. Features required
- Automated unit + endpoint suites for every domain (present).
- Browser/UI end-to-end journeys on desktop and mobile widths.
- Security testing: tenant isolation, role bypass attempts, injection, malformed input, headers/CSRF.
- Industry-specific flows for each supported vertical (labels, stages, seed content).
- Accessibility (keyboard, contrast, focus), performance sanity, and cross-browser checks.
- A written acceptance plan with sign-off (`ACCEPTANCE-TEST-PLAN.md` exists).

### 2. Features actually implemented
- 60 unit tests across 9 files; 62-check endpoint/security suite; schema verifier with behavioural probes;
  12 body-validation tests; 6 dump-ordering tests; backup/restore tests.
- `ACCEPTANCE-TEST-PLAN.md` (11 sections incl. isolation, roles, limits, backup, recovery, abuse),
  `FIRST-CUSTOMER-CHECKLIST.md`, `SECURITY.md`, `CODE-REVIEW.md` (R-1…R-11 tracked).
- Security headers, CSP/HSTS in production mode, same-origin mutation guard, rate limits.

### 3. Features tested successfully (locally)
- Cross-tenant reference matrix, role matrix, plan limits, malformed input, rate limiting, seed/clear/
  restore, migration and schema integrity, backup replay.
- Browser (Chromium, local dev): setup/sample seed, dashboard, full lead lifecycle incl. reload persistence,
  search/empty state/pagination/delete confirm, pipeline pointer drag, follow-ups, counsellor creation,
  FAQ create/approve, CSV + XLSX import (duplicates and invalid rows), assistant match/escalation, public
  FAQ search/accordion/chatbot/404/network-failure, Settings + invitation + type-to-confirm guard, Staff
  API denials and UI restrictions, Platform create/suspend/reactivate + viewer read-only, 390 px layouts.
- axe (17 views after remediation): colour contrast and select names now **0 violations**; one transient
  unnamed loading button remains (Medium).
- Remediation verified locally: CRM routes + company creation/detail, pipeline Enter/Arrow-key moves with
  focus restore and live announcement, FAQ/import dialogs (role, focus trap, Escape, restore), 7 filter
  select labels, field-level lead errors (`aria-invalid`, `aria-describedby`, `role=alert`).
- Suites after remediation: `bun test tests` 60/60, `tsc --noEmit` 0, `npm run build` 0, browser suite
  82 pass / 2 fail / 3 blocked.

### 4. Features not implemented
- Browser automation covers the core journeys only; no real-auth, production-origin, cross-browser
  (Firefox/WebKit), screen-reader, performance/load or offline test yet.
- No test for attachments (needs R2), WhatsApp payloads, payments, industry switching, or an authorised
  backup/restore through the UI.
- Deals board, tasks and contact records are reachable but were only smoke-tested (empty states); their full
  create/edit/delete flows are not yet covered by an automated journey.
- No industry-by-industry walkthrough beyond unit-level profile mapping.
- No regression run on the production origin.

### 5. Outstanding bugs and risks
- ~~**High:** six findings~~ — **fixed and verified locally on 9 Dec 2026** (CRM routes, pipeline keyboard,
  FAQ dialog semantics, contrast tokens, filter select labels, field-level form errors). See audit §12.
- **Medium:** Staff sees data/backup/clear controls although the API returns 403; Staff "Plan & usage" is a
  blank page (403 with no explanation); toasts have no live region; loading buttons lose their accessible name.
- **Low:** Platform dashboard has no `<main>`; dialog description not wired via `aria-describedby`.
- Real sign-in, session expiry, sign-out and cross-account isolation remain unverified (no auth configured).
- Rate limiter is per-isolate; a test cannot prove distributed behaviour.
- No observability means production failures would be discovered by customers.

### 6. Dependencies
Production-origin testing (M6) for the "real" half; UI test automation can start immediately against
`npm run dev` and needs no approval or spend.

### 7. What you must personally do
- Walk the acceptance plan on desktop and phone, as both roles, in at least two industries.
- Decide whether a paid browser-testing service is wanted (not required: Playwright is free).

### 8. What Freebuff can do
- Build Playwright journeys (free, local), fix every defect they reveal, add axe accessibility checks
  (free), run Lighthouse locally, write industry-specific fixtures, and extend the endpoint suite.

### 9. Acceptance criteria for completion
- Every section of `ACCEPTANCE-TEST-PLAN.md` has a recorded pass with evidence (screenshot or log).
- Automated browser journeys exist for: sign-in, onboarding, lead lifecycle, company/deal/task,
  follow-up, FAQ import+approval+public ask, settings, members, restore, clear.
- No horizontal scroll or unreachable control at 375 px width on the core screens.
- Zero critical/high findings in a final security pass; every R-item either fixed or explicitly accepted.
- ~~Zero High accessibility/browser findings~~ — met locally on 9 Dec 2026; re-run `audit/run-audit.mjs` to
  confirm no regression before release.
- Production-origin smoke suite passes and is recorded.

### 10. Effort and cost
- Browser suite + fixes: ~3–5 days. Accessibility pass: ~0.5 day. Production smoke: ~0.5 day.
- Cost: **₹0** (Playwright, axe, Lighthouse are free).

---

## M8 — Commercial readiness

**Status: NOT STARTED** (plan catalogue and a read-only billing view exist; no commerce at all)

### 1. Features required
- Subscription plans with real entitlements (present as a catalogue).
- Payment collection: provider account, checkout, webhooks, invoices, GST details, refunds, dunning.
- Billing UI that reflects real state (active/past due/cancelled).
- Privacy policy, terms of service, refund policy, data-processing statement, cookie notice.
- Support channel (email/help centre/SLA) and customer onboarding materials.
- Price list, discount policy and pilot agreement.

### 2. Features actually implemented
- `src/shared/plans.ts`: Starter ₹0 (300 leads / 3 seats / 100 FAQ / 300 public questions),
  Growth ₹1,999, Scale ₹4,999 — **list prices for display only; nothing is charged**.
- Server-enforced limits and usage counters (`billing_events`, `usage_counters`, `plan_status` in the
  schema; `/api/billing` returns entitlements + "Billing is not connected").
- `Billing.tsx` and `Platform.tsx` show "Payments not connected" honestly.

### 3. Features tested successfully (locally)
- Plan limits enforced (lead/FAQ/public-question quotas) in unit and endpoint tests.
- Billing endpoint returns the expected read-only shape; no payment path exists to test.

### 4. Features not implemented
- **No payment provider** (no Stripe/Razorpay account, no checkout, no webhook, no invoice).
- **No legal pages** (privacy, terms, refund, DPA), no cookie banner, no data-deletion request flow.
- **No support channel** (no email, no help centre, no contact page), no SLA.
- No GST/tax handling, no receipts, no dunning, no trial logic, no coupons.
- No customer-facing onboarding guide or contract template.

### 5. Outstanding bugs and risks
- Charging money without terms/privacy/refund policy is a legal and trust risk in India (DPDP Act),
  and payment providers require those pages for onboarding.
- Plan changes are manual by a platform admin; no audit trail of a *paid* change exists because no
  payment exists.
- Prices were chosen as placeholders; they are not validated against your market.

### 6. Dependencies
M6 (working production site) before any provider review; M7 for confidence; M9 depends on M8 being at
least minimally complete (terms + payment or a zero-price pilot agreement).

### 7. What you must personally do
- Approve real pricing and the free-pilot policy.
- Create the payment-provider account in your name, accept its KYC/terms, and provide API keys via a
  secret store (never chat). Decide the payout bank account and GST details.
- Have the privacy/terms drafts reviewed (a lawyer or a paid template) before charging anyone.
- Choose the support channel and response promise.

### 8. What Freebuff can do
- Draft privacy/terms/refund/DPA text tailored to the data the app actually stores (for your review, not
  legal advice), build the checkout + webhook integration once a provider and keys exist, add invoice
  and past-due states, and add a help/contact page. Cannot create the provider account or sign a policy.

### 9. Acceptance criteria for completion
- One real payment succeeds end to end (checkout → webhook → plan active → invoice visible), and a
  failed payment moves the workspace to past-due without data loss.
- Privacy, terms and refund pages are published and linked from the app and the public FAQ page.
- A support address is monitored and documented; a customer can request data export/deletion.
- Prices, taxes and what happens at limits are documented for customers.

### 10. Effort and cost
- Engineering (legal pages, support, billing states): ~2–3 days.
- Payments integration: ~2–4 days once keys exist.
- Cost: payment providers charge a percentage per transaction (commonly ~2% + fixed fee; exact rates
  must be checked with the provider and **approved by you**). Legal review may cost money — a free
  template plus your own review is the ₹0 path. **Nothing in M8 should be switched on without your
  explicit cost approval.**

---

## M9 — First-customer pilot

**Status: NOT STARTED**

### 1. Features required
- A real business onboarded on the production origin with real users and real data.
- An agreed pilot scope, duration, price (likely ₹0) and success measures.
- Support path for the pilot, feedback capture, and a rollback plan.
- Acceptance tests executed with the customer's own data.

### 2. Features actually implemented
- Supporting artefacts only: `FIRST-CUSTOMER-CHECKLIST.md`, acceptance plan, demo seed, backup/restore
  drill, role model, audit log.
- No customer, no production tenant, no pilot agreement.

### 3. Features tested successfully (locally)
- Demo data seeding, clearing, restore, and role-based access on disposable environments.

### 4. Features not implemented
- Pilot agreement/consent to process data, customer onboarding session, feedback loop, success metrics,
  escalation contact, data-export handover at the end.
- Lead import for the customer's existing spreadsheet (likely the first request a real business makes).

### 5. Outstanding bugs and risks
- Real data will expose volume, messy imports, duplicate leads, unusual stage names and mobile usage —
  none of which has been exercised.
- Data-loss risk if backup automation is not running before the pilot (M6 blocker).
- Reputational risk if the pilot starts before M7's UI pass is done.
- A single pilot can consume disproportionate support time; scope must be explicit.

### 6. Dependencies
M6 (production + backups), M7 (UI/security testing), M1 (real auth), and at minimum M8's privacy/terms
plus a written pilot agreement. M5 and payments can stay off for a ₹0 pilot.

### 7. What you must personally do
- Choose the pilot business and get written consent (including data processing).
- Run the onboarding session and the acceptance walkthrough with them.
- Be the support contact and decide what feedback is in scope.
- Keep the pilot at ₹0 and time-boxed to protect both sides.

### 8. What Freebuff can do
- Prepare the pilot checklist, a consent/data-processing summary, an onboarding script, a feedback form,
  a data-import helper, and fix defects found during the pilot quickly.

### 9. Acceptance criteria for completion
- The pilot business uses the product for an agreed period (e.g. 30 days) with real enquiries.
- All acceptance-plan sections pass with their data; zero data-loss incidents; backups verified.
- Written feedback captured, classified (bug / missing feature / nice-to-have), and a go/no-go decision
  recorded.
- Explicit exit/handover: their data export delivered and deletion confirmed if they leave.

### 10. Effort and cost
- Your time: several hours per week during the pilot; Freebuff: ~1–2 days of fixes.
- Cost: **₹0** (free plan, no WhatsApp, no payments). Any paid add-on needs prior approval.

---

## M10 — Launch readiness and scaling

**Status: NOT STARTED**

### 1. Features required
- Observability: error tracking, uptime checks, backup-failure alerts, usage dashboards.
- Capacity plan: D1 row/read limits, Workers request limits, queueing for bursts.
- WAF/rate limiting at the edge, abuse runbook, incident response.
- Multi-customer operations: onboarding playbook, support SLAs, billing operations.
- Scale features: search indexes, pagination limits, archival, data retention, R2 for files.

### 2. Features actually implemented
- Free-tier-conscious design: paginated lists, per-isolate limiter, monthly counters, generic public
  error messages, honest read-only billing.
- `BACKUP-ALERTING.md` (plan only), `RECOVERY-RUNBOOK.md`, `SECURITY.md`, `DEPLOYMENT.md`.

### 3. Features tested successfully (locally)
- Nothing at launch scale: no load test, no multi-workspace volume test, no long-running soak.

### 4. Features not implemented
- Error tracking (e.g. Sentry), uptime monitor, alert delivery, log retention/analysis.
- WAF rules, Durable-Object limiter, autoscaling strategy, queue/backpressure.
- R2 attachments and their backup, data archival/retention jobs, per-workspace quotas beyond leads/FAQ.
- Support tooling, status page, incident communications.

### 5. Outstanding bugs and risks
- Free-plan ceilings: Workers 100k requests/day, D1 5M rows read/day and 100k writes/day (verify current
  terms) — a busy customer could exhaust them silently; no alerting exists.
- Single-region D1 latency for distant users; no caching layer.
- No on-call; a failure at night would be discovered by a customer.
- Scaling reads/writes may require Workers Paid ($5/mo) — **needs your approval**.

### 6. Dependencies
M9 evidence, M8 operations, M6 monitoring. Independent of M5.

### 7. What you must personally do
- Decide the support promise and who is on call.
- Approve any paid tier (Workers Paid, monitoring) before enabling it.
- Own incident communication and the status page.

### 8. What Freebuff can do
- Add error reporting hooks, uptime/health checks with a free external monitor, backup-failure alerting
  via GitHub Actions notifications, load scripts against a disposable environment, and a capacity model
  from real usage numbers.

### 9. Acceptance criteria for completion
- Uptime and error visibility exists (at least a free external check + error capture) with an owner.
- Backup failure notifies you within a day; a restore has been rehearsed from an artifact.
- A load test at 3× expected pilot volume passes without errors or data corruption.
- Documented limits, support SLA and incident runbook exist and are reachable.

### 10. Effort and cost
- Engineering: ~2–4 days. Ongoing operations: your time.
- Cost: **₹0** at pilot volume; paid tiers only with your approval (Workers Paid $5/mo; a custom domain
  ~₹800–1,200/year; optional monitoring free tiers).

---

## Cross-milestone dependencies

```
M1 (identity, roles) ─┬─> M2 (onboarding) ─> M3 (CRM) ─> M4 (FAQ/public)
                      │
M6 (production infra) ┴─> M7 (real-origin testing) ─> M9 (pilot) ─> M10 (launch/scale)
                                                       ^
M8 (commercial: legal + payments) ────────────────────┘
M5 (WhatsApp) — independent, optional, BLOCKED on Meta
```

- **Hard blockers:** M9 requires M6 and M7; charging money requires M8; M5 requires an external Meta
  account and your cost approval.
- **Soft ordering:** M8's legal pages can be written before M6 finishes; M4's import test needs no
  infrastructure; M7's browser suite can start against `npm run dev` today.
- **Not blocking anything:** WhatsApp, payments, R2 attachments, LLM answers.

## Work that can run in parallel

| Lane | Work | Can start now? |
| --- | --- | --- |
| A — Infrastructure | M6 migration/deploy/auth/backup steps | Needs your approvals and accounts |
| B — Quality | M7 Playwright journeys, axe, Lighthouse, import fixtures | **Yes, free, no approval** |
| C — Legal/commercial text | M8 privacy/terms/refund drafts, pilot agreement, support page | **Yes, drafts only** |
| D — Product gaps | Lead CSV import, global search, reminders, attachments (needs R2) | **Yes, except R2** |
| E — WhatsApp | M5 send path behind the existing gate | No — external account first |

Lane B and Lane C can proceed while Lane A waits for accounts, so a week of waiting on Cloudflare/Meta
is not dead time.

## Missing features not yet in the project (consolidated)

| Area | Missing | Milestone |
| --- | --- | --- |
| Identity | real production client, MFA, session list, account recovery, invitation email | M1 |
| Data | lead CSV/Excel import, bulk edit, duplicate merge, global search, saved views | M3 |
| Files | R2 bucket, attachment upload/download, object backup | M3/M6/M10 |
| Comms | email sending (invites, reminders), SMS, calendar sync, notifications | M3/M4 |
| FAQ | verified spreadsheet import, versioning, usage analytics, embed widget | M4 |
| WhatsApp | Meta app, templates, send path, delivery status, opt-out | M5 |
| Ops | WAF, error tracking, uptime alerts, backup-failure alerts, load tests | M7/M10 |
| Commerce | payments, invoices, GST, refunds, dunning, coupons | M8 |
| Legal | privacy, terms, refund/DPA, cookie notice, data-deletion flow | M8 |
| Support | help centre, contact page, SLA, status page | M8/M10 |
| Pilot | agreement, consent, onboarding script, feedback loop, handover export | M9 |

## Cost model (target: ₹0 to first customer)

| Item | Now | Cost | Approval needed? |
| --- | --- | --- | --- |
| Cloudflare Workers + D1 (Free) | configured, not deployed | ₹0 within free limits | No |
| GitHub private repo + Actions | not created | ₹0 (2,000 min/month) | No |
| Freebuff auth | code integrated | ₹0 | No |
| Backups (age + artifacts) | workflow prepared | ₹0 | No |
| Playwright/axe/Lighthouse testing | not installed | ₹0 | No |
| Custom domain | none | ~₹800–1,200/year | **Yes** |
| Workers Paid | not needed | $5/month | **Yes** |
| WhatsApp Cloud API | disabled | per-conversation, varies | **Yes** |
| Payment provider | none | ~2% + fixed fee per transaction | **Yes** |
| LLM/AI answers | deliberately none | per request | **Yes** |

Everything required to reach M9 on a free pilot is achievable at **₹0**. No paid service should be
enabled without a written cost estimate and your explicit approval.

## Recommended next milestone

**Do M7's browser/UI pass and M8's legal drafts in parallel, then finish M6's production steps.**

Rationale: M6 is the only path to "VERIFIED IN PRODUCTION", but it is gated on your accounts and
approvals. While that waits, the largest unknown risk in the product is the completely untested UI
(no browser test has ever run), and legal text is required before any pilot. Neither needs money or
credentials.

If you want a single next action: **approve a Playwright + accessibility pass on the core journeys**
against `npm run dev`. It is free, needs no production access, and will surface real defects that the
server-side suites cannot see.

## Tracker (owner view)

| # | Milestone | Status | Next action | Owner |
| --- | --- | --- | --- | --- |
| M1 | Identity, tenancy, permissions | IN PROGRESS | Register production auth after M6 deploy | You |
| M2 | Onboarding, workspace, industries | VERIFIED LOCALLY | Rehearse wizard on production | Freebuff + you |
| M3 | CRM core | VERIFIED LOCALLY | Browser walkthrough of one admissions day | You |
| M4 | FAQ, imports, public page, chatbot | IN PROGRESS | Real .xlsx/.csv import test; public page check | You |
| M5 | WhatsApp Cloud API | BLOCKED | Decide if it is sold at all | You |
| M6 | Production infrastructure | IN PROGRESS | Create repo, migrate, deploy, run backup | You (guided) |
| M7 | Complete product testing | IN PROGRESS | Approve browser + accessibility pass | Freebuff |
| M8 | Commercial readiness | NOT STARTED | Approve pricing/pilot policy; draft legal text | You |
| M9 | First-customer pilot | NOT STARTED | Shortlist one business after M6+M7 | You |
| M10 | Launch and scaling | NOT STARTED | Wait for pilot evidence | You |

## Document control

- This file is documentation only. No application code, database, deployment, authentication, secret,
  WhatsApp or paid service was changed to produce it.
- Evidence is dated 2026-12-08 and comes from local suites and disposable databases only.
- Update a milestone's status only when its acceptance criteria have evidence; local and production
  evidence must stay in separate sentences.
- Re-run `bun test tests`, `npx tsc --noEmit`, `npm run build`, `bun scripts/verify-schema.ts` and the
  endpoint suite before changing any status upward.
