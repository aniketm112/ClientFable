# Milestone 4 — Stage 1: production audit and configuration

Date: 2026-12-07
Stage 2 update: the schema became **65 statements / 24 tables / 26 indexes / 15 ALTERs**
(usage counters, billing events, `plan_status` added). See `STAGE-2-REPORT.md` and
`RECOVERY-RUNBOOK.md`; the migration plan below still applies, with 24 tables expected.

Stage 4 update (constraints): the reviewed migration is now **61 statements / 24 tables / 26 named
indexes (plus 6 inline parent keys) / 41 foreign keys (17 composite) / 11 tables with CHECK
constraints**, and the command
outputs quoted below predate that change. Use `PRODUCTION-MIGRATION-CHECKLIST.md` (updated) and
`STAGING-MIGRATION-RESULTS.md` for the counts to expect.

Status: **prepared, nothing applied.** No deployment, no production migration, no production data
change, no paid service, no WhatsApp message. Local checks only.

Owner database: `leadpilot-prod-db` / `32a89c9b-3dc1-4cab-9640-7f2389295100` (bound in
`wrangler.prod.jsonc`; a database id is not a secret, but Cloudflare account access is).

---

## 1. What was inspected

- All prior milestones: tenant model and role guards, industry profiles and pipelines,
  platform admin/onboarding, FAQ lifecycle and public chatbot, WhatsApp queue/connection,
  auth fallback rules, seed/demo data, backup export.
- Runtime schema mechanism in `src/worker/db.ts`: 22 tables, 25 indexes, 28 column
  migrations plus in-place tenant rename and a few one-time data backfills applied on the
  first request of each isolate.
- Local deployment shape: Vite + `@cloudflare/vite-plugin`, worker entry
  `src/worker/index.ts`, static assets, `deploy.json` for Freebuff Sites.
- Auth: `@freebuff/auth` when `FREEBUFF_CLIENT_ID` + `APP_ORIGIN` are set; otherwise a
  loopback-only development identity; otherwise auth is off (503). No first-user promotion.

## 2. Prepared in this stage

| File | Purpose |
| --- | --- |
| `wrangler.prod.jsonc` | Direct Worker deploy config, `DB` bound to the owner's D1, assets from `dist/client`, no R2 (none exists), no secrets |
| `migrations/0001-initial-schema.sql` | Reviewable one-shot schema for a **new, empty** database (61 statements: 24 tables, 26 named indexes, 41 foreign keys, 11 ALTERs) |
| `scripts/prod-schema.ts` | Regenerates that schema from the runtime definition, skipping ALTERs already present in CREATE TABLE |
| `src/worker/db.ts` (`schemaSql()`) | Exposes the exact runtime statements for audit; no behaviour change |

Verification performed:
- `npx tsc --noEmit` → exit 0.
- The SQL file was executed against a **new in-memory SQLite database** (not D1, not
  production): 22 tables, 25 indexes created; `workspaces` includes `public_faq_slug`,
  `kb_entries` includes `status/keywords/language/source`, `faq_imports` and
  `whatsapp_accounts` exist.
- `npx wrangler deploy --dry-run --config wrangler.prod.jsonc` → bundles successfully,
  reports bindings `env.DB (leadpilot-prod-db)` and `env.ASSETS`, 323.78 KiB / 74.42 KiB
  gzip. **Dry run only; nothing uploaded.**

## 3. Migration audit — risks before applying

Facts:
- The generated file contains **no `DROP`, `DELETE`, `TRUNCATE` or `UPDATE`**. It only
  creates tables/indexes and adds the 14 columns that are not part of their CREATE TABLE.
- The runtime still contains a few one-time **data** upgrade steps (tenant column rename
  `owner_sub` → `workspace_id`, course-name backfill, demo-mode normalisation). On an empty
  production database these match zero rows, but they are data-touching logic, not pure DDL.
- SQLite/D1 has no `ADD COLUMN IF NOT EXISTS`; the SQL file is **one-shot**. Re-running it
  fails on existing columns. The runtime path is idempotent (checks `PRAGMA table_info`
  before each ALTER), the file is not.
- The app migrates **on first request** in every isolate. In production that means a code
  deploy can change the schema without a separate review/approval step.

Risks and mitigations:

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Migrating a non-empty DB with the one-shot file | High | Apply only to the new empty DB; verify table count is 0 first |
| Auto-migration applies changes on deploy | Medium-High | Stage 2: gate `ensureSchema` behind an explicit env flag and disable it in production after pre-applying this file |
| Generated file drifts from runtime | Medium | Regenerate from `db.ts` at release time and diff `migrations/0001-initial-schema.sql` |
| No down migration | Medium | Recovery = restore from D1 Time Travel/backup; document per release |
| In-memory SQLite ≠ D1 exactly | Low | After approval, apply in a **staging** D1 first if available; then production |
| Large single batch | Low | 61 statements is small; D1 `--file` handles it |
| Data backfills run at startup | Low | No-op on empty DB; review rows before importing any data |
| Timezone/timestamps | Low | Epoch milliseconds (`INTEGER`) throughout; no DB-side dates |

