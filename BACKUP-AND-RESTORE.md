# Backup, Encryption, Retention and Restore

Date: 2026-12-08
Status: the workflow is **hardened and locally drill-tested, but not running** — there is no GitHub
repository yet, so nothing is being backed up automatically. Until a private repository with the
secrets below exists, D1 Time Travel is the only recovery mechanism.

## 1. Three layers, three different jobs

| Layer | What it protects | Window | Where it lives | Cost |
| --- | --- | --- | --- | --- |
| D1 Time Travel (always on) | The whole database, any minute | 7 days Free / 30 days Paid | Cloudflare | Included |
| Nightly encrypted SQL export (workflow, not active) | The whole database, off-platform | 90 days of artifacts | GitHub Actions artifacts | Free minutes on a private repo (2,000/month) |
| In-app JSON export (Settings → Download backup) | Admissions + FAQ of one workspace | As long as the owner keeps the file | The owner's machine | Free |

They are not interchangeable. Time Travel is the disaster-recovery path; the JSON file is a
per-business rollback for admissions/FAQ data and is what a customer can self-serve.

## 2. Coverage — what each layer actually contains

24 tables. "SQL export" and "Time Travel" mean the entire row set, including schema.

| Table | In JSON backup | SQL export | Time Travel | Notes |
| --- | --- | --- | --- | --- |
| `courses` | Yes | Yes | Yes | batch timings/notes restored since the R-1 fix |
| `counsellors` | Yes | Yes | Yes | |
| `leads` | Yes | Yes | Yes | all 25 columns incl. `custom_fields`, `wa_consent` |
| `lead_notes` | Yes | Yes | Yes | |
| `followups` | Yes | Yes | Yes | |
| `kb_entries` | Yes | Yes | Yes | pending/approved/archived preserved |
| `wa_templates` | Yes | Yes | Yes | |
| `wa_queue` | Yes | Yes | Yes | status/history preserved, nothing is sent |
| `workspaces` | **No** | Yes | Yes | name, industry, contact details, public FAQ slug, stages, plan, mode |
| `contacts` | **No** | Yes | Yes | |
| `companies` | **No** | Yes | Yes | |
| `deals` | **No** | Yes | Yes | |
| `tasks` | **No** | Yes | Yes | |
| `activities` | **No** | Yes | Yes | |
| `files` | **No** | Yes | Yes | row only — see R2 note |
| `faq_imports` | **No** | Yes | Yes | import history/report |
| `users` | **No** | Yes | Yes | |
| `workspace_members` | **No** | Yes | Yes | |
| `workspace_invites` | **No** | Yes | Yes | |
| `audit_log` | **No** | Yes | Yes | |
| `whatsapp_accounts` | **No** | Yes | Yes | token is ciphertext; not reusable after restore |
| `wa_inbox` | **No** | Yes | Yes | |
| `usage_counters` | **No** | Yes | Yes | |
| `billing_events` | **No** | Yes | Yes | |

### Deliberately excluded, and what that means

1. **CRM records are not in the JSON backup.** A restore from the in-app file replaces enquiries,
   notes, follow-ups, courses, counsellors, WhatsApp drafts/templates and FAQ entries, and leaves
   contacts/companies/deals/tasks/activities/files untouched (the UI copy says this). CRM recovery
   depends on Time Travel or the SQL export.
2. **The workspace profile is not in the JSON backup.** Restoring does not change the business name,
   industry, contact details, public FAQ slug/enabled flag, pipeline stages, plan or mode; the
   current values stay. This is intentional — restoring an old file must not silently repoint a
   public FAQ link or downgrade a plan.
3. **Attachments are not covered at all.** Production currently has **no R2 bucket**, so uploads
   return `503 storage_missing` and no objects exist. When R2 is added, D1 rows will be backed up
   while the objects themselves will need their own export (R2 has no Time Travel).
4. **WhatsApp access tokens are encrypted with `WHATSAPP_TOKEN_KEY`.** A restored row is only
   usable if the same key is still configured; otherwise the account must be reconnected. No token
   appears in any export in plaintext.
5. **A workspace backup cannot seed a different workspace.** Restore requires the file's workspace
   id to match the server-resolved tenant, so the JSON file is a restore, not a migration tool.

## 3. Encryption and key management

- The workflow encrypts with **age** to an asymmetric recipient: the public key (`AGE_RECIPIENT`,
  a repository *variable*) is not sensitive; the private key never leaves the owner's control.
- Generate once, on the owner's machine: `age-keygen -o leadpilot-backup.key`. Store it offline
  (password manager or encrypted disk), never in the repo, never in Actions, never in chat.
- Losing the private key means the artifacts are unrecoverable. That is the point of the design;
  keep a second copy in a different physical place.
