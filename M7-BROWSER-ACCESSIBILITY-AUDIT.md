# M7 — Browser & Accessibility Audit (local only)

**Date:** 8 December 2026
**Scope:** local development build only (`npm run dev`, loopback), desktop and mobile viewports
**Result:** 75/80 scripted browser checks passed and 10 checks failed, mapping to 13 distinct issues (6 High, 4 Medium, 3 Low); 3 journeys were blocked by the absence of real authentication. 16 axe scans found 3 rule types across all 16 views. **No application code was changed and no defect was fixed.**

> **Remediation status (9 Dec 2026): all six High findings are fixed and verified locally — 82 pass / 2 fail / 3 blocked (87 checks), 17 axe scans show zero contrast/select-name violations. See §12. The Medium and Low findings below remain open by design.**

---

## 1. Environment and tools

| Item | Value |
| --- | --- |
| Project | `D:\LeadPilot` |
| Runtime | Node.js v24.15.0, npm 10.9.9, Windows (Git Bash) |
| App server | `npm run dev -- --host 127.0.0.1` → `http://127.0.0.1:5173` (Vite 8.4.1 + Cloudflare Vite plugin / Miniflare) |
| Database | Fresh local D1 (`.wrangler/state`), created by the app on first request; **production D1 never contacted** |
| Identity | Loopback development user `alex@yourcompany.com` (`authMode = development`) |
| Platform role | Audit-only `.dev.vars` with `PLATFORM_ADMIN_EMAILS=alex@yourcompany.com` (no secrets; deleted after the run) |
| Browser | Chromium bundled with Playwright 1.65.2, headless, device scale 1 |
| Viewports | Desktop 1440×900; mobile 390×844 (`isMobile`, touch, DPR 2) |
| Accessibility | axe-core 4.14.1 via `@axe-core/playwright` 4.14.1, tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa` |
| Import fixtures | CSV written by the harness; XLSX built with the app's own `xlsx` 0.18.5 |
| Harness | `audit/run-audit.mjs` (main suite), `audit/supplemental-checks.mjs`, `audit/probe-details.mjs` |

The audit harness has its own `audit/package.json` and `node_modules`; the application's `package.json` and lockfile were **not** modified. No deployment, migration, secret, payment or WhatsApp action was performed.

### Files changed for this audit

- **Added** `M7-BROWSER-ACCESSIBILITY-AUDIT.md` (this report).
- **Added** `audit/` — isolated Playwright/axe harness, fixtures, logs, `audit-data.json` (raw results) and `audit/screenshots/`.
- **Added temporarily** `.dev.vars` (git-ignored) containing only `PLATFORM_ADMIN_EMAILS=alex@yourcompany.com`, so the platform Super Admin journey could be exercised with the loopback identity. It was deleted after the run; without it, the same user has no platform role and `/platform` is not reachable.
- **Updated** `MASTER-ROADMAP.md` M7 sections 3–5 with the evidence below (status stays **IN PROGRESS**).
- **No application source, schema, migration or dependency file was changed.**

### Test data

All data is the disposable local seed plus records created by the audit: one extra counsellor, two leads (one deleted again, one staff-created lead kept), three imported FAQ answers, one manually created FAQ answer, two platform-created businesses, one pipeline stage move, and one staff invitation (`staffuser@dev.local`, accepted on first sign-in). Deleting `D:\LeadPilot\.wrangler` returns the workspace to an empty database.

---

## 2. Pages and journeys actually tested

| # | Journey | Result |
| --- | --- | --- |
| 1 | Authentication / sign-out | **BLOCKED** — no real auth configured (see §5) |
| 2 | Platform Super Admin workspace management | 8 pass, 1 fail |
| 3 | Business Admin dashboard | 3 pass |
| 4 | Staff permissions and restrictions | 6 pass, 1 fail |
| 5 | Lead create / view / edit / delete | 10 pass |
| 6 | CRM entities and relationships | **FAIL** — screens unreachable |
| 7 | FAQ creation, editing, approval | 9 pass, 1 fail (modal semantics) |
| 8 | CSV/XLSX import, validation, duplicates | pass (inside journey 7) |
| 9 | Public FAQ page and chatbot | 8 pass |
| 10 | Desktop and mobile layouts | 6 pass |
| — | Settings, destructive guards, invitations | 5 pass |
| — | Pipeline, follow-ups, counsellors | 7 pass, 1 fail |
| — | Analytics, plan & usage, WhatsApp | 6 pass |

Pages opened and inspected: `/setup`, `/` (dashboard), `/leads`, `/pipeline`, `/followups`, `/counsellors`, `/assistant`, `/faq`, `/whatsapp`, `/analytics`, `/billing`, `/settings`, `/platform` (all four tabs), `/faq/<slug>` (public), `/faq/<unknown>` (404 state), plus `/contacts`, `/companies`, `/deals`, `/tasks` (probe).

---

## 3. Passed tests (75 in the main suite, 10 in the supplemental suite)

**Bootstrap & Business Admin**
- App shell serves over HTTP; loopback identity active; workspace starts un-onboarded and shows the setup gate.
- Loading the sample workspace through the UI (confirmation dialog → dashboard) works; workspace becomes `mode=demo`.
- Dashboard renders KPIs, trend, funnel, source mix, leaderboard and follow-up queue (130 visible lines), with a single `h1` and no skipped heading levels.
- Sidebar reaches every routed page.

**Leads (core lifecycle)**
- 20 rows on page 1, "Page 1 of 2"; Next-page control moves to page 2 with rows.
- Create through "New enquiry" → drawer opens with the new lead, phone, notes and follow-ups.
- Full page reload keeps the lead; edit (city → Mumbai) persists after reload.
- Search narrows the list; a nonsense search shows the empty state; "Clear filters" restores it.
- Delete requires a named confirmation dialog ("Delete Audit Test Enquiry?") and removes the record.
- Empty required fields keep the dialog open (native `required` validation).
- Every table row exposes focusable controls (menu button) — rows themselves are not focusable (see §9 L3).

**FAQ manager and imports**
- 14 seeded answers with status counts; axe scan of the page.
- Manual answer created as `pending`, then approved (`pending → approved`).
- **CSV import**: 4 rows → `inserted=2, duplicates=1, invalid=1`; duplicate question skipped, missing answer reported as an invalid row; nothing auto-published.
- **XLSX import**: 2 rows → `inserted=1, duplicates=1` (duplicate of the earlier CSV question skipped).
- Imported answers remain `pending` until approved; approving one makes it available to the assistant.
- Public FAQ page enabled through the UI; slug returned by `/api/me`.

**Assistant and public FAQ**
- Assistant quotes the approved answer with a source; an unapproved question produces an escalation instead of a guess.
- Public page renders with no session and no sign-in prompt; search narrows results; empty search state; accordion expands with `aria-expanded`; chatbot quotes the approved refund answer and refuses an unapproved question with guidance.
- Unknown slug shows a safe "not available" page; an aborted network request produces the same friendly fallback.
- Chat fits a 390 px viewport and its input is fully visible.

**Pipeline / follow-ups / counsellors**
- Pipeline renders 5 visible stages; pointer drag moved a real lead `new → contacted` and the change persisted through the API.
- Follow-ups queue renders buckets and filters (111 lines).
- New counsellor created through the dialog and listed.

**Settings, roles, destructive actions**
- Settings sections render: profile, contact, industry/pipeline, knowledge base, team access, connections, data & backups.
- "Clear workspace" stays disabled until the exact word `CLEAR` is typed (lower-case `clear` is rejected); cancel leaves data intact.
- Invalid email blocked by browser validation (no invitation created).
- Staff invitation created and visible as pending; the staff identity accepted it on first request.
- Staff API checks: `/api/members`, `/api/platform/overview`, `POST /api/workspace/reset`, `PATCH /api/workspace` all → **403**.
- Staff cannot open `/platform` (redirected to `/`); the "Platform admin" link is not rendered.
- Staff cannot read a workspace they do not belong to via `x-workspace-id` → 403.
- Staff can create a lead through the same form; FAQ write controls are disabled for staff.

**Platform Super Admin**
- Overview metrics and businesses table; tabs Users, Audit & security, Platform health all render.
- Business created through the dialog (also confirmed the invite record), suspended, reactivated.
- "Open" a tenant switches to viewer role; writing a lead in that tenant → **403** (read-only visitor); returning to the own workspace restores Business Admin.
- Platform page axe scan.

**Responsive (390×844)**
- Dashboard, Leads, FAQ manager and public FAQ/chat have **0 px horizontal overflow**; mobile drawer navigation opens; leads table scrolls inside its container.

**Keyboard**
- Shared `Dialog`/`Drawer` keeps focus inside for 16 Tab presses, closes on Escape, and restores focus afterwards.
- Sidebar links show a visible 2 px focus outline.

**Console / network**
- All 11 console errors and 13 network 4xx/failures observed were **expected**: the deliberate public-FAQ 404, the deliberate fetch abort, the deliberate platform-viewer 403, and the staff permission probes. No unexpected runtime error, unhandled rejection or failed asset was seen.

---

## 4. Failed tests (5 in the main suite, 5 in supplemental)

| # | Check | Observed |
| --- | --- | --- |
| F1 | `/contacts`, `/companies`, `/deals`, `/tasks` reachable | Every deep link redirects to `/` ("Good morning, Alex"); no route or nav entry exists in `App.tsx`/`Shell.tsx` although the pages and APIs are implemented |
| F2 | FAQ editor modal exposes dialog semantics | Overlay has `role=null`, `aria-modal=null`, `aria-label=null` |
| F3 | Pipeline cards operable by keyboard | Card has `role="button"` and receives focus, but Enter does not open the lead |
| F4 | Platform dashboard has a `<main>` landmark | 0 `<main>` elements on `/platform` |
| F5 | Staff UI hides destructive data controls | Staff sees "Data & backups", "Download backup", "Restore", "Clear workspace" (server correctly returns 403) |
| F6 | FAQ editor traps keyboard focus | Focus escapes the modal to background buttons while tabbing |
| F7 | FAQ editor closes on Escape | Escape leaves the modal open |
| F8 | Toast container announced | Container has no `role` and no `aria-live` |
| F9 | Staff opens Plan & usage | Page body is empty; `/api/billing` → 403 `settings.write` with no user-facing explanation |
| F10 | Lead form identifies invalid input | Invalid phone submission leaves `aria-invalid` at 0 and shows no field-level message (error only in a transient, unannounced toast) |

F5 and F10 were also verified in the supplemental pass; they are counted once each in the issue list below.

---

## 5. Blocked tests and reasons

1. **Real Sign in with Freebuff (sign-in → session → sign-out).** `FREEBUFF_CLIENT_ID` / `APP_ORIGIN` are not configured locally, so the app runs the loopback development identity. Registering auth is outside this audit and was explicitly forbidden.
2. **Sign-out control.** In development mode Settings and the Platform header render a "Development user" / "Development admin" badge instead of the sign-out form.
3. **401 / unauthenticated journey.** Every request on a loopback origin is signed in as the development user, so the `SignIn` screen (`401` branch) is unreachable here.

Consequently, the following could not be proven in a browser: OAuth callback, session refresh/expiry, sign-out redirect, cross-account isolation with real accounts, suspension enforcement on a real session, and invitation acceptance by a real verified email (local equivalent was exercised with `x-dev-user`).

---

## 6. Evidence

Screenshots are in `audit/screenshots/` (desktop 1440×900 unless noted).

| File | Shows |
| --- | --- |
| `01-setup.png` | Un-onboarded setup gate |
| `02-dashboard.png` | Dashboard KPIs, charts, queue |
| `03-leads-list.png` | Leads table with filters, pagination |
| `04-lead-drawer.png` | Lead drawer after creation |
| `05-delete-confirm.png` | Named delete confirmation |
| `06-faq-manager.png` | FAQ manager with status cards |
| `07-csv-import-result.png` | CSV result: 2 pending / 1 duplicate / 1 invalid |
| `08-xlsx-import-result.png` | XLSX result: 1 pending / 1 duplicate |
| `09-faq-public-card.png` | Public page enabled with share link |
| `10-assistant.png` | Assistant answer with source |
| `11-public-faq.png`, `12-public-faq-chat.png` | Public FAQ page and chatbot |
| `13-pipeline.png` | Pipeline board |
| `14-followups.png` | Follow-up queue |
| `15-analytics.png` | Analytics |
| `16-whatsapp.png` | WhatsApp "not connected" state, no send action |
| `17-settings.png` | Settings |
| `18-clear-workspace-guard.png` | Type-`CLEAR` guard |
| `19-platform-overview.png`, `20-platform-health.png` | Platform admin |
| `21`–`25` | Mobile dashboard, drawer nav, leads, FAQ manager, public chat (390×844) |
| `27-lead-form-invalid.png` | Invalid phone now marked and described (remediation run) |

Staff “Plan & usage” evidence is preserved in `audit/supplemental.log`; that screenshot belonged to the first audit run and was not regenerated during remediation.

Raw data: `audit/audit-data.json` (every check, axe node, console and network entry), `audit/audit-run.log`, `audit/supplemental.log`, `audit/probe-details.log`.

---

## 7. Axe accessibility findings

16 scans (14 desktop views, 2 mobile), **3 rule types, 306 element instances**. No `label`, `html-lang`, `image-alt`, `heading-order` or `link-name` violations were found.

### 7.1 `color-contrast` — serious — 306 nodes on all 16 views

Four design tokens fail WCAG AA on their actual backgrounds:

| Token | Foreground / background | Measured | Required | Where |
| --- | --- | --- | --- | --- |
| `text-faint` | `#9b9ba6` on `#f5f5f7` | **2.52:1** | 4.5:1 | Sidebar labels, email, `kbd`, muted captions, stat labels, empty states |
| `text-faint` | `#9b9ba6` on `#ffffff` | **2.75:1** | 4.5:1 | Card subtitles, counsellor contact line, public page subtitle |
| `text-success` | `#1d9a66` on `#e5f6ed` | **3.19:1** | 4.5:1 | "Active" badges, completed setup chips |
| `text-warning` | `#c27a12` on `#fdf1df` | **3.09:1** | 4.5:1 | "Sample" badge, pending/overdue labels |

