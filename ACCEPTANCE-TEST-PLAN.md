# Private Acceptance Test Plan

Date: 2026-12-07
Status: plan only. Nothing below has been executed against production.

Purpose: prove the deployed Worker, real authentication, tenant isolation, entitlements, FAQ, CRM,
backup and recovery behave correctly **with known testers**, before any customer exists.

## Preconditions

- Worker deployed to `https://leadpilot-prod.<subdomain>.workers.dev`.
- Production migration applied; `/api/health` returns `200` with `schema: "ready"`, `migrations: "locked"`.
- Production auth client registered for that exact origin; `FREEBUFF_CLIENT_ID` and `APP_ORIGIN` set.
- `PLATFORM_ADMIN_EMAILS` set to the owner's verified address.
- Two Freebuff accounts available: **A** (owner, super admin) and **B** (tester, no allow-list entry),
  plus a third identity if you want to test invitations (**C**).
- A private bearer of trust: do not share the URL publicly; `workers.dev` has no WAF.

Record evidence as you go (screen recording or screenshots + the HTTP status you saw). A step without
recorded evidence is not passed.

## 0. Health and configuration

| # | Action | Expected |
| --- | --- | --- |
| 0.1 | `curl -s https://<origin>/api/health` | `{"ok":true,"database":true,"schema":"ready","migrations":"locked","auth":"freebuff"}` |
| 0.2 | `curl -s https://<origin>/api/auth/status` | `mode: "freebuff"`, `files: false` (no R2 yet) |
| 0.3 | `curl -sI https://<origin>/` | `200`, `content-type: text/html`, `strict-transport-security`, `content-security-policy`, `x-frame-options: DENY`, `x-content-type-options: nosniff` |
| 0.4 | Browser console on the app | no CSP violation messages |

## 1. Sign-in, session, sign-out

| # | Action | Expected |
| --- | --- | --- |
| 1.1 | Signed out, open `/leads` | sign-in screen, no data |
| 1.2 | `curl -s -o /dev/null -w '%{http_code}' https://<origin>/api/leads` | `401` |
| 1.3 | Sign in as **A** | returns to the app, your name visible |
| 1.4 | `await (await fetch('/api/me')).json()` | your email, `platformRole: "super_admin"` |
| 1.5 | DevTools → Cookies | session cookie `HttpOnly`, `Secure`, `SameSite=Lax`; nothing in `localStorage` |
| 1.6 | Sign out (POST via UI), reload `/api/me` | `401` |
| 1.7 | Sign in as **B** | `403 workspace_pending` — no workspace is invented for an uninvited account |

## 2. Controlled onboarding

| # | Action | Expected |
| --- | --- | --- |
| 2.1 | As **A**, `/platform` → create workspace "Acceptance Institute", admin email = **C** | `201`; workspace `active`; invite `pending` |
| 2.2 | Sign in as **C** with the same email | invite accepted automatically; `business_admin` of "Acceptance Institute" |
| 2.3 | Complete setup: industry, name, one course | `/setup` completes; workspace `mode: "real"`, `onboardedAt` set |
| 2.4 | Invite **B** as `staff` from Members | invite `pending`; seat usage +1 |
| 2.5 | Sign in as **B** | lands in "Acceptance Institute" as `staff` |
| 2.6 | Try to invite a 4th member on Starter | `402 plan_limit` (`seats`, limit 3) |

## 3. Tenant isolation (the critical section)

| # | Action | Expected |
| --- | --- | --- |
| 3.1 | As **A**, create a second workspace "Second Co" | appears in the workspace switcher |
| 3.2 | In "Second Co", browser console: `fetch('/api/leads',{headers:{'x-workspace-id':'<Acceptance Institute id>'}})` | `403 forbidden` |
| 3.3 | Same call with a random UUID as the header | `404 workspace_not_found` |
| 3.4 | Switch to "Acceptance Institute" and list leads | only that workspace's leads; none from "Second Co" |
| 3.5 | `/api/search?q=...`, `/api/overview`, `/api/analytics` in each workspace | counts and rows differ; no cross-business names |
| 3.6 | As **B** (staff of Acceptance only), request "Second Co" by header | `403 forbidden` |
| 3.7 | As **A** (super admin) open "Acceptance Institute" from `/platform` | read-only viewer; a write returns `403`; `platform.workspace_accessed` in the audit log |

## 4. Roles

| # | Action | Expected |
| --- | --- | --- |
| 4.1 | **B** (staff) deletes a lead | `403` (`leads.delete`) |
| 4.2 | **B** changes company settings | `403` (`settings.write`) |
| 4.3 | **B** opens Members, `GET /api/members` | `403` (`members.manage`) |
| 4.4 | **B** downloads a backup, `GET /api/workspace/backup` | `403` (`data.export`) |
| 4.5 | **B** opens `/billing` | `403` from the API; page not shown |
| 4.6 | **C** (business admin) performs 4.1–4.5 on test data | allowed except platform routes |
| 4.7 | **C** demotes self / removes the last admin | `409 last_admin` |
| 4.8 | Any workspace user opens `/api/platform/overview` | `403` |

