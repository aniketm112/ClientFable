# Scheduled backups, retention and alerting

Status: strategy prepared, **nothing scheduled or activated**. No paid service is required for
this plan. Nothing here touches production until the owner runs it.

## 1. What already protects data

- **D1 Time Travel** is always on. Workers **Free: 7 days**; Workers **Paid ($5/month): 30
  days**. Restores and history have no extra D1 charge. It restores the **whole database**,
  not one tenant.
- The app can export one workspace as JSON from Settings (admissions/FAQ data only) and
  restore it with a typed confirmation.
- `wrangler d1 export` can produce a full SQL dump on demand.

## 2. Recommended schedule (first customer)

| Layer | Frequency | Retention | Cost |
| --- | --- | --- | --- |
| D1 Time Travel | continuous | 7 days free / 30 days paid | included |
| Encrypted full SQL export | daily 02:00 IST | 30 days | ₹0 on GitHub Free |
| Monthly archive | 1st of month | 12 months, access-controlled | ₹0–small storage |
| App workspace JSON | before any restore/reset and monthly | 12 months | ₹0 |
| Restore drill | quarterly | record outcome | ₹0 |

RPO: 24 hours with daily exports (7 days with Time Travel alone). RTO: 2–4 hours.

## 3. Daily export via GitHub Actions (private repository)

Secrets to create in GitHub (never in the repo): `CLOUDFLARE_API_TOKEN` (D1 Read + Workers
Scripts Read for the account), `CLOUDFLARE_ACCOUNT_ID`, `BACKUP_PASSPHRASE`.
Workflow outline:

```yaml
name: d1-backup
on:
  schedule: [{ cron: '30 20 * * *' }] # 02:00 IST
  workflow_dispatch:
jobs:
  export:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - name: Export D1
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: |
          mkdir -p backups
          npx wrangler d1 export leadpilot-prod-db --config wrangler.prod.jsonc \
            --remote --output=backups/leadpilot-$(date -u +%F).sql -y
      - name: Encrypt
        env: { BACKUP_PASSPHRASE: '${{ secrets.BACKUP_PASSPHRASE }}' }
        run: |
          openssl enc -aes-256-cbc -pbkdf2 -salt \
            -in backups/leadpilot-$(date -u +%F).sql \
            -out backups/leadpilot-$(date -u +%F).sql.enc \
            -pass env:BACKUP_PASSPHRASE
          rm backups/*.sql
      - uses: actions/upload-artifact@v4
        with:
          name: d1-backup-${{ github.run_id }}
          path: backups/*.enc
          retention-days: 30
```

Cost: GitHub Free includes 2,000 Actions minutes/month for private repositories; this job is
well under that. Artifact storage is included within plan limits. Do not make the repository
public: the encrypted dump still contains customer PII.

Verify the passphrase is stored only in the GitHub secret; losing it makes archives
unreadable. Keep a copy in the owner's password manager.

## 4. Restore from an encrypted export

1. Download the artifact, decrypt locally:
   `openssl enc -d -aes-256-cbc -pbkdf2 -in backup.sql.enc -out backup.sql -pass env:BACKUP_PASSPHRASE`
2. Restore to a **new disposable D1** first:
   `npx wrangler d1 create leadpilot-restore-test`, then
   `npx wrangler d1 execute leadpilot-restore-test --remote --file=backup.sql`.
3. Verify table count (24), sample tenants, row counts, and `/api/health` against a preview
   deployment if needed.
4. Only with owner approval, import into production or use Time Travel. Never test a restore
   directly on production.

## 5. Alerting (free)

| Signal | Tool | Action |
| --- | --- | --- |
| Site/API down or DB missing | UptimeRobot / Better Stack free HTTP monitor every 5 min on `https://<origin>/api/health`, keyword `"ok":true` | Email/Telegram/Slack alert |
| Worker exceptions | Cloudflare dashboard → Workers → `leadpilot-prod` → Logs; enable Notifications for Worker errors if available on the plan | Email |
| Backup job failed | GitHub Actions failure notification | Email |
| Quota/limit approach | Billing page per workspace; Cloudflare usage dashboard weekly | Manual review |
| Auth failures spike | Cloudflare logs / 5xx alert | Investigate |

Cloudflare Notifications and GitHub failure emails are free. UptimeRobot free is typically
5-minute checks and limited monitors; confirm current terms. No paid plan is activated by
this document.

## 6. Open gaps

- No off-account copy is automatic until the workflow is installed.
- Free-plan Time Travel is only 7 days; a paid Workers plan raises it to 30.
- Backups include all tenants in one dump; per-tenant restore uses the app JSON path.
- Files in R2 (if later enabled) need a separate backup; no R2 bucket exists today.