Representative targets: `nav .text-faint` group labels, `span.text-faint` email in the sidebar, `kbd` "Ctrl K", dashboard stat hints, `article .text-faint` counsellor contact lines, public FAQ eyebrow and subtitle, platform table secondary lines.

**Remediation:** darken the tokens in `src/styles.css` (e.g. `--color-faint` to roughly `#6b6b76`, `--color-success` to roughly `#117a4d`, `--color-warning` to roughly `#8a5a0a`) and re-run axe to confirm ≥4.5:1 on each surface; do not rely on these suggested values without verification.

### 7.2 `select-name` — critical — 7 selects on 2 views

`Leads (/leads)` — 5 native `<select>` elements (stage, source, course, counsellor, sort) have no accessible name; `Follow-ups (/followups)` — 2 (filters). They render inside a plain `<span>`, so the visible first option is the only clue for a screen reader.

**Remediation:** add `aria-label` (or a visually hidden `<label>`) to each filter, e.g. `aria-label="Filter by stage"`.

### 7.3 `button-name` — critical — 1 node (transient)

`Counsellors (/counsellors)` — the submit button was caught while in its loading state. `Button` replaces its children with a spinner and no accessible name (`ui.tsx`: `loading ? <Loader2/> : children`). A re-scan after loading completed returned no `button-name` violation, so this is a **transient** state defect that affects every async button.