- Rotation: generate a new key pair, update `AGE_RECIPIENT`, keep the old private key until the last
  artifact encrypted with it has expired (90 days).
- The GitHub repository must be **private**: a dump contains customer PII, and artifacts of a
  private repository are downloadable only by people with repository read access.
- **What was verified here:** the workflow installs `age` from Ubuntu's package archive, prints
  `age --version`, rejects a recipient that does not start with `age1`, checks that ciphertext is
  non-empty, verifies the SHA-256 file with `sha256sum -c`, and fails if any plaintext file survives
  `shred`. **What was not verified:** an actual encrypt/decrypt round trip, because the `age` CLI is
  not installed on this machine and no age key may be created here. Run §6 step 6 once with your own
  key before relying on the artifacts — that is the only proof that counts.

## 4. Retention

| Copy | Retention | Action |
| --- | --- | --- |
| Time Travel | 7 days (Free) / 30 days (Paid) | nothing to configure; 10 restores per 10 minutes per DB |
| Actions artifacts | `retention-days: 90` in the workflow | GitHub also enforces a repository/organisation maximum (default 90 for private repositories, max 400). If your maximum is below 90 the upload step fails — lower the value to match, never the other way round. Download monthly if you want a longer archive. |
| Owner archive | your policy | keep the last 3 monthly encrypted dumps outside GitHub |
| In-app JSON | owner's choice | recommend a download before any bulk import or reset |

A backup you have never restored is a hypothesis. The drill in §6 is what turns it into a backup.

## 5. Restore procedures

### 5.1 In-app JSON restore (per workspace, admissions/FAQ only)

1. Sign in as a Business Admin of that workspace.
2. Settings → Restore from backup (JSON) → choose a file produced by the same workspace.
3. Type the workspace name exactly to confirm.

Expected: `200 { ok: true, restored: { courses: n, ... } }`, a `workspace.restored` audit entry, and
the CRM half unchanged. Error cases are specific: `backup_workspace_mismatch` (different workspace),
`unsupported_backup_version`, `empty_backup`, `too_many_rows:*`, `backup_too_large`.

Limits: 5,000 rows per table, 1,000 statements in the single restoring batch, one transaction. A
Starter workspace with 300 leads plus notes and follow-ups fits; a Scale workspace with tens of
thousands of rows does not. For large workspaces use the SQL export or Time Travel.

Constraint compatibility (verified under the composite foreign keys): the restore deletes children
before parents and inserts parents before children in one batch. A value a CHECK constraint would
reject is clamped instead of failing the batch: hue to `0..359`, negative money/counters to `0`, an
unknown FAQ status to `pending` (never `approved`), an unknown entry source to `manual`. Because the
batch is transactional, a failure leaves the workspace exactly as it was — never half-restored.

### 5.2 SQL export restore (whole database)

**The raw wrangler dump is not replayable.** `wrangler d1 export` writes statements in table-creation
order: an `INSERT INTO leads` can appear before `CREATE TABLE courses`, and `CREATE INDEX` always
comes after the data. SQLite then fails with `no such table` or `foreign key mismatch`. The workflow
therefore runs `scripts/reorder-dump.ts` before encrypting, and the artifact it uploads is already
replayable. If you are restoring an older raw dump, reorder it first:
`npm run backup:reorder -- dump.sql dump.restore.sql`.

Drill that was actually run on disposable local D1s (2026-12-08):

```bash
# 1. Reorder a raw dump (skip if the artifact name ends in .restore.sql.age)
npm run backup:reorder -- leadpilot-20260101T021500Z.sql leadpilot-20260101T021500Z.restore.sql

# 2. Import into an empty, disposable local D1
npx wrangler d1 execute leadpilot-staging-db --config wrangler.staging.jsonc --local \
  --persist-to .wrangler/drill --file=leadpilot-20260101T021500Z.restore.sql -y

# 3. Compare row counts with the source
npx wrangler d1 execute leadpilot-staging-db --config wrangler.staging.jsonc --local \
  --persist-to .wrangler/drill \
  --command "SELECT (SELECT count(*) FROM leads) AS leads, (SELECT count(*) FROM lead_notes) AS notes, (SELECT count(*) FROM courses) AS courses" -y
```

Observed on 2026-12-08: import exit 0, and the restored database matched the source exactly
(`workspaces 2, leads 1, lead_notes 1, counsellors 1, courses 1`). Before adding the reorder step the
same dump failed with `no such table: main.courses`.

For production, the safe sequence is: create a **new** D1 database, import the reordered dump into it,
run the count/health checks, then point `wrangler.prod.jsonc` at the new `database_id` and deploy.
Keep the old database until the new one is verified. Never import a dump over a live database that
still has rows — primary keys collide.

