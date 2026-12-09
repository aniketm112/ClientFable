# Independent Code Review — LeadPilot Production Readiness

Date: 2026-12-08 (revised after the security-hardening and backup-readiness stage)
Scope: tenant isolation, authentication, role enforcement, input validation, public endpoints,
database constraints, backup and recovery.
Method: read the worker, route, schema, auth and workflow code directly; enumerated every statement
that touches a tenant table; ran the unit suite, typecheck, build, schema preflight, a fresh
disposable D1 migration, a 62-check endpoint suite against a disposable local Worker, and an
export→restore drill. No production resource was accessed.

## Verdict

No critical or high-severity defect was found in tenant isolation, authentication or role
enforcement. All three structural findings from the first review are now fixed and verified: the
restore data loss (R-1), the missing database constraints (R-2, Option B) and the unvalidated
references (R-3). This stage closed R-7 (malformed public JSON returned 500) and R-5 (the
platform-admin allow-list never revoked), and confirmed R-6 as intended design. The restore drill
also surfaced a genuine backup defect — `wrangler d1 export` output was not replayable — now fixed
in the schema and in the workflow (R-11).

| ID | Severity | Area | Finding | Status |
| --- | --- | --- | --- | --- |
| R-1 | Medium | Backup/restore | Course `batch_timings` dropped and timestamps rewritten on restore | **Fixed** |
| R-2 | Medium | Schema | No FOREIGN KEY or CHECK constraints | **Fixed** (production not yet migrated) |
| R-3 | Low–Medium | Schema/API | References accepted without a workspace check | **Fixed** |
| R-4 | Medium | Backup/restore | In-app JSON backup covers admissions/FAQ only | Documented (`BACKUP-AND-RESTORE.md` §2) |
| R-5 | Low | Auth | Allow-list granted but never revoked platform admin | **Fixed** (revocation + audit; empty list keeps admins) |
| R-6 | Low | Auth | A `super_admin` with no membership gets a personal workspace | **Accepted** (own workspace, audited) |
| R-7 | Low | Public API | Malformed JSON on the public ask route returned 500 | **Fixed** (400/413/415 + tests) |
| R-8 | Low | Rate limiting | Limiter is per-isolate memory; no WAF on `workers.dev` | Accepted until a custom domain |
| R-9 | Low | Search | Contact count query joined companies without a tenant predicate | **Fixed** |
| R-10 | Info | Health | `/api/health` publicly reports schema/auth mode | Accepted (no secrets) |
| R-11 | High | Backup | `wrangler d1 export` output could not be replayed into an empty D1 | **Fixed** (`scripts/reorder-dump.ts`, inline parent keys) |

## 1. Tenant isolation — verified

- **Resolution is server-side.** `withTenant` (`src/worker/tenant.ts`) resolves the workspace from
  membership rows. `x-workspace-id` only *selects* among workspaces the caller already belongs to;
  a non-member gets `403 forbidden`, and a platform admin is downgraded to read-only `viewer` with a
  `platform.workspace_accessed` audit entry.
- **No tenant key is taken from a body.** Every route uses `c.get('workspaceId')`.
- **Every tenant query is scoped** by `workspace_id = ?`, and the shared SELECTs join
  `b.workspace_id = a.workspace_id`.
- **The database enforces the same rule.** 17 composite `(id, workspace_id)` foreign keys reject a
  cross-tenant link even if a future query forgets a predicate; verified at the storage layer.

## 2. Authentication — verified

- `requireUser` sets `Cache-Control: private, no-store`, rejects mutations failing
  `isSameOriginRequest`, and resolves the user via `auth.getUser`. Signed-out requests get 401.
- **Development identity cannot activate on a deployed origin**: it requires both a missing
  `FREEBUFF_CLIENT_ID`/`APP_ORIGIN` and a loopback host; otherwise auth mode is `off`.
- Auth is mounted once per isolate, before SPA fallback; `run_worker_first: true` is set.
- No token is stored in the browser; invitations require a verified email; first sign-in is never
  promoted to platform admin.

## 3. Platform admin lifecycle (R-5, R-6)

`resolvePlatformRole` (pure, tested) now decides the role for an existing account:

- On the allow-list (`PLATFORM_ADMIN_SUBS` / verified `PLATFORM_ADMIN_EMAILS`) → `super_admin`.
- Configured list, account absent → **`none`**, audited as `platform.admin_revoked`. This is the fix:
  removal now takes effect on the next request instead of persisting forever.
- **Both lists empty** → existing admins are kept. This prevents a misconfiguration (clearing the
  variables) from locking everyone out of `/platform`; revocation requires a configured list.
- Impact: a still-listed admin sees no change; a removed admin loses only the platform surface, not
  their workspace roles. Nothing is deleted.

R-6 remains by design: a platform admin with no membership gets a personal workspace, becomes its
`business_admin`, and the provisioning is audited. It exposes no other tenant's data and is needed
to try the product. No fix required before production.

## 4. Role enforcement — verified

- `ROLE_PERMISSIONS` is a fixed capability matrix; `staff` cannot delete leads, change settings,
  manage members or export data; `viewer` holds only `.read` permissions.
- Per-group `guard({write, remove})` plus `requirePermission` for members/platform/billing/backup/
  reset; the specific `data.export`/`data.reset` checks are registered before the broader
  `settings.write` guard.
- Platform permission bypasses only the platform guard; inside a tenant the workspace role decides.
- Last-admin protections exist at both layers.