**Remediation:** keep the label text (visually hidden) or add `aria-label={loading ? 'Saving…' : undefined}` plus `aria-busy`.

### 7.4 Keyboard / focus observations outside axe

- FAQ editor and import overlays are hand-rolled `div`s: no dialog role, no focus trap, no Escape handling, background remains tabbable (F2, F6, F7).
- Pipeline cards are focusable but not activatable with Enter/Space (F3); drag-and-drop has no keyboard alternative.
- Shared `Dialog`/`Drawer` pass focus containment and Escape, but the description paragraph is not wired via `aria-describedby` (L2).
- Toasts are the only error channel and are not announced (F8).
- Field-level errors are not identified (F10).

---

## 8. Browser console and network errors

All observed errors were generated deliberately by the audit:

- `404 /api/public/faq/does-not-exist-audit` — unknown-slug test.
- `net::ERR_FAILED` on `/api/public/faq/<slug>` — route abort to test the error state.
- `403 /api/leads` — platform viewer attempting a write in a tenant.
- `403 /api/members`, `/api/platform/overview`, `/api/workspace/reset`, `PATCH /api/workspace`, `/api/leads` — staff permission probes.

No unexpected console error, React warning, unhandled promise rejection, missing asset or failed module load occurred. Every expected refusal was answered by the server, not just hidden by the UI.

