# Super Admin Bootstrap and Verification

Date: 2026-12-07
Status: procedure only. No secret was set and no production account exists.

## Rule

The platform Super Admin is granted **only** by an explicit allow-list, never by being the first
person to sign in, and only to an email Freebuff reports as verified:

- `PLATFORM_ADMIN_EMAILS` — comma-separated verified email addresses.
- `PLATFORM_ADMIN_SUBS` — optional, comma-separated Freebuff user ids (use if you change email).

`alex@yourcompany.com` in the local `.dev.vars` is a **placeholder for loopback development only**.
It must never be the production value.

Enforcement lives in `ensureUser` (`src/worker/tenant.ts`): `super_admin` requires the sub or the
verified email to match; an unverified email never matches; a user with no match gets `none`.

## 1. Set the allow-list (owner action, hidden prompt)

Run this yourself; the value is never echoed, logged or stored in the repo:

```bash
npx wrangler secret put PLATFORM_ADMIN_EMAILS --config wrangler.prod.jsonc
```

Paste **your verified Freebuff email** (lowercase, one address unless you need a second operator).
Secrets are available to subsequent requests without a redeploy.

Optional, for a second operator or an address change:

```bash
npx wrangler secret put PLATFORM_ADMIN_SUBS --config wrangler.prod.jsonc
```

Order matters only for the audit trail: setting the secret **before** the first sign-in records
`platform.admin_bootstrapped` when the user row is created. Setting it afterwards still promotes on
the next request, but no bootstrap audit entry is written for the promotion — verify through the
platform UI instead.

## 2. First sign-in

1. Open `https://<origin>/auth/freebuff/signin?returnTo=/platform`.
2. Sign in with exactly the allow-listed address, using the same identity provider Freebuff reports
   as verified (Google/GitHub/Apple as configured on that account).
3. You land in the app with a personal workspace provisioned on first use.

## 3. Verify

| Check | How | Expected |
| --- | --- | --- |
| Platform role | browser console: `await (await fetch('/api/me')).json()` | `platformRole: "super_admin"`, `role: "business_admin"` in your own workspace |
| Platform page | open `/platform` | overview loads; workspace and user lists render |
| Bootstrap audit | `/platform` → audit, or a read-only query (below) | `platform.admin_bootstrapped` for your sub |
| Create a business | `/platform` → create workspace, with an admin email | `201`, workspace listed as `active`, invite row `pending` |
| Negative — non-listed account | sign in with a second Freebuff account | `403 workspace_pending`; `/api/platform/*` returns `403` |
| Negative — viewer in a tenant | as super admin open the created workspace | read-only `viewer`; a write returns `403`; `platform.workspace_accessed` is audited |

Optional read-only confirmation (this is a production read and needs your approval):

```bash
npx wrangler d1 execute leadpilot-prod-db --config wrangler.prod.jsonc --remote \
  --command "SELECT email, platform_role, email_verified FROM users WHERE platform_role = 'super_admin'" -y
```

Expected: exactly your address, `super_admin`, `1`.

## 4. Revocation (important)

Removing an address from `PLATFORM_ADMIN_EMAILS` **does not demote an existing super_admin** — the
allow-list only grants. `ensureUser` keeps an existing `super_admin` role. To revoke:

1. Sign in as another super admin and use `/platform` → user → set platform role to `none`
   (the API refuses to remove the last remaining super admin, and refuses self-demotion), or
2. with explicit approval, a targeted `UPDATE users SET platform_role = 'none' WHERE sub = ?`
   against production.

Then remove the address from the secret so the next sign-in does not re-grant it.

## 5. Recovery scenarios

| Situation | Fix |
| --- | --- |
| Signed in before setting the secret | set the secret (or add `PLATFORM_ADMIN_SUBS`), reload `/api/me` |
| Email changed / unverified at Freebuff | use `PLATFORM_ADMIN_SUBS` with your user id |
| Locked out, no other admin | set `PLATFORM_ADMIN_EMAILS` to a verified address you can sign in with, then sign in; no database edit needed |
| Two admins, one compromised | the other admin demotes via `/platform`, then remove the address from the secret |
| Secret set but role is `none` | confirm the address is exactly the verified one and that `email_verified` is true for that Freebuff account |

## 6. Never

- Never promote the first user automatically; the code deliberately does not.
- Never paste the email into a public issue, a commit, or chat; use the hidden prompt.
- Never create a second super admin "just in case" without also recording who it is — every
  super admin can read every tenant.
- Never test suspension or demotion on your only admin account.