## 5. SQL schema integrity — see `SCHEMA-CONSTRAINTS.md`

Verified on a disposable D1 (details in `STAGING-MIGRATION-RESULTS.md`):

- **61 statements**, 24 tables, **26 named indexes**, 11 guarded ALTERs; `leads` 25 and `workspaces`
  19 columns.
- **41 foreign key constraints** (58 key columns, 17 composite) and **11 tables with CHECK
  constraints** (enums, booleans, hue `0..359`, non-negative money/counters).
- **Six composite parent keys are inline `UNIQUE (id, workspace_id)`** in `CREATE TABLE` (SQLite
  backs them with auto-indexes). Inline, not separate indexes, because an exported dump must carry
  the parent key inside the table definition — see R-11.
- Delete semantics: `CASCADE` from `workspaces` (`audit_log` → `SET NULL`), `CASCADE` for owned
  children, `RESTRICT` for optional links the app clears first. No composite key uses `SET NULL`.
- No destructive SQL; the file is one-shot (a second apply stops at `duplicate column name`).

## 6. Input validation and error handling (R-7) — fixed

`src/worker/json-body.ts` provides one reader for JSON bodies. It never throws and never returns a
500: `400 invalid_json`, `400 body_required`, `400 invalid_body` (non-object), `415
unsupported_content_type`, `413 payload_too_large` (8 KB cap, checked from `content-length` and again
after reading a chunked body). The public ask route uses it, checks `question` is a string, and keeps
`Cache-Control: no-store`. `app.onError` converts JSON parse errors from any other route into
`400 invalid_json` and keeps the generic body for everything else, so no stack trace, SQL text or
secret can reach a client.

Regression coverage: 12 unit tests (`tests/request-body.test.ts`) and 9 endpoint checks including a
30-request burst that ends in `429`.

## 7. Public endpoints — verified

- `/api/health`, `/api/auth/status`, the WhatsApp webhook pair and `/api/public/faq/*` are the only
  unauthenticated routes; none returns tenant-private data.
- Public FAQ requires a valid slug shape, `public_faq_enabled = 1`, a non-suspended workspace and
  `status = 'approved'` entries.
- Over-limit asks return a generic `503 unavailable` with no plan name, price or counter.
- Rate limits: 300/min API and 20/min per slug + IP; the public counter is D1-backed monthly.
- WhatsApp webhook verifies `X-Hub-Signature-256` in constant time, ignores unconnected numbers and
  dedupes on a unique index; sending stays disabled.
- Files use `workspace_id`-prefixed keys and re-check the row; without R2 they return
  `503 storage_missing`.

## 8. Backup and recovery (R-11) — fixed and drill-tested

The nightly workflow was reviewed line by line and hardened: recipient format validated before the
export, ≥24 `CREATE TABLE` gate, non-empty ciphertext, `sha256sum -c`, fail-if-plaintext-survives,
90-day retention, `contents: read`, concurrency group, and only `*.age`/`*.sha256` uploaded.

**The drill found a real defect.** `wrangler d1 export` writes statements in table-creation order, so
an `INSERT INTO leads` can appear before `CREATE TABLE courses` and indexes come last; replaying a
raw dump into an empty D1 failed with `no such table: main.courses` or `foreign key mismatch`. A
backup that cannot restore is not a backup. Fixed by `scripts/reorder-dump.ts` (schema in dependency
order, then indexes, then rows) and by declaring the six parent keys inline in `CREATE TABLE`. The
workflow now reorders before encrypting.

Drill evidence: export → reorder → import exit 0 and matching counts (`workspaces 2, leads 1,
lead_notes 1, counsellors 1, courses 1`); the same dump failed before the fix. The age
encrypt/decrypt round trip was **not** run here (no `age` CLI, no key created); the owner drill in
`BACKUP-AND-RESTORE.md` §6 is the required proof.

## 9. Defects found and fixed during review

1. **Malformed public JSON → 500** (R-7): replaced thrown parsing with a typed reader and an
   `onError` backstop.
2. **Allow-list never revoked** (R-5): added revocation with lockout protection and an audit entry.
3. **Non-replayable dumps** (R-11): added the reorder step and inline parent keys.
4. Earlier: missing composite parent keys (`foreign key mismatch` on insert), a verifier that counted
   key columns as constraints, R-1's backup key mismatch, and the R-3/R-9 reference gaps.

## 10. Not verified here

- Runtime behaviour on Cloudflare, real Freebuff sign-in/callback/cookies, WAF rules, Free-plan quota.
- Remote D1 latency/limits and a remote export/import (same SQL engine, different runtime).
- age encryption round trip (no CLI/key on this machine).
- Every legacy local database being recreated; production starts empty, so no data migration exists.
- Production D1 state: deliberately not queried.

## 11. Recommendations, in priority order

1. **Approve and run the production migration** with the reviewed 61-statement file, following
   `PRODUCTION-MIGRATION-CHECKLIST.md`; verify 24 tables / 26 named indexes / 41 FKs / 11 CHECK tables.
2. **Create the private repo and run the backup workflow once**, then complete the decryption and
   restore drill before the first customer (`BACKUP-AND-RESTORE.md` §6).
3. **Register production auth and bootstrap the Super Admin** (separate approvals).
4. **WAF / custom domain** before meaningful traffic (R-8); the limiter is per-isolate.
5. **Keep CRM recovery on Time Travel** (R-4); the JSON file is admissions/FAQ only.