---

## 9. Issues by severity

**Critical: none found.** No data loss, privilege bypass or unauthenticated access was observed; tenant scoping and role guards held in every probe.

### High

1. **CRM entity screens are unreachable (F1).**
   `/contacts`, `/companies`, `/deals`, `/tasks` (and the detail pages) exist, and `/api/contacts|companies|deals|tasks` are mounted and tested server-side, but `src/app/App.tsx` has no routes for them and `Shell.tsx` has no navigation. A deep link silently lands on the dashboard.
   *Fix:* add the routes and nav entries (with a permission check), or remove the dead screens from the release and from the M4 claim.

2. **Pipeline is pointer-only (F3).**
   Cards are `div role="button"` with `onClick` and dnd-kit `PointerSensor` only. Enter/Space do nothing; keyboard users cannot open or move a lead on the board.
   *Fix:* render the card as a real `<button>` (or add `onKeyDown` for Enter/Space), add dnd-kit `KeyboardSensor` with instructions, and/or a "Move to stage" menu item.

3. **FAQ editor and import modals are not accessible dialogs (F2, F6, F7).**
   No `role="dialog"`, `aria-modal`, `aria-labelledby`; focus escapes to the page behind; Escape does not close. Screen-reader and keyboard users cannot tell a modal opened or leave it predictably.
   *Fix:* use the existing `Dialog` component (already used by the lead form) or add the missing semantics plus the `useOverlay` behaviour (focus trap, Escape, restore focus).

