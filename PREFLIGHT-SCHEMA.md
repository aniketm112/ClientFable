# Production schema catalog (generated)

Generated from `migrations/0001-initial-schema.sql`, applied to a new in-memory database. Do not edit by hand.

> **Superseded for the FK/constraint columns below.** This catalog was generated before the approved
> Option B constraint work. The migration now has **26 named indexes plus 6 inline `UNIQUE`
> parent keys, 41 foreign key constraints (17
> composite) and CHECK constraints on 11 tables**; the FK column here still reads 0. Table names and
> column counts are unchanged. Use `SCHEMA-CONSTRAINTS.md` and `STAGING-MIGRATION-RESULTS.md` for the
> current catalog, and `bun scripts/verify-schema.ts` to check a file before applying it.

## Tables

| Table | Columns | PK | FKs |
| --- | --- | --- | --- |
| activities | 8 | id | 0 |
| audit_log | 8 | id | 0 |
| billing_events | 7 | id | 0 |
| companies | 10 | id | 0 |
| contacts | 14 | id | 0 |
| counsellors | 10 | id | 0 |
| courses | 9 | id | 0 |
| deals | 11 | id | 0 |
| faq_imports | 10 | id | 0 |
| files | 10 | id | 0 |
| followups | 9 | id | 0 |
| kb_entries | 11 | id | 0 |
| lead_notes | 7 | id | 0 |
| leads | 25 | id | 0 |
| tasks | 8 | id | 0 |
| usage_counters | 5 | workspace_id, metric, period | 0 |
| users | 9 | sub | 0 |
| wa_inbox | 7 | id | 0 |
| wa_queue | 11 | id | 0 |
| wa_templates | 6 | id | 0 |
| whatsapp_accounts | 11 | workspace_id | 0 |
| workspace_invites | 8 | id | 0 |
| workspace_members | 7 | workspace_id, user_sub | 0 |
| workspaces | 19 | workspace_id | 0 |

**Totals (Stage 4):** 24 tables, 26 named indexes + 6 inline parent keys, 41 foreign keys (17 composite), 0 views, 0 triggers.
The per-table FK column above was generated before the constraint work and still reads 0; see
`SCHEMA-CONSTRAINTS.md` for the current relationships.

## Indexes

| Index | Table | Unique |
| --- | --- | --- |
| activities_contact | activities | no |
| activities_deal | activities | no |
| activities_owner | activities | no |
| audit_log_actor | audit_log | no |
| audit_log_workspace | audit_log | no |
| billing_events_workspace | billing_events | no |
| companies_owner | companies | no |
| contacts_company | contacts | no |
| contacts_owner | contacts | no |
| counsellors_owner | counsellors | no |
| courses_owner | courses | no |
| deals_owner | deals | no |
| faq_imports_workspace | faq_imports | no |
| files_owner | files | no |
| followups_owner | followups | no |
| lead_notes_lead | lead_notes | no |
| leads_counsellor | leads | no |
| leads_owner | leads | no |
| leads_stage | leads | no |
| tasks_owner | tasks | no |
| users_email | users | no |
| wa_inbox_message | wa_inbox | yes (partial) |
| whatsapp_accounts_phone | whatsapp_accounts | no |
| workspace_invites_email | workspace_invites | no |
| workspace_invites_pending | workspace_invites | yes (partial) |
| workspace_members_user | workspace_members | no |

## Constraint notes

- Composite primary keys: `workspace_members(workspace_id, user_sub)`, `usage_counters(workspace_id, metric, period)`.
- Partial unique indexes: one pending invite per workspace+email; one WhatsApp inbox row per workspace+message.
- No foreign keys or CHECK constraints are declared; tenant ownership and referential integrity are enforced in server code, which is why cross-tenant checks are tested separately.
- All tenant tables carry `workspace_id TEXT NOT NULL`; timestamps are epoch milliseconds in INTEGER columns.
