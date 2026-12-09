# GitHub Setup on Windows

Date: 2026-12-08
Scope: create a **private** repository, push this project, configure the nightly encrypted backup,
and prove a restore. Nothing here is automated from the agent side: you run these commands yourself,
and no secret is shared with anyone.

The repository must stay private: a D1 dump contains customer PII, and Actions artifacts are readable
by anyone with repository read access.

---

## 0. Prerequisites (check once)

Open **PowerShell** in the project folder (`D:\LeadPilot`).

```powershell
git --version
node --version        # 20 or 22
npm --version         # 10+ — this project installs with npm (package-lock.json)
bun --version         # only for the test suite and the TypeScript scripts
npx wrangler --version
```

If `git` is missing: `winget install --id Git.Git -e`. If Bun is missing: `powershell -c "irm bun.sh/install.ps1 | iex"`
(needed for `npm test` and `scripts/*.ts`). `gh` (GitHub CLI) is optional but makes steps 2, 4 and 7
shorter: `winget install --id GitHub.cli -e`.

**Dependencies are installed with npm**, using the committed `package-lock.json`:

```powershell
npm ci
```

There is no `bun.lock`; do not run `bun install` (it would create one and resolve outside the
lockfile). Bun is a *runtime* for tests and scripts only, always invoked through npm
(`npm test`, `npm run verify:schema`, `npm run backup:reorder`).

---

## 1. Confirm nothing sensitive will be committed

```powershell
git status --short
```

`.gitignore` already excludes `node_modules`, `dist`, `.wrangler`, `.dev.vars`, `.dev.vars.*`
(except the `.example`), `.DS_Store` and `*.log`. `.env` is **not** used by this project, and no
`.env` file should exist in the folder.

```powershell
Test-Path .env, .dev.vars, .wrangler, node_modules
```

Expected: `.env` and `.dev.vars` are `False` in the copy you push; `.wrangler`/`node_modules` may be
`True` locally but are ignored. **Never** force-add them (`git add -f`) and never paste a token into
a tracked file.

`.dev.vars.example` is a template with placeholders and is safe to commit.

---

## 2. Create the private repository

**With the web UI:** github.com → New repository → name `leadpilot` → **Private** → do not add a
README, `.gitignore` or licence (the project already has them) → Create.

**Or with `gh`:**

```powershell
gh auth login
gh repo create leadpilot --private --source . --remote origin
```

---

## 3. Push the project

```powershell
git init
git add -A
git commit -m "LeadPilot: production-ready baseline"
git branch -M main
# only if you created the repository in the web UI:
git remote add origin https://github.com/<your-account>/leadpilot.git
git push -u origin main
```

Check on GitHub that `src/`, `migrations/`, `tests/`, `scripts/`, `.github/workflows/db-backup.yml`
and the `.md` documents are present, and that `.wrangler/`, `node_modules/` and `.dev.vars` are not.

---

## 4. Add the backup secrets and variable

Settings → Secrets and variables → Actions.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `CLOUDFLARE_API_TOKEN` | a token scoped to **D1:Edit** on your account only |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | from `npx wrangler whoami` |
| Variable | `AGE_RECIPIENT` | the `age1…` **public** key from step 5 |

With `gh` (it will prompt, so the value is not in your shell history):

```powershell
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID
gh variable set AGE_RECIPIENT
```

Create the token at Cloudflare → My Profile → API Tokens → Create Token → Custom token → permission
**D1 : Edit**, account resources limited to your account. Do not use the Global API Key.

---

## 5. Create the age key on Windows

Install `age` (either option):

```powershell
winget search age            # install the FiloSottile/age package it lists, e.g.
winget install --id FiloSottile.age -e
# or, with Scoop:
scoop install age
```

Generate the key **once**, outside the repository:

```powershell
age-keygen -o "$env:USERPROFILE\leadpilot-backup.key"
```

It prints `Public key: age1…`. Put that public key in the `AGE_RECIPIENT` variable (step 4). Keep
`leadpilot-backup.key` in a password manager **and** one offline copy. Losing it makes every artifact
unrecoverable; anyone holding it can read every backup.

---

## 6. Enable and run the workflow

Actions tab → enable workflows if prompted. Then either wait for the daily `02:15 UTC` run or start one:

```powershell
gh workflow run "D1 encrypted backup"
gh run list --workflow "D1 encrypted backup" --limit 3
gh run watch
```

A successful run prints:

- `Configuration present (recipient prefix age1…)` — never the values;
- `tables=24 rows_with_data=N bytes=…` in the job summary;
- `ciphertext_bytes=…`.

`export contains no rows (schema-only)` is a **warning**, not a data backup: expected while the
database has no rows. A red run means nothing was stored — read the failing step, do not ignore it.

---

## 7. Verify the artifact and prove a restore

```powershell
gh run download -n d1-backup-<STAMP> -D .\backup-check
Get-ChildItem .\backup-check              # expect only *.age and *.age.sha256
Get-FileHash .\backup-check\*.age -Algorithm SHA256
```

Compare the hash with the `.sha256` file, then decrypt and load it into a **disposable local** D1
(never production):

```powershell
age --decrypt -i "$env:USERPROFILE\leadpilot-backup.key" `
  .\backup-check\leadpilot-<STAMP>.sql.age > .\backup-check\restore.sql

npx wrangler d1 execute leadpilot-staging-db --config wrangler.staging.jsonc --local `
  --persist-to .wrangler/drill --file=.\backup-check\restore.sql -y

npx wrangler d1 execute leadpilot-staging-db --config wrangler.staging.jsonc --local `
  --persist-to .wrangler/drill --command "SELECT (SELECT count(*) FROM leads) AS leads, (SELECT count(*) FROM lead_notes) AS notes, (SELECT count(*) FROM courses) AS courses" -y
```

The uploaded artifact is already reordered for replay (the workflow runs `scripts/reorder-dump.ts`).
If you restore an **older raw dump**, reorder it first:
`bun scripts/reorder-dump.ts dump.sql dump.restore.sql`.

Record the date, size and counts in `FIRST-CUSTOMER-CHECKLIST.md`.

---

## 8. Routine security

- Keep the repository private and the collaborator list short.
- Rotate `CLOUDFLARE_API_TOKEN` if a laptop is lost or a token is ever pasted somewhere.
- Rotate the age key by generating a new pair, updating `AGE_RECIPIENT`, and keeping the old private
  key until the last artifact it encrypted has expired (90 days).
- GitHub also caps artifact retention per repository/organisation (default 90 days, max 400). If your
  maximum is below the workflow's `retention-days: 90`, the upload step fails — lower the value.

## 9. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `AGE_RECIPIENT variable is missing` | Add the repository **variable** (not a secret). |
| `AGE_RECIPIENT must be a public age recipient (age1…)` | You pasted the private key or a path. Set the public key. |
| `export contains N tables, expected at least 24` | The dump is truncated or the database is not migrated. Treat as a failed backup; check D1 and the token scope. |
| `Authentication error` / `not authorized` | Token lacks **D1:Edit** or is scoped to another account; confirm `CLOUDFLARE_ACCOUNT_ID`. |
| Upload fails on `retention-days` | Repository maximum retention is below 90; lower it in the workflow. |
| `no such table` or `foreign key mismatch` on restore | You imported a raw (un-reordered) dump. Run `bun scripts/reorder-dump.ts` first. |
| `age: command not found` locally | Install age (step 5); the workflow installs it on the runner itself. |