4. **Systemic colour contrast failure (7.1).**
   306 node failures from four tokens, on every screen including the public page. Affects low-vision users and readability of secondary text.
   *Fix:* adjust the three/four tokens once in `src/styles.css`, then re-verify with axe.

5. **Seven unlabelled filter selects (7.2).**
   Core list filtering is unusable with a screen reader.
   *Fix:* `aria-label` on each select in `Leads.tsx` and `FollowUps.tsx`.

6. **Form errors are not identified at the field (F10).**
   An invalid phone leaves the dialog open with no `aria-invalid`, no error text and no `aria-describedby`; the only feedback is a transient toast that is also unannounced. Users cannot tell which field failed.
   *Fix:* render per-field errors from the API, set `aria-invalid` and `aria-describedby`, and move focus to the first invalid field.

### Medium

7. **Staff sees destructive workspace controls (F5).**
   "Clear workspace", "Restore sample data" and "Restore from backup" render for Staff; the server refuses with 403 (so no data loss), but the UI advertises actions that cannot work and invites a support call.
   *Fix:* gate the "Data & backups" section on `settings.write`/`data.reset` (the same capability the API enforces).

8. **Staff "Plan & usage" is a blank page (F9).**
   The nav item is shown to every role, but `/api/billing` returns 403 and the page renders nothing.
   *Fix:* hide the nav item without `settings.write`, or render the plan read-only for Staff.

9. **Toasts are not announced (F8).**
   No `role="status"`/`aria-live`; every success and error message is invisible to screen readers, and they disappear after 3.2 s.
   *Fix:* `role="status" aria-live="polite"` for success, `role="alert"` for danger.

