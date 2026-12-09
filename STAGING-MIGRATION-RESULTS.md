# Production Migration Tested on a Disposable Staging D1

Date: 2026-12-08
Result: **the migration applies cleanly to an empty database, creates the expected catalog, enforces
the constraints, and an export of that database restores into a second empty database.** No
Cloudflare account, production database or production resource was touched.

## What was used

- Fresh local D1 databases created by Wrangler/Miniflare under `.wrangler/` (git-ignored), through
  `wrangler.staging.jsonc` with a placeholder `database_id` that cannot resolve to production.
- `migrations/0001-initial-schema.sql`, regenerated from `src/worker/db.ts` by
  `scripts/prod-schema.ts`: **61 statements** (24 `CREATE TABLE`, 26 named indexes, 11 guarded
  `ALTER`s).
- `scripts/verify-schema.ts` in memory with `PRAGMA foreign_keys = ON`, plus raw-SQL probes and an
  export/restore drill on the staging database.

```bash
bun scripts/prod-schema.ts > migrations/0001-initial-schema.sql
npx wrangler d1 execute leadpilot-staging-db --config wrangler.staging.jsonc --local \
  --persist-to .wrangler/staging --file=migrations/0001-initial-schema.sql -y
```

## Results

| Check | Observed |
| --- | --- |
| Statements applied | exit 0, **61 `"success": true`**, no errors |
| Tables | **24** |
| Named indexes | **26** |
| Inline parent keys | **6** (`UNIQUE (id, workspace_id)`), backed by SQLite auto-indexes (30 autoindexes total) |
| Tables with CHECK constraints | **11** |
| Foreign key key-columns / constraints | **58 rows / 41 constraints** (17 composite) |
| `leads` / `workspaces` columns | 25 / 19 |

The six parent keys are inline in `CREATE TABLE` rather than standalone indexes on purpose: an
exported dump from `wrangler d1 export` writes indexes after the data, and restoring a dump whose
parent key was a separate index failed with `foreign key mismatch` / `no such table` (see the drill).

## Enforcement proven at the database layer

| Probe | Result |
| --- | --- |
| Contact in workspace A with a `company_id` from workspace B | `FOREIGN KEY constraint failed: SQLITE_CONSTRAINT_FOREIGNKEY` (exit 1) |
| Lead in workspace A with a `course_id` from workspace B | rejected the same way |
| Deal with `value = -5` | `CHECK constraint failed: value >= 0: SQLITE_CONSTRAINT_CHECK` (exit 1) |
| Company + contact inside one workspace | accepted |
| Delete a course still referenced by a lead | rejected (`RESTRICT`); accepted after clearing the link, snapshot kept |
| Delete a lead with a note | note removed by `CASCADE` |
| Delete a workspace that still owns rows | accepted; only the other tenant's rows remained |
| Re-apply `0001` | fails at `duplicate column name: approved_at` → still one-shot |

## Export → restore drill (the backup path)

Procedure and full commands: `BACKUP-AND-RESTORE.md` §5.2.

1. Seeded a small tree (`workspaces 2`, a company, a counsellor, a course, a lead and a lead note).
2. `wrangler d1 export` produced a dump, `scripts/reorder-dump.ts` reordered it.
3. Imported the reordered file into a **second empty** local D1: exit 0.
4. Restored counts matched the source exactly: `workspaces 2, leads 1, lead_notes 1, counsellors 1,
   courses 1`.

Before the reorder step and the inline parent keys, the same dump failed with
`no such table: main.courses` (insert before table) and then `foreign key mismatch - "leads"
referencing "courses"`. This was a genuine backup defect, fixed rather than documented away.

## What this proves

1. The migration file is valid for D1/SQLite and applies in one pass to an empty database.
2. The catalog is exactly the documented one: 24 tables, 26 named indexes, 6 inline parent keys,
   41 constraints, 11 CHECK tables.
3. Composite foreign keys reject cross-tenant references at the storage layer, not only in the API.
4. Deletion semantics match the product, and workspace deletion cascades.
5. The backup an owner can actually take is replayable into an empty database.

## What this does not prove

- Remote D1 behaviour, latency and Cloudflare-side limits. The SQL engine is the same, the runtime is
  not.
- age encryption/decryption: the CLI is not installed on this machine and no key was created. The
  owner drill in `BACKUP-AND-RESTORE.md` §6 is the required proof.
- That every legacy local database has been recreated; production starts empty, so there is no data
  migration step.
- `PRAGMA integrity_check` (D1 refuses it with `SQLITE_AUTH`); a platform restriction.

## Operational notes

- **Do not re-run `0001`.** It stops at the first duplicate column (`approved_at`), which is harmless
  but alarming. Verify with the table/index counts instead.
- The migration is safe to apply before or after the Worker deploy; production keeps
  `SCHEMA_AUTO_MIGRATE=false`, so no request can create or alter schema.
