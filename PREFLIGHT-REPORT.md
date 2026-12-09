# Production Preflight Report

Date: 2026-12-07
Scope: local verification only. **No production D1 read/write, no migration applied, no
deployment, no paid service, no WhatsApp sending, no secrets requested or exposed.**

> **Superseded numbers.** This report describes the pre-constraint schema (65 statements, 26 indexes,
> 0 foreign keys). After the approved Option B work the reviewed migration is **61 statements, 24
> tables, 26 named indexes (plus 6 inline parent keys), 41 foreign key constraints (17 composite),
> 11 tables with CHECK constraints**.
> See `STAGING-MIGRATION-RESULTS.md` and `FINAL-LAUNCH-PREPARATION-REPORT.md` for current evidence.

Owner database: `leadpilot-prod-db` / `32a89c9b-3dc1-4cab-9640-7f2389295100`.
Production worker name: `leadpilot-prod` (`wrangler.prod.jsonc`).

---

## 1. Migration vs runtime schema — PASS

Verified by `scripts/verify-schema.ts` against a fresh in-memory SQLite database:

- 65 reviewed statements; every statement exists in the runtime schema; only the 14 ALTERs
  already represented in CREATE TABLE are omitted; no duplicates.
- **24 tables, 26 named indexes plus 6 inline parent keys, 11 ALTERs, 0 views, 0 triggers**
  (Stage 4; this report was first written at 26 indexes / 15 ALTERs).
- **41 foreign key constraints (17 composite) and CHECK constraints on 11 tables** (Stage 4; this
  report originally recorded 0/0). Tenant ownership is enforced in server code and at the storage
  layer; a query that forgets `workspace_id` still has no scope backstop.
- Composite primary keys: `workspace_members(workspace_id, user_sub)` and
  `usage_counters(workspace_id, metric, period)`.
- Partial unique indexes: one pending invite per workspace+email; one WhatsApp inbox row per
  workspace+message.
- Required columns verified: `workspaces.plan_status`, public-FAQ flags, lead consent/custom
  fields, KB status/keywords/language/source, WhatsApp queue fields, usage and billing tables.
- No `DROP`, `DELETE`, `UPDATE`, `INSERT` or `TRUNCATE` in the migration.

Full table/index/column catalog: `PREFLIGHT-SCHEMA.md`.

## 2. Empty-database safety and exact commands

The file is for a **new, empty** database and is one-shot: SQLite has no
`ADD COLUMN IF NOT EXISTS`, so re-running it fails on duplicate columns. Take a Time Travel
bookmark first.

```sh
# 1. Verify empty (owner runs; requires Cloudflare auth)
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT count(*) AS user_tables FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'" -y

# 2. Bookmark/time-travel info (optional record)
npx wrangler d1 time-travel info leadpilot-prod-db --config wrangler.prod.jsonc

# 3. Apply ONLY after approval and only if step 1 returned 0
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --file=migrations/0001-initial-schema.sql -y

# 4. Verify
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT count(*) AS tables FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'; PRAGMA table_info(workspaces);" -y
```

Expected: 24 tables and `plan_status` present. If anything fails, restore the bookmark or
delete/recreate the new empty database — do not patch it by hand.

## 3. Production requests cannot migrate — PASS

Code: `schemaAutoMigrate()` returns false for `ENVIRONMENT=production` unless
`SCHEMA_AUTO_MIGRATE=true`; `ensureSchema()` is a no-op and `requireDb` does not apply DDL.
`wrangler.prod.jsonc` sets `ENVIRONMENT=production` and `SCHEMA_AUTO_MIGRATE=false`.

Live local proof with **workerd and a disposable local D1** (no remote access):

- `/api/health` → `503 {"ok":false,"database":true,"schema":"missing","migrations":"locked"}`.
- After health plus a public-chatbot request, the disposable database still had **0 user
  tables**. Requests did not create schema.
- `wrangler deploy --dry-run` bundles with those two production vars.

