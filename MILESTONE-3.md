# Milestone 3 — FAQ management, public FAQ page/chatbot and WhatsApp Cloud API preparation

Status: implemented and tested locally. **Sending is disabled, nothing was sent to Meta, no paid
service was activated and nothing was deployed.** The public FAQ page is enabled for the local
demo workspace only.

## 1. Features completed

### FAQ lifecycle and approval

- Every FAQ now has a category, question, answer, free-text keywords, language, source
  (manual/import) and a status: **pending**, **approved** or **archived**.
- FAQs created by a Business Admin can be saved as approved, or as pending for review.
- Imported answers are **always pending**. Only a Business Admin can approve, archive,
  reopen or delete (`kb.write`); Staff have read-only access to the FAQ list.
- Status changes and imports are written to the audit log (`faq.created`, `faq.approved`,
  `faq.archived`, `faq.imported`, `faq.public_enabled/disabled`).
- The internal assistant and the public chatbot both use **approved answers only**; archived
  and pending answers are never served or suggested.
- `/faq` is a dedicated manager: status tiles, search, category, inline approval, edit
  dialog, archive, delete and import history summary. Settings keeps its answer editor and
  links to the new page.

### Excel/CSV import (client parse, server re-validation)

- `.xlsx`, `.xls` and `.csv` accepted. The browser reads the spreadsheet with SheetJS
  (`xlsx`, the only new dependency) and CSV is parsed without a library.
- Header row detection for Question/Answer/Category/Keywords/Language, with manual column
  mapping; preview of the mapped rows and their validity before anything is sent.
- The server validates every row again: question (1–300 chars) and answer (1–4,000 chars)
  required, category defaults to General, keywords are normalised, language restricted,
  **2,000 row limit**.
- Duplicate questions are skipped case-insensitively, both against existing entries and
  within the file. Accepted rows are written in batches of 30 as `pending`; the import is
  recorded in `faq_imports` with its filename and a row-level error report (max 200).
- The result screen shows inserted / duplicates / invalid counts and why each skipped row
  was rejected. Nothing is published by an import.

### Public FAQ page and chatbot

- Opt-in per workspace (**Settings / FAQ manager → Public FAQ page**). Enabling generates a
  stable, unguessable slug (`name-xxxxxx`); disabling takes the page offline immediately
  while retaining the slug for re-enabling.
- `/faq/:slug` is a standalone public page: no session, no workspace shell. It shows the
  business name, industry label, contact details and approved FAQs with search, category
  filters and expandable answers.
- The embedded chatbot matches the visitor's question locally against the same approved
  entries (keywords weighted highest, then question, category, answer). When nothing matches
  it says so and offers the business's contact details — it never invents an answer.
- Security: the public API only ever selects `status = 'approved'`, requires
  `public_faq_enabled = 1`, excludes suspended businesses, returns no leads, notes, pending
  text or internal ids beyond FAQ ids, and rate-limits the chatbot to 30 questions per
  minute per slug+IP (best-effort per isolate). GET responses are cacheable for 60 seconds;
  chatbot responses are `no-store`.
- Responses are tenant-scoped by the slug's workspace id; a slug from workspace B can never
  read workspace A's answers (verified in tests).

### WhatsApp Cloud API — prepared, inactive

- New tables `whatsapp_accounts` (one per workspace) and `wa_inbox` (inbound messages).
- **Settings → WhatsApp → Cloud API connection** stores the WABA ID, phone number ID,
  display phone and system-user access token. The token is encrypted with AES-GCM using the
  Worker secret `WHATSAPP_TOKEN_KEY` (base64, 32 bytes); without that secret the server
  refuses to store a token. The token is never returned by any endpoint.
- `wa_queue` now tracks `wa_message_id`, `sent_at`, `error`, and statuses
  queued → approved → sent → delivered/read/failed.
- A complete sender exists (`POST /whatsapp/send/:id`) but is inert unless the owner sets
  `WHATSAPP_SEND_ENABLED=true`; without it the endpoint returns 409 and makes no network
  call. It additionally requires stored credentials, human approval and recorded consent.
- The webhook verifies `X-Hub-Signature-256` with `WHATSAPP_APP_SECRET`, maps
  `phone_number_id` to a connected workspace, stores inbound messages in `wa_inbox`
  (deduplicated) and applies delivery/read/failure receipts to the queue. Payloads for
  numbers no workspace has connected are acknowledged and ignored.
- The UI continues to state plainly that messaging is not live. No test message is sent.

## 2. Files

**New:** `src/worker/faq-match.ts`, `src/worker/routes/public.ts`,
`src/worker/whatsapp-crypto.ts`, `src/worker/whatsapp-webhook.ts`,
`src/app/pages/Faq.tsx`, `src/app/pages/PublicFaq.tsx`,
`src/app/components/PublicFaqCard.tsx`, `src/app/components/WhatsAppConnection.tsx`,
`tests/faq-match.test.ts`, `MILESTONE-3.md`.

**Modified:** `src/worker/db.ts` (KB columns/status index, `faq_imports`, `whatsapp_accounts`,
`wa_inbox`, queue columns, `mapKbEntry`), `src/worker/routes/assistant.ts` (workflow, import,
matcher), `src/worker/routes/whatsapp.ts` (connection, sender, statuses),
`src/worker/routes/workspace.ts` (public FAQ toggle + profile fields),
`src/worker/index.ts` (public mount, webhook processing), `src/worker/env.ts` (WhatsApp
settings), `src/shared/types.ts`, `src/app/App.tsx` (public route bypasses the gate),
`Shell.tsx`, `Settings.tsx`, `Assistant.tsx`, `WhatsApp.tsx`, `lib/api.ts`,
`package.json`/lockfile (`xlsx@0.18.5`), `README.md`, `DEPLOYMENT.md`.

