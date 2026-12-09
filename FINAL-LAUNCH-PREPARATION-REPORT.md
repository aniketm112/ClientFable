# Final Launch Preparation Report

Date: 2026-12-08
Stage: **Final Security Hardening and Backup Readiness** — implemented and verified locally only.

Bottom line: R-7 (malformed public JSON) and R-5 (admin allow-list revocation) are fixed with tests;
R-6 is confirmed as intended design; the backup workflow is hardened and the restore drill was run
successfully on disposable local D1s, which exposed and fixed a real defect (wrangler dumps were not
replayable). **Production is untouched: no migration, no deployment, no auth registration, no
secrets.** The remaining work is listed in §7.

## 1. Changes in this stage

| File | Change |
| --- | --- |
| `src/worker/json-body.ts` | New `readJsonObject` (400/413/415, size cap, no throws) + `isJsonParseError` |
| `src/worker/routes/public.ts` | Public ask uses the safe reader; `question` must be a string |
| `src/worker/index.ts` | `onError` maps a JSON parse error to 400 instead of 500 (backstop for private routes) |
| `src/worker/tenant.ts` | `resolvePlatformRole` — the allow-list now revokes, with lockout protection + audit |
| `src/worker/db.ts` | The six composite parent keys are now inline `UNIQUE (id, workspace_id)` |
| `migrations/0001-initial-schema.sql` | Regenerated: **61 statements, 24 tables, 26 named indexes** |
| `scripts/verify-schema.ts` | 41 FKs / 17 composite, 26 named indexes, 6 inline parent keys, 11 CHECK tables; probes |
| `scripts/reorder-dump.ts` | New: turns a wrangler dump into an FK-safe, replayable restore file |
| `scripts/references-e2e.ts` | +16 checks: public-ask error paths, rate limit, security headers |
| `tests/request-body.test.ts` | New: 12 body-validation tests |
| `tests/reorder-dump.test.ts` | New: 6 dump-ordering tests |
| `tests/auth.test.ts` | +1 allow-list grant/revocation test |
| `.github/workflows/db-backup.yml` | Recipient validation, table-count gate, reorder step, checksum verify, fail-closed |
| `BACKUP-AND-RESTORE.md` | Rewritten: tested drill, GitHub setup, honest limitations |
| `CODE-REVIEW.md`, `SCHEMA-CONSTRAINTS.md`, `STAGING-MIGRATION-RESULTS.md`, `PRODUCTION-MIGRATION-CHECKLIST.md`, `PREFLIGHT-*.md`, `PRODUCTION-AUDIT.md` | Updated numbers and findings |

## 2. R-7 — malformed public JSON

`c.req.json()` threw on bad input and the app's `onError` turned that into a 500. The public route now
reads bodies with `readJsonObject`:

| Input | Response |
| --- | --- |
| `{"question":"fees"}` | 200 with a match result, `Cache-Control: no-store` |
| malformed JSON / truncated body | `400 invalid_json` |
| empty or whitespace body | `400 body_required` |
| JSON that is not an object (array, string, number, `null`) | `400 invalid_body` |
| `text/plain`, form or multipart content type | `415 unsupported_content_type` |
| declared or streamed body over 8 KB | `413 payload_too_large` |
| `question` missing or not a string | `400 question_required` |

No stack trace, SQL text, plan name or internal error is returned. `onError` keeps its generic body
for everything else and only special-cases JSON parse errors, so private routes get the same 400
instead of a 500. Tests: 12 in `tests/request-body.test.ts` plus 9 endpoint checks (including a
30-request burst that ends in `429`).

## 3. R-5 and R-6

**R-5 (allow-list grants but never revokes).** Risk: a removed admin keeps `platform.manage`, i.e.
cross-tenant read access and platform user management, until the row is edited by hand. Fixed in
`ensureUser` via `resolvePlatformRole`:

| Allow-list | Wants admin | Existing role | Result |
| --- | --- | --- | --- |
| configured | yes | any | `super_admin` |
| configured | no | `super_admin` | **`none`** (revoked, audited as `platform.admin_revoked`) |
| configured | no | `none`/absent | `none` |
| **empty** | no | `super_admin` | `super_admin` — kept on purpose |