Local `auth: development` in that probe is expected because the probe ran on loopback without
Freebuff vars. A deployed HTTPS origin without auth vars is not in development mode; it is
`off` (401/503), never the dev identity.

## 4. CSP — PASS against the built bundle

Implemented in the Worker for production only:

```
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none';
form-action 'self'; img-src 'self' data: blob:; font-src 'self' data:;
style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self';
worker-src 'self' blob:; manifest-src 'self'
```

Verification: built `dist/client` served with that header through a same-origin proxy to the
local API; loaded the dashboard, `/billing` and `/settings` in Chromium. **No CSP console
violations**, all scripts/styles/fonts/API calls same-origin. Workerd then served the built
assets with the CSP, HSTS, frame/nosniff headers and correct `text/css` content type.

Notes: `style-src 'unsafe-inline'` is required by React inline style attributes; scripts remain
strict with no `unsafe-inline`/`unsafe-eval`. HSTS is set only when `ENVIRONMENT=production`.

## 5. Cloudflare WAF / global rate limiting

**A bare `workers.dev` hostname has no zone, so Cloudflare WAF and rate-limiting rules cannot
be attached.** The in-app limits are per isolate (300/min per IP on `/api/*`, 20/min per
slug+IP on public asks), not a global guarantee.

### Free plan (1 rate-limiting rule; 10-second window/mitigation, Path + IP)

Dashboard → the **custom domain's** zone → Security → Security rules → Create rule → Rate
limiting rules. Name `API abuse`; match `Path` starts with `/api/`; rate `100 requests per 10
seconds`; characteristic `IP`; action `Block`; mitigation `10 seconds`. This is coarse
(~600/min per IP) and complements, not replaces, app limits. Optionally use the single rule on
`/auth/` instead if auth abuse is the bigger concern; `/api/public/` is already limited in code.
The 5 free custom rules can block obvious abusive paths but do not replace rate limiting.

### Workers Paid / Pro (2 rules, up to 1-minute counts)

- `/api/public/` → 30 requests/minute per IP, block 60 seconds.
- `/api/` → 300 requests/minute per IP, block 60 seconds (or 150/10s on Free-style windows).
Add `/auth/` to the API rule or use the second rule if auth abuse matters.

Cloudflare's docs recommend custom domains/routes for production Workers and treat
`workers.dev` as a Free website for personal/hobby projects, not business-critical use.
For a paying customer, use a custom domain on Cloudflare Free (WAF available, Universal SSL).

## 6. Scheduled backup and alerting

Full plan with workflow: `BACKUP-ALERTING.md`.

- **Time Travel:** 7 days on Workers Free, 30 days on Workers Paid ($5/month); restores have
  no extra D1 charge. Whole-database, not per tenant.
- **Daily full export:** `wrangler d1 export ... --remote`, encrypted with OpenSSL using a
  GitHub secret, uploaded as a GitHub Actions artifact (private repo; 30-day retention).
  GitHub Free includes 2,000 Actions minutes/month — this job is far below that.
- **Monthly archive** retained 12 months; quarterly restore drill to a disposable D1.
- **Alerting:** free uptime monitor on `https://<origin>/api/health` expecting HTTP 200 and
  `"ok":true`; GitHub failure emails; Cloudflare Worker error notifications/logs.
- **Costs:** ₹0 with the free tiers; Workers Paid is $5/month only if chosen (also gives
  30-day Time Travel). No paid service is activated by this plan.

## 7. Recovery limitations — what cannot be restored

- The app JSON backup covers **only**: workspace profile (read-only in the file), courses,
  counsellors, leads, lead notes, follow-ups, FAQs, WhatsApp templates/outbox. It does **not**
  include workspace settings restoration, members/roles/invites, CRM contacts/companies/deals/
  tasks/activities, file rows/objects, WhatsApp account connection or inbox, audit log,
  usage counters, billing events or FAQ import history.