## 4. Proposed migration plan (NOT executed — needs your approval)

1. Confirm the database is empty (expected 0 user tables):
   `npx wrangler d1 execute leadpilot-prod-db --remote --command "SELECT count(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"`
2. Review `migrations/0001-initial-schema.sql` (61 statements; no destructive SQL).
3. Apply it (requires your explicit approval after step 2):
   `npx wrangler d1 execute leadpilot-prod-db --remote --file=migrations/0001-initial-schema.sql`
4. Verify:
   `SELECT count(*) FROM sqlite_master WHERE type='table'` → 24
   `PRAGMA table_info(workspaces)` → includes `public_faq_slug`
5. Take a Cloudflare D1 Time Travel bookmark / export immediately after migration.
6. Rollback if needed: the database is empty and new, so delete/recreate it (Cloudflare
   dashboard) — do this only with your approval.

Commands 1–4 need your Cloudflare authentication (`wrangler login` or a scoped API token).
I must not run them without your approval, and cannot authenticate as you.

## 5. Production authentication and Super Admin

Two hosting paths; the database you created decides it:

- **A. Direct Cloudflare Worker (matches your D1).** `wrangler.prod.jsonc` is ready. You
  need a canonical HTTPS origin (custom domain or `workers.dev`) and a **production
  Freebuff auth client** registered for that exact origin:
  `npx @freebuff/auth register --project <project-slug> --name "LeadPilot" --environment production --redirect-uri https://<origin>/auth/freebuff/callback`
  Then set public vars `FREEBUFF_CLIENT_ID`, `FREEBUFF_ISSUER=https://freebuff.com/oidc`,
  `APP_ORIGIN=https://<origin>`.
- **B. Freebuff Sites.** Simplest auth and hosting, but Sites provisions its **own** D1
  binding; the `leadpilot-prod-db` you created cannot be attached to a managed Sites
  deployment. Choosing this discards the need for your DB (you would use the Sites one).

Recommendation: **A**, since you created the database deliberately. The cost is that you
own the Worker/DNS setup and auth registration.

Super Admin:
- Set `PLATFORM_ADMIN_EMAILS` to your real verified email (or `PLATFORM_ADMIN_SUBS`). Do not
  use `alex@yourcompany.com`.
- There is no automatic first-user promotion. Removing your address does not demote an
  existing admin (demote via the platform API, last admin protected).
- Production account with no membership/invite → `403 workspace_pending`, no auto workspace.
- Dev header `x-dev-user` only works on loopback with auth unconfigured; a deployed origin
  cannot satisfy those conditions.

Sign-in acceptance (must be done on the real origin after deploy): signed-out 401 → sign-in
→ callback → `/setup` empty workspace → sign-out; second account sees no data; selecting
another workspace → 403; platform admin can open `/platform`, business admin gets 403.

## 6. Secrets and configuration inventory

Public (plain vars): `FREEBUFF_CLIENT_ID`, `FREEBUFF_ISSUER`, `APP_ORIGIN`.

Set with `wrangler secret put` (never in chat or files):
| Name | Needed for |
| --- | --- |
| `PLATFORM_ADMIN_EMAILS` | Your Super Admin bootstrap (PII; treat as secret) |
| `WHATSAPP_TOKEN_KEY` | Encrypted Cloud API token storage (`openssl rand -base64 32`) |
| `WHATSAPP_VERIFY_TOKEN` | Meta webhook verification |
| `WHATSAPP_APP_SECRET` | Meta webhook signature validation |

Optional: `WHATSAPP_SEND_ENABLED=true` only when you authorise real sending;
`WHATSAPP_API_VERSION` (default `v23.0`). No payment-provider secret exists yet.

## 7. Security snapshot (full review is Stage 3)

Verified strengths:
- Tenant id always comes from server-side membership resolution; client `x-workspace-id`
  is only a preference and is checked. Foreign workspace → 403; foreign lead → 404.
- Role permissions enforced server-side for writes, members, data reset/export, platform.
- Platform access to a foreign tenant is read-only and audited.
- Public FAQ exposes approved answers only, requires an enabled slug, and is rate-limited
  per isolate; it returns no leads/notes/pending data.
- WhatsApp token encrypted (AES-GCM), never returned; webhook HMAC verified with
  constant-time comparison.
