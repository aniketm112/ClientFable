# Production Migration Checklist

Date: 2026-12-07
Status: **not executed.** Every command below is for the owner (or the owner's explicit approval) to
run. Nothing in this document touches production until you say so.

Target: `leadpilot-prod-db` (`32a89c9b-3dc1-4cab-9640-7f2389295100`), Worker `leadpilot-prod`,
file `migrations/0001-initial-schema.sql` (61 statements: 24 tables, 26 named indexes, 41 foreign key
constraints — 17 composite — 6 inline `UNIQUE (id, workspace_id)` parent keys, 11 tables with CHECK
constraints, 11 guarded ALTERs).

## 0. Gate — do not proceed unless all are true

- [ ] Written approval for this stage (date/time, owner initials) is recorded.
- [ ] You are signed in to the correct Cloudflare account (`npx wrangler whoami` matches the account
      that owns `leadpilot-prod-db`).
- [x] `SCHEMA-CONSTRAINTS.md` **option B is implemented**: the migration was regenerated with the
      corrected constraints and re-verified on a fresh disposable D1 (`STAGING-MIGRATION-RESULTS.md`).
- [ ] The artifact you apply is that reviewed file (same timestamp/hash as the reviewed copy).
- [ ] You accept that `workers.dev` is the acceptance origin, or a custom domain is registered
      instead (the origin only affects auth, not the migration).
- [ ] No customer traffic exists; you have a 30-minute window.
- [ ] You have a terminal where you can run commands, and a note file for captured output.

## 1. Pre-flight (read-only)

```bash
npx wrangler whoami
npx wrangler d1 list
```

Expected: your account email/name, and a row `leadpilot-prod-db | 32a89c9b-3dc1-4cab-9640-7f2389295100`.
If the id differs, **stop** — the config points at the wrong database.

Capture a recovery point (Time Travel is always on; this records the bookmark of the empty DB):

```bash
npx wrangler d1 time-travel info leadpilot-prod-db --config wrangler.prod.jsonc --json
```

Expected: JSON containing a `bookmark`. Save it in the launch log. (Older Wrangler builds may ask for
`--timestamp`; add one if prompted.)

Confirm the database is empty:

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT count(*) AS user_tables FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'" -y
```

Expected: `"user_tables": 0`. If it is not 0, **stop**: this file is for a new database only.

Confirm the artifact you are about to apply is the reviewed one:

```bash
bun scripts/verify-schema.ts
```

Expected: `SCHEMA PREFLIGHT: 0 failure(s)` (61 statements, 24 tables, 26 named indexes, 41
constraints / 17 composite, 6 inline parent keys, 11 CHECK tables, no destructive SQL). If it fails,
stop — `src/worker/db.ts` and the migration file disagree.

Optional deploy rehearsal (no network write):

```bash
npm run build
npx wrangler deploy --config wrangler.prod.jsonc --dry-run --outdir .wrangler/prod-dryrun
```

Expected: build success, `Total Upload: ~352 KiB / gzip ~81 KiB`, bindings list showing `env.DB (leadpilot-prod-db)`,
`env.ASSETS`, `ENVIRONMENT="production"`, `SCHEMA_AUTO_MIGRATE="false"`, then `--dry-run: exiting now.`

## 2. Deploy the Worker first (schema-gated)

Deploying before the migration is safe: `ENVIRONMENT=production` + `SCHEMA_AUTO_MIGRATE=false` means
no request can create schema, and `/api/health` reports the missing schema.

```bash
npm run build
npx wrangler deploy --config wrangler.prod.jsonc
```

Expected: `Deployed leadpilot-prod` and a `https://leadpilot-prod.<subdomain>.workers.dev` URL. Write
the URL down — it is the auth origin.

```bash
curl -s https://<origin>/api/health
```

Expected **before** the migration:

```json
{"ok":false,"database":true,"schema":"missing","migrations":"locked","auth":"off"}
```

HTTP 503. `auth:"off"` is expected if the auth variables are not set yet.

## 3. Apply the schema

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --file=migrations/0001-initial-schema.sql -y
```

Expected: exit 0, a JSON array of statement results, every entry `"success": true`, and no `ERROR`
line. The run takes seconds on an empty database.

**If it fails:** stop. Record the first error verbatim.
- `duplicate column name: …` → the file was already applied; do **not** re-run. Verify counts (§4).
- An auth/authorisation error (`7403`, `not authorized`) → the command was run against the wrong
  account or without `--remote`; nothing changed.
- Any other SQL error → capture the statement number, do not retry blindly, and use §7 rollback.

## 4. Verify the result (read-only)

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT count(*) AS tables FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'" -y
```
Expected: `24`.

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT count(*) AS indexes FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'" -y
```
Expected: `26` named indexes. The six composite parent keys are inline `UNIQUE` constraints, so
SQLite backs them with `sqlite_autoindex_*` entries — check them with the query below rather than by
index count.

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT (SELECT count(*) FROM pragma_table_info('leads')) AS lead_cols, (SELECT count(*) FROM pragma_table_info('workspaces')) AS workspace_cols" -y
```
Expected: `lead_cols: 25`, `workspace_cols: 19`.

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT sum((SELECT count(*) FROM pragma_foreign_key_list(m.name))) AS fk_columns FROM sqlite_master m WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%'" -y
```
Expected: `58` key columns = **41 foreign key constraints** (composite keys list one row per column).

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT t.name AS table_name, (SELECT il.name FROM pragma_index_list(t.name) il WHERE il.\"unique\" = 1 AND (SELECT count(*) FROM pragma_index_info(il.name)) = 2) AS parent_key FROM sqlite_master t WHERE t.type='table' AND t.name IN ('companies','contacts','deals','leads','counsellors','courses')" -y
```
Expected: six rows, each with an `sqlite_autoindex_*` parent key. A `null` means a composite foreign
key has no unique parent key and inserts referencing it will fail.

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT count(*) AS check_tables FROM sqlite_master WHERE type='table' AND sql LIKE '%CHECK%'" -y
```
Expected: `11`. If any of these counts differ from `STAGING-MIGRATION-RESULTS.md`, stop and compare
the file you applied with the reviewed one.

```bash
curl -s https://<origin>/api/health
```
Expected now:

```json
{"ok":true,"database":true,"schema":"ready","migrations":"locked","auth":"off"}
```

HTTP 200. If `schema` is still `missing`, the Worker is pointed at a different database — stop and
compare `database_id` in `wrangler.prod.jsonc`.

## 5. Auth and Super Admin (separate steps, separate approvals)

Only after §4 is green:

1. Follow `PRODUCTION-AUTH-SETUP.md` §3–§5: register the production client, add
   `FREEBUFF_CLIENT_ID` / `FREEBUFF_ISSUER` / `APP_ORIGIN`, redeploy, verify `auth:"freebuff"`.
2. Follow `SUPER-ADMIN-BOOTSTRAP.md`: `wrangler secret put PLATFORM_ADMIN_EMAILS`, sign in with the
   verified address, confirm `platformRole: "super_admin"` and the audit entry.

Do not set the WhatsApp secrets yet. Sending is disabled by default and no Meta app exists; the
webhook routes correctly answer `503` until configured.

## 6. Post-migration smoke test (optional, writes test rows)

Only if you want a real write-path check. It creates one workspace and one lead, then removes them:

```bash
# 1) create
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "INSERT INTO workspaces (workspace_id, name, industry, status, plan, mode, created_at, updated_at) VALUES ('ws-smoke','Smoke Test','education','active','starter','real',strftime('%s','now')*1000,strftime('%s','now')*1000)" -y

# 2) read back
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT name, mode, plan_status FROM workspaces WHERE workspace_id='ws-smoke'" -y
# expected: Smoke Test | real | active

# 3) remove
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "DELETE FROM workspaces WHERE workspace_id='ws-smoke'" -y
```

Do not leave this row behind: an orphan workspace appears in `/platform`.

## 7. Rollback

| Situation | Action |
| --- | --- |
| Migration failed, DB still empty | Time Travel restore to the bookmark from §1: `npx wrangler d1 time-travel restore leadpilot-prod-db --config wrangler.prod.jsonc --bookmark <bookmark>` (10 restores / 10 min limit) |
| Migration half-applied | Same restore; the file is idempotent, so re-applying after a fix is safe only once the DB is empty again |
| Deploy broken, DB fine | `npx wrangler rollback --config wrangler.prod.jsonc` (previous version) or redeploy the last good build; the database is untouched because requests never migrate |
| Wrong database was migrated | Stop all deploys, capture evidence, use that database's Time Travel; do not "fix" by editing data by hand |
| Need a fresh start while empty | Delete and recreate the D1 database — note it gets a **new id**, so update `wrangler.prod.jsonc` and redeploy |

## 8. Never

- Never run `0001` twice; it fails on the first duplicate column.
- Never set `SCHEMA_AUTO_MIGRATE=true` in production, even temporarily.
- Never run the migration with `--local` against the production name and assume it reached Cloudflare
  (it did not).
- Never seed demo data in a real workspace; `/workspace/demo` refuses a non-empty workspace, by design.
- Never run `wrangler d1 execute` with `--file` pointing at an unreviewed file.
- Never paste secret values into the terminal history, a commit, or chat.

## 9. Launch log (fill in)

| Step | Command run | Timestamp | Output/result | By |
| --- | --- | --- | --- | --- |
| whoami / d1 list | | | | |
| bookmark | | | | |
| empty check (0 tables) | | | | |
| verify-schema (0 failures) | | | | |
| dry-run | | | | |
| deploy | | | | |
| health before (503) | | | | |
| migrate | | | | |
| tables 24 / indexes 26 / cols 25+19 | | | | |
| health after (200) | | | | |
| auth registered | | | | |
| super admin verified | | | | |
