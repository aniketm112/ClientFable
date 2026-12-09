# Foreign Keys and CHECK Constraints — Design and Implementation

Date: 2026-12-07
Status: **implemented** in `src/worker/db.ts` and `migrations/0001-initial-schema.sql` (local only).
Production D1 was not touched.

This document previously proposed composite foreign keys with `ON DELETE SET NULL` and recommended
Option A. Both were wrong, and this version records the corrected design and decision.

## What changed from the first draft

1. **`SET NULL` cannot be used on a composite key.** SQLite applies the delete action to every
   column of the child key, so `(company_id, workspace_id) … SET NULL` would also try to null
   `workspace_id`, which is `NOT NULL`; the parent delete would fail. All composite references
   therefore use `RESTRICT` (or `CASCADE` for owned children), and the application clears optional
   links **before** deleting the parent.
2. **Every cross-record reference is now composite** `(id, workspace_id)`, including leads' counsellor
   and course links. The alternative — a plain `id` FK with `SET NULL` — is tenant-blind and would
   have kept exactly the R-3 gap at the database layer.
3. **The original recommendation flips to Option B**: constraints belong in the initial migration,
   because the database is empty only once and a later addition is a full table rebuild.

## Enforced at both layers

| Layer | Enforces | Fails how |
| --- | --- | --- |
| Composite foreign keys | a referenced row must exist **in the caller's workspace** | `SQLITE_CONSTRAINT_FOREIGNKEY` (caught as 400 by the API validator before it happens) |
| CHECK constraints | closed enums, booleans, non-negative numbers | `SQLITE_CONSTRAINT_CHECK` |
| API reference validation | same rules, with a usable `400 invalid_reference` and no partial write | application error |

The API validation is not redundant: it produces the client contract, and the constraint closes the
race between check and insert.

## Deletion semantics, relationship by relationship

Rule of thumb: **tenant children cascade; owned rows cascade; optional links are cleared by the
application and then `RESTRICT` proves nothing was left behind.**

| Relationship | Constraint | On delete | Application step that satisfies it |
| --- | --- | --- | --- |
| every `workspace_id` (except `audit_log`) | `→ workspaces(workspace_id)` | `CASCADE` | no workspace-delete endpoint exists |
| `audit_log.workspace_id` | `→ workspaces(workspace_id)` | `SET NULL` | audit history survives a workspace removal |
| `workspace_members.user_sub` | `→ users(sub)` | `CASCADE` | membership cannot outlive the account |
| `workspace_invites.invited_by` | `→ users(sub)` | `SET NULL` | historical invite retained |
| `contacts.company_id` | composite `→ companies(id, workspace_id)` | `RESTRICT` | `companies.delete` nulls it first |
| `deals.company_id` | composite `→ companies(id, workspace_id)` | `RESTRICT` | `companies.delete` nulls it first |
| `deals.contact_id` | composite `→ contacts(id, workspace_id)` | `RESTRICT` | `contacts.delete` nulls it first |
| `activities.contact_id` / `deal_id` / `company_id` | composite | `RESTRICT` | contact/deal delete removes the activities; company delete nulls `company_id` |
| `tasks.contact_id` / `deal_id` | composite | `RESTRICT` | contact/deal delete nulls the link |
| `files.contact_id` / `deal_id` / `company_id` | composite | `RESTRICT` | contact/deal delete removes file rows; company delete now nulls `company_id` |
| `leads.counsellor_id` | composite `→ counsellors(id, workspace_id)` | `RESTRICT` | `counsellors.delete` now nulls it (assignment cleared, history kept) |
| `leads.course_id` | composite `→ courses(id, workspace_id)` | `RESTRICT` | `courses.delete` now nulls it; the `course` text snapshot stays |
| `followups.counsellor_id` | composite `→ counsellors(id, workspace_id)` | `RESTRICT` | `counsellors.delete` nulls it first |
| `followups.lead_id` | composite `→ leads(id, workspace_id)` | `CASCADE` | lead deletion removes its follow-ups (already explicit) |
| `lead_notes.lead_id` | composite `→ leads(id, workspace_id)` | `CASCADE` | lead deletion removes its notes (already explicit) |
| `wa_queue.lead_id` | composite `→ leads(id, workspace_id)` | `RESTRICT` | `leads.delete` nulls it first, keeping the draft |

Why `RESTRICT` rather than `CASCADE` for the optional links: a deal should not disappear because its
company was deleted, and a lead's course name should remain readable after the course is archived
away. `RESTRICT` makes the product rule explicit: clear the link, keep the record.

### What this means for the product behaviour you asked to preserve