## 5. CRM surface

| # | Action | Expected |
| --- | --- | --- |
| 5.1 | Create company → contact → deal → task → activity | `201` each; activity records "created"/stage events |
| 5.2 | Search for the contact, company and deal | all found, scoped to the workspace |
| 5.3 | Delete the contact | its activities removed; deals/tasks keep records with `contactId: null` |
| 5.4 | Upload a file to a contact | `503 storage_missing` — correct without R2, nothing stored |
| 5.5 | Create a deal with another workspace's `companyId` (console) | see review finding R-3; expect it to be accepted today — record it, do not treat as a pass |

## 6. FAQ, public page and chatbot

| # | Action | Expected |
| --- | --- | --- |
| 6.1 | Add an FAQ entry manually | `status: "approved"` |
| 6.2 | Import a CSV/XLSX with 5 rows | rows land `pending`; import report counts them |
| 6.3 | Open the public FAQ before approving | pending entries absent from `/api/public/faq/:slug` |
| 6.4 | Approve 3 entries, enable the public page in Settings | slug generated; public page loads with only those 3 |
| 6.5 | Ask a question matching an approved entry | matched answer, no plan or internal data |
| 6.6 | Ask an unanswered question | `matched: false` plus the "contact the business" guidance, never an invented answer |
| 6.7 | Send 21 questions within a minute from one IP | 21st returns `429` with `Retry-After` |
| 6.8 | Disable the public page | public URL returns `404` |
| 6.9 | Suspend the workspace from `/platform` | public FAQ `404`; members get `403 workspace_suspended`; re-activate afterwards |

## 7. Usage limits

| # | Action | Expected |
| --- | --- | --- |
| 7.1 | `/billing` as **C** | plan, period, live counts, "billing not connected" notice, no charge UI |
| 7.2 | Import 101 FAQ rows on Starter (limit 100) | `402 plan_limit` with metric `faq`; nothing partially imported |
| 7.3 | Create leads up to 301 on Starter | 301st returns `402 plan_limit` metric `leads` |
| 7.4 | Ask public questions | counter increments in `/billing` (`publicQuestions`) |
| 7.5 | Platform changes plan Starter → Growth | `/billing` reflects Growth; limits lift without redeploy |

7.3 is tedious by hand; if you use a script, send the correct `Origin` header and keep it under a
few hundred requests, or set the plan to Starter and create leads in batches through the UI.

## 8. Backup and restore

| # | Action | Expected |
| --- | --- | --- |
| 8.1 | Settings → Download backup | JSON with `version: 1`, `workspace.id` = current workspace, 8 data sections |
| 8.2 | Add a lead, then restore the file with the exact workspace name | `200`, `restored.leads` count, the added lead is gone, CRM records untouched |
| 8.3 | Restore with a wrong name | `400 confirmation_required` |
| 8.4 | Restore a file whose `workspace.id` is another workspace | `400 backup_workspace_mismatch`; nothing changed |
| 8.5 | Restore a course with batch timings, then open it | batch timings and notes present (validates the R-1 fix) |
| 8.6 | Restore twice in a row | second restore is idempotent; no duplicates |

## 9. Recovery

| # | Action | Expected |
| --- | --- | --- |
| 9.1 | On staging only: load a SQL export into a second local D1 | row counts match the source |
| 9.2 | On staging only: Time Travel restore to a timestamp before a test delete | deleted row returns |
| 9.3 | Production: capture a Time Travel bookmark (no restore) | bookmark recorded in the launch log |
| 9.4 | Production restore drill | **not** part of acceptance; requires a separate approval and a written rollback plan |

## 10. Abuse and headers

| # | Action | Expected |
| --- | --- | --- |
| 10.1 | `POST /api/leads` with `Origin: https://evil.example` and no cookie | `403`, not `401` (origin check first) |
| 10.2 | Same with the correct `Origin`, no cookie | `401` |
| 10.3 | Send 301 requests to `/api/*` in a minute from one IP | `429` (per-isolate limiter; may reset on a new isolate — record what you see) |
| 10.4 | `curl -sI https://<origin>/api/me` | `cache-control: private, no-store` |

## Pass criteria

All of §0–§4 and §6–§8 pass with recorded evidence, §5.4 and §6.9 pass, and anything in §5.5, §10.3
that behaves differently from today's known behaviour is recorded as an open item rather than a pass.
§9.4 stays out of scope until separately approved.

## Sign-off

| Section | Tester | Date | Result | Evidence |
| --- | --- | --- | --- | --- |
| 0 Health/config | | | | |
| 1 Auth | | | | |
| 2 Onboarding | | | | |
| 3 Isolation | | | | |
| 4 Roles | | | | |
| 5 CRM | | | | |
| 6 FAQ/public | | | | |
| 7 Limits | | | | |
| 8 Backup/restore | | | | |
| 9 Recovery (staging) | | | | |
| 10 Abuse/headers | | | | |