> `wrangler d1 export` (4.171) has no `--persist-to` flag, so it always exports the database under
> `<cwd>/.wrangler/state`. To export a staging database that lives in `--persist-to .wrangler/staging`,
> copy `.wrangler/staging` to `<temp>/.wrangler/state`, point `--cwd` at `<temp>` with a
> d1-only config file, and pass an **absolute** `--config` path. That is how the drill above was run.

### 5.3 Time Travel (point-in-time, whole database)

```bash
# Read the bookmark for a moment in time (7 days on Free, 30 on Paid)
npx wrangler d1 time-travel info leadpilot-prod-db --config wrangler.prod.jsonc \
  --timestamp 2026-12-07T02:00:00Z --json

# Restore to that timestamp (10 restores per 10 minutes per database)
npx wrangler d1 time-travel restore leadpilot-prod-db --config wrangler.prod.jsonc \
  --timestamp 2026-12-07T02:00:00Z
```

Time Travel restores the **whole** database, including other workspaces. It is the correct tool for
a bad deploy, a mistaken `DELETE`, or a failed migration — not for restoring one customer's data.

## 6. Backups on GitHub: setup and verification

Do these in order. Nothing here is done for you, and no secret is ever shared in chat.

1. **Create the private repository.** GitHub → New repository → name `leadpilot` (or your choice) →
   **Private** → do not initialise with a README (the project already has files).
2. **Push the project.**
   ```bash
   git init                      # if this folder is not a repository yet
   git add -A
   git commit -m "LeadPilot"
   git branch -M main
   git remote add origin git@github.com:<you>/leadpilot.git
   git push -u origin main
   ```
   Confirm `.env`, `.dev.vars` and `.wrangler/` are **not** pushed (the repo's `.gitignore` covers
   them; `git status` should be clean of secrets).
3. **Create the age key** (on your machine, not in the repo):
   ```bash
   age-keygen -o leadpilot-backup.key     # prints "Public key: age1..."
   ```
   Store `leadpilot-backup.key` offline (password manager + one offline copy). Note the `age1...`
   public key; it is safe to share with the workflow.
4. **Add the repository secret and variable.** Settings → Secrets and variables → Actions:
   - Secret `CLOUDFLARE_API_TOKEN` — a scoped token with **D1:Edit** on this account only.
   - Secret `CLOUDFLARE_ACCOUNT_ID` — from `npx wrangler whoami`.
   - Variable `AGE_RECIPIENT` — the `age1...` public key from step 3.
   Never put the age private key in GitHub, and never paste any of these values into chat.
5. **Enable the workflow.** Actions tab → enable workflows. Then run it once by hand:
   Actions → "D1 encrypted backup" → Run workflow. The schedule (`02:15 UTC` daily) starts on its own.
6. **Verify the run.**
   - The job must be green and print `Configuration present`, a table count (≥ 24), and
     `ciphertext_bytes=…`.
   - If it prints `export contains no rows (schema-only)`, the database exists but has no data —
     expected before the first customer, not a data backup.
   - Download the artifact and check it contains only `*.age` and `*.age.sha256`.
7. **Verify decryption and a restore** (the step that proves the backup):
   ```bash
   age --decrypt -i leadpilot-backup.key leadpilot-20260101T021500Z.sql.age \
     > leadpilot-20260101T021500Z.restore.sql
   sha256sum leadpilot-20260101T021500Z.sql.age   # compare with the .sha256 file
   npx wrangler d1 execute leadpilot-staging-db --config wrangler.staging.jsonc --local \
     --persist-to .wrangler/drill --file=leadpilot-20260101T021500Z.restore.sql -y
   ```
   Then compare counts as in §5.2. Record the date, artifact size and counts in
   `FIRST-CUSTOMER-CHECKLIST.md`.
8. **Reduce blast radius.** The token can read the whole database; store it only in GitHub secrets,
   rotate it after any laptop compromise, and keep the private repo's collaborator list at one.

## 7. Known gaps

- No automated restore verification: the workflow proves the dump is non-empty and replayable in
  shape, but only a restore (step 7) proves the data. Do it monthly.
- `age` encrypt/decrypt was not executed on this machine (no CLI, no key created here); the CI step
  installs and runs it, and your step 7 is the real check.
- Artifacts expire at 90 days; there is no off-GitHub store until R2 or another bucket exists.
- JSON restore is admissions/FAQ only and capped (see §5.1).
- R2 objects, once a bucket exists, are outside all three layers.
- Time Travel is whole-database, so a single-workspace restore from it affects every customer.
- The workflow needs the Worker code checked out, so it runs against the schema of the commit that
  triggered it — tag or note releases if you ever need to reproduce an old artifact.