- Secrets never reach the browser; responses are `private, no-store` by default.
- Production onboarding gate prevents self-service workspace creation.

Open weaknesses to fix before charging customers:
| Finding | Severity |
| --- | --- |
| Production auth/Super Admin not configured yet; no real sign-in test possible locally | Blocker for launch |
| Runtime auto-migration on request | High (mitigate Stage 2) |
| No subscription entitlements/usage enforcement; any workspace can use everything | High for commercial launch |
| No global rate limiting/WAF on auth and public endpoints (only per-isolate chatbot) | Medium |
| No automated backup/restore drill; only manual JSON export | Medium |
| No email delivery for invites/passwordless communication | Medium |
| WhatsApp free-form text only; template + 24-hour-window rules unimplemented | Blocker for WhatsApp |
| No support/abuse workflow, no DPA/privacy pages | Business/legal |

## 8. WhatsApp readiness (detail in Stage 4)

Ready: encrypted credential storage, connection UI, consent gate, human approval, outbox,
webhook verification + receipt handling, delivery statuses, inbound inbox.
Missing before sending: Meta app review/business verification, permanent system-user token,
approved message templates, template sending + 24-hour window logic, opt-in evidence and
STOP handling, production webhook URL, sender enablement. Sending remains disabled.

## 9. Backup and recovery (Stage 5)

Today: owner-scoped JSON export from Settings (`/workspace/backup`). No restore endpoint, no
scheduled backup, no tested recovery. Plan: validated restore endpoint (new workspace or
explicit replace), tenant-scoped import, automated pre-restore export, D1 Time Travel
bookmark procedure, and a documented drill on a disposable local workspace. Nothing will run
against production.

## 10. Billing and usage (Stage 2)

Today: `workspaces.plan` exists but is informational; the platform dashboard reports billing
as **not connected**. No payment provider, no limits, no invoices, no usage counters.
Stage 2 will add: plan catalogue and entitlements, workspace subscription state, usage
counters (leads, staff seats, FAQ imports, public chatbot questions), server-side limit
enforcement, platform billing view, and a provider-agnostic checkout/webhook design. No
provider will be activated without your approval and no card details touch this app.

## 11. Costs (no charge incurred)

| Item | Cost |
| --- | --- |
| D1 | Free tier: 5 GB storage, 5M row reads/day, 100k writes/day; paid beyond |
| Workers | Free 100k requests/day; Paid $5/month + usage |
| Static assets | Included with Workers |
| Custom domain | Registrar cost only |
| R2 (optional files) | 10 GB free, then usage |
| WhatsApp | Meta per-conversation/template pricing; no charge until sending enabled |
| Payment provider | Only if/when you approve one (typical 2–3% + fixed fee) |

## 12. What you must do personally

1. **Approve the migration plan** (Section 4) after reviewing the SQL file. I will not run it.
2. Authenticate Wrangler to your Cloudflare account and tell me whether to run the approved
   migration, or run the two commands yourself.
3. Choose the origin (custom domain or `workers.dev`) and **register the production Freebuff
   auth client** for that exact callback; give me the public `FREEBUFF_CLIENT_ID` and origin
   (do not send secrets).
4. Set the Worker secrets listed in Section 6 with `wrangler secret put` (I never see them).
5. Confirm your real Super Admin email for `PLATFORM_ADMIN_EMAILS`.
6. Decide whether file uploads (R2) are needed for the first customer.
7. Approve deployment only after the migrated DB and auth are verified.
8. For billing later: choose/approve a payment provider before any activation.

## 13. What I can do next without you

- Stage 2: subscription/entitlement/usage architecture with local tests (no provider).
- Stage 5: restore endpoint + recovery drill on a disposable workspace, plus a backup
  schedule design.
- Stage 3: security hardening (auto-migration flag, global rate limiting, headers,
  audit/penetration checks locally), tenant-isolation regression suite.
- Stage 6: local end-to-end test of the complete first-customer journey and the readiness
  checklist.
- Prepare the exact deployment checklist and rollback runbook; re-run the dry run after
  changes.

I cannot: authenticate to your Cloudflare account, register the production auth client for
you without your Freebuff account access, set secrets for you, or verify production until it
is deployed with your approval.

## 14. Readiness verdict

**Not production-ready yet — locally complete, production unverified.** The application is
feature-complete for the first customer journey, but launch blockers remain: unapplied
production schema, unconfigured production auth/Super Admin, no billing enforcement, no
tested restore, no global rate limiting, and WhatsApp sending/templates. Local tests
(17 unit, 35 M3 integration, build/typecheck) are evidence of correctness on this machine,
not of production readiness.