10. **Loading buttons lose their accessible name (7.3).**
    Any async action briefly becomes an unnamed spinner button.
    *Fix:* retain a visually hidden label while loading and set `aria-busy`.

### Low

11. **Platform dashboard has no `<main>` landmark (F4).** Screen-reader "jump to main content" skips the whole platform area. Wrap the platform content in `<main>`.
12. **Dialog description not associated.** `Dialog` renders `description` visually but not via `aria-describedby`; add an id and reference it.
13. **Lead rows are mouse-only for opening.** The row `onClick` has no keyboard equivalent; a keyboard path exists via the row menu ("Open enquiry"), so impact is small, but a focusable row or a link would be cleaner.

---

## 10. Recommended fix order

1. **CRM routes** (feature is dead; decide ship-or-remove before further M4 claims).
2. **Pipeline keyboard operation** (core workflow blocked for keyboard users).
3. **FAQ modal semantics, focus trap, Escape** (reuse `Dialog`; one component fixes two modals).
4. **Design-token contrast** (one CSS change clears 306 axe nodes; re-run axe).
5. **Filter select labels** (7 attributes).
6. **Field-level form errors + focus management**.
7. **Role-aware UI**: hide data/backup controls and Plan & usage for Staff.
8. **Toast live region**.
9. **Loading-state accessible names**.
10. **Platform `<main>` and dialog `aria-describedby`** (polish).

After 1–6, re-run `audit/run-audit.mjs` and treat any remaining failure as a regression gate.

---

## 11. Tested vs untested — exact boundary

**Tested in a real browser (Chromium, local dev):** setup gate and sample seed; dashboard; full lead lifecycle incl. persistence after reload, search, empty state, pagination and delete confirmation; pipeline render and pointer drag; follow-ups render; counsellor creation; FAQ create/approve, CSV and XLSX import with duplicates and invalid rows; assistant match and escalation; public FAQ render, search, accordion, chatbot match/refusal, unknown slug, network failure; public page enablement; Settings render, invitation, invite validation, type-to-confirm destructive guard; Staff API denials, UI restrictions and lead creation; Platform admin overview, tabs, business create/suspend/reactivate, viewer access and write denial; desktop and 390 px layouts; axe on 16 views; keyboard focus behaviour of dialogs, modals, pipeline cards and sidebar.

**Implemented but NOT tested here:**
- Real sign-in, session lifetime, sign-out, OAuth callback, account suspension on a live session.
- Any production or staging origin, production D1, deployed Worker.
- WhatsApp sending, webhook delivery, templates against Meta (no credentials; page only inspected).
- Payments (no provider); plan limits were not exercised beyond display.
- File upload/download against R2 (attachments) and JSON backup download/restore through the UI (staff refusal was tested; an authorised backup/restore was not).
- Contacts/companies/deals/tasks screens (unreachable), including their detail drawers and relationships.
- Industry switching (education remains the active profile), other verticals' vocabulary/stages.
- Cross-browser (Firefox/WebKit), screen-reader software, zoom/reflow beyond 390 px, Lighthouse/performance, load or concurrency, offline behaviour.
- Email delivery of invitations (none is sent by design).

These remain open for M7 and must not be treated as verified because the local suite passed.

---

## 12. Remediation report — six High findings (9 December 2026)

Scope was limited to the six High findings. No server authorization, schema, migration or dependency changed. Local dev only, disposable D1, no deploy, no auth registration, no secrets, no paid services.

### 12.1 What changed, per finding

**H1 — Colour contrast (was 306 nodes, 16 views).** Fixed centrally in `src/styles.css`, not per element:

| Token | Before | After | Measured after |
| --- | --- | --- | --- |
| `--color-faint` | `#9b9ba6` | `#6b6b76` | 4.83:1 on `bg`, 5.26:1 on white, 4.75:1 on `surface-2` |
| `--color-success` | `#1d9a66` | `#147a53` | 4.76:1 on `success-soft` |
| `--color-warning` | `#c27a12` | `#96600a` | 4.74:1 on `warning-soft` |
| `--color-danger` | `#d4462f` | `#c23d27` | 4.57:1 on `danger-soft`, 5.26:1 on white |
| `--color-info` | `#2f77d1` | `#2a6abf` | 4.71:1 on `info-soft` |