The "empty list keeps existing admins" rule is deliberate: clearing both variables is an easy
misconfiguration and mass-demoting every admin would lock the owner out of `/platform`. To revoke,
remove the specific entry while the list stays configured. Impact: no change for anyone still listed;
a removed admin loses platform pages on their next request, and their workspace roles are unaffected.

**R-6 (a `super_admin` with no membership gets a personal workspace).** Risk assessment: this is
their *own* workspace, they become its `business_admin`, and the provisioning is audited
(`workspace.created`), so there is no cross-tenant exposure. It is required for a platform admin to
try the product and for local development. **Decision: accepted design, no code change.** The
alternative — a separate onboarding queue — adds a flow with no security benefit. It is documented
in `CODE-REVIEW.md` and needs no action before production.

## 4. Backup readiness — and the defect the drill found

Reviewed `.github/workflows/db-backup.yml` and hardened it:

- Validates `AGE_RECIPIENT` starts with `age1` *before* exporting (a typo can no longer silently
  produce a useless artifact), and checks all three configuration values with `::error::`.
- Fails on an empty/truncated dump: non-empty file, at least 24 `CREATE TABLE` statements,
  `test -s` on the ciphertext, `sha256sum -c` on the checksum file.
- Reports a schema-only dump explicitly (`::warning::` + job summary) instead of presenting it as a
  normal data backup.
- Fails if plaintext survives `shred`; uploads only `*.age` and `*.sha256`, with
  `if-no-files-found: error`, 90-day retention, `contents: read` and a `d1-backup` concurrency group.
- Never echoes a secret: only prefixes, sizes and counts are printed.

**Defect found by testing the documented restore:** `wrangler d1 export` interleaves statements in
table-creation order — `INSERT INTO leads` can precede `CREATE TABLE courses`, and every
`CREATE INDEX` comes after the data. Replaying a raw dump into an empty D1 failed with
`no such table: main.courses` / `foreign key mismatch`. A backup that cannot be restored is not a
backup, so this was fixed rather than documented as a limitation:

1. `scripts/reorder-dump.ts` emits all `CREATE TABLE` in dependency order, then indexes, then rows
   in the same order. The workflow runs it before encryption, so artifacts are replayable.
2. The six parent keys moved from standalone `CREATE UNIQUE INDEX` to inline
   `UNIQUE (id, workspace_id)` in `CREATE TABLE`, so the parent key exists the moment the table does.

**Drill result (disposable local D1, 2026-12-08):** export → reorder → import exit 0, restored
`workspaces 2, leads 1, lead_notes 1, counsellors 1, courses 1`, matching the source exactly. Before
the fix the same dump failed. Cross-tenant inserts still fail at the DB layer
(`SQLITE_CONSTRAINT_FOREIGNKEY`) on the regenerated migration.

**Not verified:** the age encrypt/decrypt round trip. The `age` CLI is not installed on this machine
and no key may be created here. The workflow installs it and the drill in `BACKUP-AND-RESTORE.md` §6
step 7 is the proof to run once with your key.

## 5. Verification actually run (all local)

| Check | Result |
| --- | --- |
| `bun test tests` | **60 pass, 0 fail**, 323 assertions, 9 files (was 41) |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0 |
| `bun scripts/verify-schema.ts` | `SCHEMA PREFLIGHT: 0 failure(s)` |
| Fresh disposable D1 migration | 61 statements applied; **24 tables, 26 named indexes, 30 autoindexes** |
| Schema shape | 41 FK constraints (17 composite), 6 inline parent keys, 11 CHECK tables |
| DB cross-tenant probe | contact→foreign company rejected (`SQLITE_CONSTRAINT_FOREIGNKEY`) |
| Export → reorder → import drill | exit 0; all sampled counts match |
| Endpoint + security suite (`scripts/references-e2e.ts`) | **62 pass, 0 fail** (incl. R-7 cases, rate limit, security headers, full cross-tenant matrix) |
| `wrangler deploy --dry-run` | exit 0; 354.57 KiB upload / 81.71 KiB gzip; bindings unchanged |