## 3. Database migrations

Additive and idempotent, applied by the runtime schema:

| Change | Notes |
| --- | --- |
| `kb_entries.keywords/status/language/source` | Existing rows default to approved/manual/en, so demo answers keep working |
| `faq_imports` | Import history and row-level error report |
| `workspaces.public_faq_slug/public_faq_enabled` | Off by default |
| `whatsapp_accounts` | Encrypted token only; unique phone number index |
| `wa_inbox` | Unique `(workspace_id, wa_message_id)` |
| `wa_queue.wa_message_id/sent_at/error` | Delivery tracking |

The first version of this milestone added an index on `kb_entries(status)` in the create
batch; on an existing database that index runs before the new column exists and made every
request fail. It was removed (and the public route now ensures the schema before its first
query), which is why the first integration run returned 500s.

## 4. Tests and results

- `npx tsc --noEmit` → **exit 0**
- `bun test tests` → **17 passed, 0 failed** (adds six matcher tests: exact, keyword
  synonyms, unmatched, unrelated-but-overlapping words, empty knowledge base, related
  suggestions)
- `npm run build` → **exit 0**
- `bun run /tmp/leadpilot/m3.test.ts` → **35 passed, 0 failed**:
  - public page is opt-in, unknown/disabled slugs return 404, enabling creates a slug;
  - public page shows only approved answers and business contact, never pending text;
  - chatbot answers from approved entries and refuses pending ones with contact guidance;
  - import: 1 inserted pending, 2 duplicates (existing + within file), 1 invalid; nothing
    published until approval; imported row is `pending` + `source=import`;
  - approving makes it public and answerable; archiving removes it from page and chat;
  - a second workspace has its own empty public FAQ, cannot answer with the first
    workspace's content, and cannot read its FAQ list (403);
  - disabling takes the page offline; re-enabling reuses the slug;
  - WhatsApp: not connected/sending disabled at start; credentials stored encrypted;
    token and cipher never returned; send endpoint 409 `sending_disabled`; invalid IDs 400;
    webhook 503 without credentials; FAQ actions present in the platform audit log.
- Browser: `/faq` rendered 14 demo answers with status tiles and the public-page card;
  enabling produced `http://127.0.0.1:5173/faq/sunrise-academy-9662e4`; the public page
  rendered and its chatbot answered "What is the admission process?" from the approved
  source with no console errors.

Not tested: real Meta Cloud API calls (deliberately disabled; no credentials and no spend),
production auth/public-origin flow, and the actual `.xlsx` binary path in a browser (the
parser is bundled and the import endpoint is covered; CSV-equivalent data was exercised
through the API). The spreadsheet picker uses the same `previewed rows → server` contract.

## 5. Security review

- Public endpoints mounted before authentication and use no tenant header; scope comes only
  from the enabled slug. They never expose pending/archived entries, leads or notes.
- Every private FAQ/import mutation still passes `kb.write`; the WhatsApp connection
  requires `settings.write`; the sender requires it too.
- Tokens encrypted at rest (AES-GCM, random IV per token), never logged or returned.
  Decryption failure is reported without leaking ciphertext.
- Webhook signature is HMAC-SHA256 with constant-time comparison; unknown phone numbers are
  ignored rather than guessed.
- Rate limiting is best-effort per isolate and documented as such (a hard global limit needs
  a Durable Object or Cloudflare WAF rule).
- No secrets in the repository; `WHATSAPP_TOKEN_KEY` was generated for `.dev.vars` only
  (gitignored) to exercise encrypted storage locally.

## 6. Limitations

1. No WhatsApp message is actually sent; production activation needs your Meta app, WABA,
   phone number, permanent token, app secret and approved templates, plus setting
   `WHATSAPP_SEND_ENABLED=true`. Template message sending (as opposed to free-form text)
   still needs to be added before real outbound messaging, because Meta requires templates
   outside a 24-hour customer window.
2. No email is sent for invitations or FAQ approvals.
3. Public chatbot matching is lexical (English tokenisation); Hindi/other-language questions
   work only when the answer is in that language and words overlap. The `language` field is
   stored and can filter, but there is no translation and no LLM.
4. Import accepts up to 2,000 rows per file and reports at most 200 errors; there is no
   background job for very large sheets.
5. Slug is permanent once generated (renaming the business does not change it) and there is
   no custom domain per business yet.
6. Rate limiting is per isolate, not global.
7. Existing demo FAQ rows became approved automatically (they were already published to the
   internal assistant); that is intentional and preserves the demo.

## 7. Owner actions

1. **Nothing required now.** Everything above runs locally without paid services.
2. Before real WhatsApp: create the Meta app/WABA, verify the number, generate a permanent
   system-user token, set `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`,
   `WHATSAPP_TOKEN_KEY` (`openssl rand -base64 32`) and later `WHATSAPP_SEND_ENABLED=true`
   in the Worker environment (never in chat), then register the webhook URL in Meta.
3. Decide whether the public FAQ page should be offered on every plan, and whether a custom
   subdomain is needed.
4. Deploy and production checks still require your approval.
