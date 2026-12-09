# Recovery and rollback runbook

Applies to the direct Cloudflare Worker + D1 deployment. Nothing here is executed
automatically. Destructive steps require owner approval.

## Recovery targets (proposed)

- RPO: 24 hours (D1 Time Travel provides point-in-time restore; export a JSON backup daily
  once a customer is live).
- RTO: 2 hours for a failed deploy; 4 hours for data restore with owner verification.

## A. Application backup (per workspace)

1. Sign in as Business Admin → Settings → Data & backups → **Backup**.
2. Store the JSON outside the repository, access-controlled. It contains personal data.
3. Verify the file has `version: 1`, `workspace.id`, and expected record counts.

Restore:
1. Settings → **Restore**, choose the file, type the exact workspace name.
2. The server rejects backups from another workspace and restores in one D1 batch.
3. Verify leads, notes, follow-ups, courses, counsellors and FAQs; public FAQ answers.
4. CRM contacts/companies/deals/tasks/files are not in this backup and are not replaced.

Limits: one table ≤ 5,000 rows and the whole restore ≤ 1,000 statements.

## B. D1 point-in-time recovery (primary database recovery)

Cloudflare D1 Time Travel retains **7 days on Workers Free** and **30 days on Workers Paid**
(verified with the installed Wrangler help and Cloudflare's Time Travel documentation). Use the
dashboard (D1 → database → Time Travel) or, after checking `npx wrangler d1 time-travel
--help` for the installed version:

```
npx wrangler d1 time-travel info leadpilot-prod-db
npx wrangler d1 time-travel restore leadpilot-prod-db --timestamp=<ISO-8601>
```

Before restoring: export current data, record the incident time, and get owner approval.
A time-travel restore replaces database state for the whole database, so all tenants are
affected. Verify health and a sample workspace afterwards.

## C. Schema migration

Never run application requests to migrate production. Apply the reviewed file deliberately:

```
npx wrangler d1 execute leadpilot-prod-db --remote --file=migrations/0001-initial-schema.sql
```

This file is for a **new empty** database. For later releases, generate a new additive
migration and review it; do not re-run the initial file (duplicate-column errors).

## D. Failed deployment rollback

1. Cloudflare dashboard → Workers & Pages → `leadpilot-prod` → Deployments.
2. Roll back to the last known-good version; D1 data is not reverted by a code rollback.
3. Confirm `/api/health` returns 200 with `schema: ready`, `migrations: locked`.
4. Test sign-in and one read/write in a test workspace.
5. If schema and code are incompatible, restore the D1 bookmark that matches the old code
   (owner approval required).

## E. Incident checklist

- [ ] Stop the bleeding: disable sending flags / roll back deploy.
- [ ] Preserve evidence: export logs, audit log, affected workspace ids; do not paste secrets.
- [ ] Scope: which tenants, which tables, time window.
- [ ] Communicate with the owner; do not contact customers without authorisation.
- [ ] Restore to a **new** D1 if possible, verify, then switch the binding.
- [ ] Post-incident: root cause, corrective action, update this runbook.

## F. Not yet automated

No scheduled D1 exports, no alerting on failed backups, no off-account backup copy. Add these
before taking payments or onboarding multiple paying customers.