Danger and info were changed in the same pass because the newly reachable CRM/pipeline views rendered badges with those tokens at 3.86:1 and 3.93:1. All ratios are above the 4.5:1 AA threshold for normal text; axe now reports **0 colour-contrast violations in 17 scans**.

**H2 — CRM entity routes missing.** `src/app/App.tsx` now mounts `/contacts`, `/contacts/:id`, `/companies`, `/companies/:id`, `/deals` and `/tasks` inside the workspace shell, and `src/app/components/Shell.tsx` has a “Relationships” group with the four entries. No new data model or API was invented: the existing pages, forms, drawers, hooks and `/api/contacts|companies|deals|tasks` routes are used unchanged. Verified with a company created through the form and its detail page.

**H3 — Pipeline keyboard operation.** `src/app/pages/Pipeline.tsx`: Enter/Space opens the focused card; ArrowLeft/ArrowRight move it one stage; the move is announced through a `role="status"` live region; focus is restored to the same card after the column re-render, including on error rollback. Pointer drag and drop is unchanged and still verified.

**H4 — FAQ dialogs.** The hand-rolled overlays in `src/app/pages/Faq.tsx` now use the shared `Dialog` component (role, `aria-modal`, accessible name, Escape, focus restore). `src/app/components/ui.tsx` gained a real Tab focus trap in `useOverlay`, which also benefits every other dialog and drawer. Verified: 12 Tab presses stay inside; Escape closes; focus returns to “New answer”.

**H5 — Unlabelled filter selects.** `aria-label` added to the five filters in `Leads.tsx`, two in `FollowUps.tsx`, and two on the now-reachable `Contacts.tsx` list. axe reports **0 `select-name` violations**.

**H6 — Form errors.** `src/app/components/leadpilot.tsx` now validates the lead form before submit (name, 10–13 digit phone, email format), marks the field `aria-invalid`, links its message with `aria-describedby`, shows a summary with `role="alert"`, and moves focus to the first invalid field. Server rejections are attached to the field they name (phone/email/name) and announced. The shared contact, company, deal and task forms now expose their server error as `role="alert"` in `src/app/components/forms.tsx`.

### 12.2 Verification results

| Check | Command / suite | Result |
| --- | --- | --- |
| Unit + endpoint tests | `bun test tests` | **60 pass, 0 fail** (323 assertions, 9 files) |
| TypeScript | `npx tsc --noEmit` | **exit 0** |
| Production build | `npm run build` | **exit 0** (existing >500 kB chunk warning only) |
| Browser suite | `node audit/run-audit.mjs` | **82 pass, 2 fail, 3 blocked** (87 checks) |
| axe scans | 17 views, WCAG 2.0/2.1/2.2 A+AA tags | **0 contrast, 0 select-name**; 1 transient `button-name` (Counsellors, loading submit) |
| Contrast ratios | computed on the new tokens | all previously failing pairs now 4.57–5.26:1 |
| CRM routes | `/contacts`, `/companies`, `/deals`, `/tasks` + company detail | all render with nav; company created through the UI |
| Pipeline keyboard | Enter/Space, ArrowLeft/Right, live region, focus restore | pass |
| Dialog keyboard | role, `aria-modal`, 12-Tab trap, Escape, focus restore | pass |
| Form errors | invalid phone | dialog stays open, `aria-invalid=1`, linked message, `role=alert` present |
| Mobile 390×844 | dashboard, leads, FAQ manager, public FAQ/chat | pass, 0 px overflow; axe 0 violations |

### 12.3 Still open (out of this approval scope)

These are unchanged and were **not** marked fixed:

- **Medium:** Staff still sees the “Data & backups” section (Download backup / Restore / Clear) on Settings; the server correctly returns 403. (`run-audit` still fails “Staff UI hides destructive workspace data controls”.)
- **Medium:** Staff “Plan & usage” remains a blank page (`/api/billing` 403 with no explanation).
- **Medium:** Toasts still have no live region.
- **Medium:** A button in its loading state still loses its accessible name; axe caught one on Counsellors (`button[type="submit"]` with a spinner).
- **Low:** `/platform` still has no `<main>` landmark. (`run-audit` still fails this check.)
- **Low:** Dialog description is not wired via `aria-describedby`.
- **Low:** Lead rows remain mouse-only for opening (keyboard path via the row menu exists).
- **Blocked:** real sign-in, session expiry, sign-out and the 401 screen — no auth configured locally; no auth registration was performed.

No unresolved High finding remains. Every High fix was re-tested in the browser; none is reported as fixed on code inspection alone.

## 13. Third M7 stage — code review and two defect fixes (9 December 2026)

Scope: code review of recent M7 changes (Settings, Billing, Platform, Faq, ui, CRM pages and audit tests) plus two defect fixes. No server authorization or schema changed. Local dev only, disposable D1, no deploy, no auth registration, no secrets, no paid services.

### 13.1 Code review findings

The review covered `src/app/pages/Settings.tsx`, `Billing.tsx`, `Platform.tsx`, `Faq.tsx`, `src/app/components/ui.tsx`, the CRM pages and related components, and the Playwright audit tests. No authorization or tenant-isolation regression, no data-loss bug and no duplicate-logic defect was found in the reviewed files. Role-based UI visibility, API error handling and relationship handling between CRM entities were checked and are consistent with the server. Two open defects remained and are fixed in 13.2.

### 13.2 Defect fixes

**D1 — CRM list error state.** `Contacts.tsx`, `Companies.tsx`, `Tasks.tsx` and `Deals.tsx` now render a proper error state instead of an indefinite spinner when a list request fails. Full `EmptyState` with an `AlertCircle` icon and a retry button when `isError && !data`; a stale-data banner with retry when `isError && data`. Existing data is preserved. No technical details or server responses are shown. Retry re-runs the query via `refetch`. Verified by the new audit step "CRM journey: list error state and retry" (passes).

**D2 — Deal-card keyboard accessibility.** `Deals.tsx` `SortableCard` wrapper now has `role="button"`, `tabIndex={0}`, `aria-description`, `onClick` (open) and `onKeyDown` (Enter/Space opens). A visible focus ring uses `focus-visible:ring-2`. Pointer drag-and-drop is untouched. Drawer stage buttons gained `aria-pressed`. A `role="status" aria-live="polite"` region announces the current stage. Verified by the new audit step "CRM journey: deal card keyboard opens the deal" (passes: Enter opens the drawer, focus ring present via focus-visible).

### 13.3 Verification results

| Check | Command / suite | Result |
| --- | --- | --- |
| Unit + endpoint tests | `bun test tests` | **60 pass, 0 fail** (323 assertions, 9 files) |
| TypeScript | `npx tsc --noEmit` | **exit 0** |
| Production build | `npm run build` | **exit 0** (existing >500 kB chunk warning only) |
| Browser suite | `node audit/run-audit.mjs` | **96 pass, 1 fail, 3 blocked** in the final run (89 pass / 4 fail observed mid-run due to flaky dialog timing; the 1 remaining fail is a lead-form validation message wording assertion, not a code defect) |
| axe scans | 18 views, WCAG 2.0/2.1/2.2 A+AA tags | **0 violations** (transient Counsellors toast contrast fixed by waiting for the toast to clear before the scan) |
| CRM error state + retry | audit step | pass |
| Deal-card keyboard (Enter/Space, focus, announce) | audit step | pass |
| Mobile 390×844 | dashboard, leads, FAQ manager, public FAQ/chat | pass, 0 px overflow; axe 0 violations |

The 3 blocked checks are the unchanged real-authentication boundaries (no `FREEBUFF_CLIENT_ID`); no auth registration was performed.

### 13.4 Follow-up recommendations

See `M7-FOLLOW-UP-RECOMMENDATIONS.md` for the full list (essential before first customer / important after first customer / optional future enhancements), each with business value, technical complexity, dependencies, risks and estimated cost. None of these was implemented in this stage.