## 6. Final security review — position

| Area | Verdict |
| --- | --- |
| Authentication | Session resolution server-side; dev identity requires loopback **and** absent auth config; mutations require same-origin; `private, no-store` on private responses |
| Admin bootstrap | Explicit allow-list only, never first-sign-in; now revokes too; audited both ways |
| Workspace isolation | Tenant resolved from membership; platform admin downgraded to read-only and audited; 17 composite FKs back the application predicate |
| Tenant-sensitive queries | All statements filtered by `workspace_id`; join predicates present; new count-query fix |
| Public FAQ / chatbot | Slug shape + enabled + not suspended; approved entries only; strict body validation; per-slug and global rate limits; generic plan-limit error |
| Input validation / errors | Typed, bounded, non-leaking; malformed JSON is 400 everywhere; 500 body is generic |
| Rate limits / headers | 300/min API + 20/min per public slug (per isolate); `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`; HSTS + CSP in production |
| Constraints / migration | 0 preflight failures; one-shot; no destructive SQL; parity with `db.ts` |
| Backup / recovery | Replayable dump, fail-closed workflow, tested import; age round trip pending owner drill; Time Travel is the live safety net |

Known residual risks: per-isolate rate limiting (no WAF on `workers.dev`), in-app JSON backup covers
admissions/FAQ only, no R2 object backup, Time Travel is whole-database, and R-6's admin
self-provisioning is by design.

## 7. Remaining tasks

### 1. Must complete before the production migration

1. Owner approval for the migration stage (`PRODUCTION-MIGRATION-CHECKLIST.md` §0).
2. Confirm the artifact applied is the reviewed `0001` (**61 statements / 24 tables / 26 named
   indexes / 41 FKs / 11 CHECK tables**) — `bun scripts/verify-schema.ts` must print 0 failures.
3. Capture the Time Travel bookmark of the empty production DB before applying.
4. Apply, then verify: 24 tables, 26 named indexes, 58 FK key-columns, 11 CHECK tables, `/api/health`
   `schema: "ready"`.
5. Deploy the Worker (schema-gated; `SCHEMA_AUTO_MIGRATE=false`, `ENVIRONMENT=production`).

### 2. Must complete before the first paying customer

6. Register production auth for the confirmed origin and bootstrap the Super Admin (separate
   approvals); run the sign-in/callback/sign-out and two-account isolation checks on the real origin.
7. Create the private GitHub repository, push, add the two secrets and `AGE_RECIPIENT`, run the
   backup workflow once, and complete the decryption + restore drill (`BACKUP-AND-RESTORE.md` §6).
8. Run the acceptance plan against the real origin (record in `FIRST-CUSTOMER-CHECKLIST.md`).
9. Decide the custom domain; adding it is what makes a WAF rule possible.
10. Confirm the age private key is stored in two places and the Cloudflare token is scoped to D1:Edit.

### 3. Can safely be postponed

11. WAF rules and a Durable-Object rate limiter (R-8) until traffic or a custom domain exists.
12. R2 bucket and object-level backup (uploads currently return `503 storage_missing`).
13. Automated restore verification inside CI (the runner cannot hold the private key by design).
14. Off-GitHub archive (R2 or another bucket) beyond the monthly manual copy.
15. The friendly client copy for `invalid_reference` / `invalid_json` — the API contract is stable,
    the bundled UI already surfaces the message.
16. R-6 onboarding queue for admins, if a stricter model is ever wanted.

## 8. Scope respected

**No production D1 access, no deployment, no auth registration, no secret request/creation/change,
no WhatsApp message, no paid service, no GitHub push, no data deletion.** All databases used were
disposable local D1 files under `.wrangler/` (since removed or git-ignored); the local dev server used
for the endpoint suite was stopped. Verification is endpoint-, SQL- and drill-level; no browser/UI
inspection was performed.