- Restore is same-workspace only, requires `data.reset`, replaces the eight tables, and is
  capped at 5,000 rows/table and 1,000 statements. It does not restore the public-FAQ slug or
  memberships.
- Time Travel is whole-database and 7/30 days: a per-tenant mistake rolls back every tenant.
- No scheduled backup exists yet; no off-account copy until the workflow is installed.
- No R2 bucket exists, so uploaded files (if ever enabled) have no backup.
- A D1 restore can resurrect old sessions/roles/invites; verify membership state afterwards.

## 8. Production Freebuff authentication requirements

Verified from `@freebuff/auth`'s agent guide and this app's auth code:

- Register a **production** client for the exact HTTPS origin:
  `npx @freebuff/auth register --project <project-slug> --name "LeadPilot" --environment production --redirect-uri https://<origin>/auth/freebuff/callback`
- Use the creator's Freebuff CLI login (or `FREEBUFF_TOKEN`); never share that token.
- Public configuration: `FREEBUFF_CLIENT_ID`, `FREEBUFF_ISSUER=https://freebuff.com/oidc`,
  `APP_ORIGIN=https://<origin>`. **No client secret and no session secret.** Put them in
  `wrangler.prod.jsonc` as plain vars (owner or agent) after registration.
- Callback path is always `/auth/freebuff/callback`; `run_worker_first: true` is already set so
  the auth handler runs before SPA fallback. Changing the domain requires adding/re-registering
  the new exact callback and updating `APP_ORIGIN`; users sign in again.
- Local development must use a development client and `http://localhost:<port>`; never point
  production at it.
- Acceptance: signed-out API 401; sign-in → callback → workspace; second account sees no data;
  foreign-Origin mutation 403; sign-out returns 401. These cannot be completed until the
  production origin exists.

## 9. Super Admin bootstrap (real verified email)

1. Deploy once so the Worker exists (or use `wrangler secret put` after the first deploy).
2. Set the secret (type the address at the hidden prompt; never paste it in chat):
   `npx wrangler secret put PLATFORM_ADMIN_EMAILS --config wrangler.prod.jsonc`
   Value: your real, **verified** Freebuff email (comma-separate several if needed).
3. Sign in with that account. The server promotes only a verified email matching the list on
   first sign-in; there is no first-user auto-promotion. Check `/platform` and `/api/me`
   (`platformRole: super_admin`).
4. Alternative: `PLATFORM_ADMIN_SUBS` with the Freebuff user id.
5. The allow-list **adds** the role; removing an address does not automatically demote an
   existing admin. Demote deliberately via `PATCH /api/platform/users/:sub` as another super
   admin; the last platform admin cannot be demoted. Do not put a placeholder
   (`alex@yourcompany.com`) in production.

## 10. Deployment and rollback sequence

**Only after explicit owner approval and a passed empty-DB check.**

```sh
# 0. Build/verify locally
npm run build && npx tsc --noEmit && bun test tests

# 1. Owner registers production auth client; put public vars in wrangler.prod.jsonc
#    FREEBUFF_CLIENT_ID, FREEBUFF_ISSUER, APP_ORIGIN

# 2. Empty check + migration (Section 2), verify 24 tables

# 3. Deploy (creates/updates Worker; assets + D1 binding)
npx wrangler deploy --config wrangler.prod.jsonc

# 4. Set secrets (after the Worker exists) via hidden prompts
npx wrangler secret put PLATFORM_ADMIN_EMAILS --config wrangler.prod.jsonc
npx wrangler secret put WHATSAPP_TOKEN_KEY --config wrangler.prod.jsonc   # only if configuring WhatsApp
npx wrangler secret put WHATSAPP_VERIFY_TOKEN --config wrangler.prod.jsonc
npx wrangler secret put WHATSAPP_APP_SECRET --config wrangler.prod.jsonc

# 5. Verify
curl -s https://<origin>/api/health
# then browser: sign-in, workspace, second account isolation, sign-out, /platform
```

