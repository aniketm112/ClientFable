# Milestone 4 — Stage 2 report: commercial architecture, recovery and hardening

Date: 2026-12-07
Status: **implemented and tested locally only.** No production database was touched, nothing was
deployed, no paid service or payment provider was activated, and WhatsApp sending remains off.

## 1. Delivered

### Subscription, entitlement and usage architecture
- `src/shared/plans.ts`: Starter / Growth / Scale catalogue with explicit limits for leads,
  team seats, FAQ answers and monthly public chatbot questions. Prices are list prices for
  display only.
- Server-side enforcement (never browser-trusted):
  - lead creation (`POST /api/leads`),
  - new team invitations (`POST /api/members/invite`),
  - manual FAQ creation and bulk import,
  - public chatbot questions (monthly counter, anonymous callers receive a generic 503).
- `usage_counters` (monthly public questions, UTC period), `billing_events` (plan-change
  history), `workspaces.plan_status`.
- `GET /api/billing` + **Plan & usage** page: plan, limits, usage bars, list prices, and an
  explicit "Payments not connected" notice.
- Platform administrators change plans through the existing audited platform route; invalid
  plan names are rejected. **No checkout, card field, provider SDK, invoice or charge exists.**

### Backup restoration and recovery drill
- `POST /api/workspace/restore` (Business Admin / `data.reset`): requires a JSON backup made by
  the **same** workspace and the exact workspace name typed as confirmation. Tenant id is
  taken from the server session, never the file; rows are re-inserted with explicit column
  allow-lists; a foreign workspace backup is rejected.
- Restores leads, notes, follow-ups, courses, counsellors, FAQs, WhatsApp templates/outbox;
  CRM contacts/companies/deals/tasks/files are outside this backup and are preserved.
- Settings now has a file-based **Restore** control next to **Backup**.
- Drill performed: export → clear → wrong-confirmation rejection → foreign-backup rejection →
  restore → lead and FAQ readable again (all four checks passed).

### Migration safety controls
- `ensureSchema` is now gated: with `ENVIRONMENT=production` it does nothing unless
  `SCHEMA_AUTO_MIGRATE=true`. `wrangler.prod.jsonc` sets production + locked.
- `GET /api/health` is read-only and reports database/schema/auth/migration mode; it never
  migrates. Local development still auto-migrates.
- Production SQL regenerated: **65 statements, 24 tables, 26 indexes, 15 ALTERs**, no
  `DROP`/`DELETE`/`TRUNCATE`. Verified by executing it into a fresh in-memory database.

### Global rate limiting and security hardening
- Shared per-isolate limiter: 300 requests/min per IP on `/api/*` (webhook exempt for Meta
  retries), plus 20 asks/min per slug+IP on the public chatbot. Existing public limit replaced.
- Security headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy`; HSTS only when `ENVIRONMENT=production`.
- API responses default to `Cache-Control: private, no-store`; the public FAQ keeps its
  deliberate `public, max-age=60`.
- Existing controls retained: same-origin mutation checks, server-resolved tenant, role
  guards, encrypted WhatsApp tokens, signed webhooks.

### Tests and runbooks
- Tenant-isolation assertions inside the end-to-end drill (separate workspaces, foreign lead
  404, foreign workspace header 403, isolated usage).
- End-to-end first-customer workflow: onboarding state, lead, FAQ, public page/chatbot,
  billing, backup/clear/restore, seat limit, platform plan change, rate-limit burst.
- `RECOVERY-RUNBOOK.md`, `FIRST-CUSTOMER-CHECKLIST.md`, `SECURITY.md`.

## 2. Test evidence (local, disposable data)

| Check | Result |
| --- | --- |
| `bun test tests` | **22 passed, 0 failed** (5 new Stage 2 tests) |
| `npx tsc --noEmit` | **exit 0** |
| `npm run build` | **exit 0** (chunk-size warning only) |
| `bun run scripts/stage2-e2e.ts` vs local Vite | **29 passed, 0 failed** |
| Fresh in-memory apply of production SQL | 24 tables, 26 indexes, plan/FAQ columns present |
| `wrangler deploy --dry-run --config wrangler.prod.jsonc` | bundles, D1 + assets bindings, no upload |

The drill used only local dev identities (`x-dev-user`) on loopback and a disposable local D1.
It did **not** exercise real Freebuff sign-in, production D1, Meta or a payment provider.

## 3. Outstanding blockers and limitations

| Item | Status |
| --- | --- |
| Production schema application | **Owner approval required**; 15 ALTERs/2 tables added since Stage 1 |
| Real production authentication and Super Admin | Not configured; needs HTTPS origin + production auth client registration |
| Recovery against production | App restore and D1 Time Travel procedures documented, not rehearsed on production |
| Rate limiting across isolates | Best-effort per isolate; Cloudflare WAF/rate-limit rules still recommended |
| Billing lifecycle | Plan/limits/usage exist; no provider, invoices, tax, dunning, self-serve checkout |
| Backup scope | Admissions/FAQ data; CRM module data not included; no scheduled backups |
| Restore size | Single transactional batch capped at 1,000 statements |
| WhatsApp | Connection/queue/encryption ready; templates, 24-hour window, Meta review and sending absent |
| CSP | Implemented for production and verified against the built bundle; see `PREFLIGHT-REPORT.md` |
| Production verification | Not performed; no claim of production readiness |

## 4. Costs

₹0 this stage. No payment provider, WhatsApp conversation, domain or paid Cloudflare plan was
activated. Local tests use only existing dev tooling. D1/Workers remain on free tiers until
usage or owner choice changes that.

## 5. Owner actions before production

1. Review the regenerated `migrations/0001-initial-schema.sql` (65 statements) and approve
   applying it to `leadpilot-prod-db`; then run or authorise the migration and verify 24 tables.
2. Authenticate Wrangler and confirm the production origin; register the production Freebuff
   auth client for `https://<origin>/auth/freebuff/callback`.
3. Set `PLATFORM_ADMIN_EMAILS` to your real verified address, plus the WhatsApp secrets, with
   `wrangler secret put` (never in chat/repo).
4. Decide whether R2 file storage is required for customer #1.
5. Configure Cloudflare WAF/rate-limit rules and D1 Time Travel verification.
6. Approve deployment only after schema, health, auth and recovery checks pass on production.
7. Choose a payment provider and commercial terms later; none is activated.

## 6. Readiness verdict

**Not production-ready until the production database, real authentication, recovery and
deployment checks are completed.** The Stage 2 architecture, enforcement and local workflow
are tested; the production environment is still unverified.