- **Course-name snapshot:** `leads.course` (text) is untouched; only `course_id` is cleared when the
  course row is deleted. Leads keep showing the name they were created with, and the existing
  "archived course stays selected on the lead that already uses it" logic is unchanged.
- **Counsellor assignment:** deleting a counsellor clears `leads.counsellor_id` and
  `followups.counsellor_id` instead of leaving dangling ids. The lead and its notes remain.
- **Workspace deletion:** no endpoint deletes a workspace. All tenant rows cascade from `workspaces`,
  but because child relationships are `RESTRICT`, a workspace delete must clear children first
  (`clearWorkspace` already does, in the corrected order). This was verified on staging.

## CHECK constraints

Applied to columns that are declared in `CREATE TABLE` (so a fresh database gets them):

| Column | Constraint |
| --- | --- |
| `workspaces.status` | `active, pending, suspended` |
| `workspaces.mode` | `uninitialized, real, demo` |
| `workspaces.plan_status` | `active, past_due, cancelled` |
| `workspaces.public_faq_enabled` | `0, 1` |
| `users.platform_role` | `none, super_admin` |
| `users.status` | `active, suspended` |
| `users.email_verified` | `0, 1` |
| `workspace_members.role` | `business_admin, staff, viewer` |
| `workspace_members.status` | `active, suspended` |
| `workspace_invites.role` | same role set |
| `workspace_invites.status` | `pending, accepted, revoked` |
| `contacts.status` | `lead, active, customer, churned` |
| `kb_entries.status` | `pending, approved, archived` |
| `kb_entries.source` | `manual, import` |
| `leads.wa_consent` | `0, 1` |
| `counsellors.active`, `courses.active` | `0, 1` |
| `counsellors.hue`, `contacts.hue`, `companies.hue` | `BETWEEN 0 AND 359` |
| `deals.value`, `leads.fee_value`, `courses.fee`, `counsellors.target` | `>= 0` |

Deliberately not constrained, with reasons:

- **`leads.stage`, `deals.stage`** — workspace-configurable pipeline keys; a CHECK would reject a
  customer's own stages.
- **`workspaces.plan`** — a future plan id would need a table rebuild; `planFor()` already normalises
  unknown plans to `starter`.
- **`wa_queue.status`** — the webhook writes provider states (`sent`, `delivered`, `read`, `failed`).
- **`leads.priority`, `leads.source`, `contacts.title`** — free-form in practice.
- **`workspaces.public_faq_slug`** — shaped by the API, and `NULL` is meaningful.

## Migration shape

- `migrations/0001-initial-schema.sql` is regenerated from `schemaSql()`, so the file and runtime
  schema stay identical. Because the new inline columns (`mode`, `public_faq_enabled`,
  `plan_status`, `wa_consent`) now exist in `CREATE TABLE`, their guarded `ALTER`s are correctly
  omitted from the file (they remain for upgrading older local databases).
- **Six** composite-parent keys are declared **inline** as `UNIQUE (id, workspace_id)` inside
  `CREATE TABLE`: `companies`, `contacts`, `deals`, `leads`, `counsellors`, `courses`. SQLite
  requires a unique parent key before it will accept a composite reference; without the last two,
  inserting a lead failed with `foreign key mismatch`. They are inline rather than standalone
  indexes because `wrangler d1 export` writes indexes after the data, so a restore of a dump whose
  parent key was a separate index failed with `foreign key mismatch` / `no such table` (R-11).
- Implemented result: **61 statements, 24 tables, 26 named indexes, 41 foreign key constraints**
  (58 key columns; 17 composite), **11 tables with CHECK constraints**, 11 guarded `ALTER`s.
  Proven on a fresh disposable D1: cross-tenant contact→company and lead→course inserts fail with
  `SQLITE_CONSTRAINT_FOREIGNKEY`, `value = -5` fails with `SQLITE_CONSTRAINT_CHECK`, and deleting a
  workspace cascades its tenant rows correctly.
- `verify-schema.ts` now asserts the file/runtime parity structurally, the new index and constraint
  counts, that no composite foreign key uses `SET NULL`, and it probes both a foreign-key violation
  and a CHECK violation in an in-memory database with `PRAGMA foreign_keys=ON`.

## What constraints still do not fix

- A query that forgets `WHERE workspace_id = ?` (constraints validate references, not query scope).
- Backup coverage (R-4).
- Uniqueness of a company name or lead phone across a workspace — no such rule exists yet.
- Application validation is still required for a clean 400, for the `contact`/`deal` pair in
  activities, and for the friendly field name in the error.