Rollback:

```sh
npx wrangler deployments list --config wrangler.prod.jsonc
npx wrangler rollback <version-id> --config wrangler.prod.jsonc
```

A code rollback does **not** revert D1 data. For data, use Time Travel with a timestamp or
bookmark (`npx wrangler d1 time-travel restore ... --timestamp=<RFC3339>`), only with owner
approval. Verify `/api/health` (`schema: ready`, `migrations: locked`), assets, sign-in and one
read/write afterwards.

## 11. Can `workers.dev` be the first production origin?

**Technically yes; not recommended for a paying customer.** It is HTTPS, and the production
auth client can be registered for the exact `https://leadpilot-prod.<account>.workers.dev`
callback. But Cloudflare documents `workers.dev` as a Free website for personal/hobby projects,
not business-critical production, and it has **no zone/WAF**. A custom domain costs roughly
₹700–1,500/year at typical registrars (verify current price), while Cloudflare Free is $0.

Recommendation: use `workers.dev` only for a private acceptance run. Before charging, attach a
custom domain, register its callback, update `APP_ORIGIN`, and use WAF. Moving later forces a
re-login and re-registration.

## 12. Is R2 required for the first customer?

**No.** The first-customer journey (leads, pipeline, follow-ups, FAQ/public chatbot, backup/
restore, billing display) does not use R2. There is no Files page in navigation; `/api/files`
returns 503 without a `FILES` binding. CSV/XLSX parsing happens in the browser. Add R2 only if
the customer needs attachments or WhatsApp media; R2 includes 10 GB/month free, then usage.

## 13. Costs (no charge incurred)

| Item | Cost |
| --- | --- |
| Cloudflare Workers | Free 100k requests/day; Paid $5/month if needed |
| D1 | Free 5 GB, 5M row reads/day, 100k writes/day |
| D1 Time Travel | included; 7 days Free / 30 days Paid |
| WAF | 1 rate-limit rule Free; 2 on Pro ($20/month yearly billing) |
| Domain | ~₹700–1,500/year (optional initially; recommended before charging) |
| R2 | not needed; 10 GB free if added |
| GitHub Actions | Free 2,000 min/month private repo |
| Uptime monitor | Free tier |
| WhatsApp / payments | not activated; ₹0 |

## 14. Residual risks

1. No SQL foreign keys/CHECK constraints; isolation depends on application queries.
2. App rate limiting is per isolate; without a custom domain there is no WAF.
3. Free Time Travel is only 7 days; daily exports are not installed yet.
4. App restore is partial (no members, CRM, files, WhatsApp account/inbox or audit).
5. Production auth, sign-in/callback, D1 migration and deployment remain unverified until
   executed with owner approval.
6. No payment provider, invoices or tax handling.
7. No CSP reporting endpoint; violations would only appear in browser consoles unless added.
8. WhatsApp sending/templates/24-hour window remain disabled and incomplete.

## 15. Exact owner actions

1. Decide custom domain vs `workers.dev` pilot; if domain, add it to Cloudflare and the Worker.
2. Register the production auth client for the exact origin; send only the public client ID and
   origin (or run the registration and add vars yourself).
3. Approve the empty-DB check and migration; run the exact commands in Section 2 (or authorise
   me to run them after approval).
4. Authenticate Wrangler; deploy only after approval.
5. Set `PLATFORM_ADMIN_EMAILS` (real verified email) and WhatsApp secrets via hidden prompts.
6. Configure the WAF rule if a custom domain is used.
7. Install the backup workflow and uptime monitor.
8. Approve a supervised production sign-in/isolation/rollback test before the first customer.
9. Choose a payment provider and commercial terms later; nothing is activated now.

## 16. Readiness statement

**Not declared production-ready.** Schema, migration safety, CSP, backup design and rate-limit
guidance are verified locally. Production authentication, the real migration, real recovery and
deployment checks remain outstanding and must pass on the actual origin before launch.
