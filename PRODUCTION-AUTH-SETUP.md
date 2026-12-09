# Production Authentication Setup (workers.dev acceptance origin)

Date: 2026-12-07
Status: instructions only. Nothing was registered, no variable was added, nothing was deployed.

This uses the Worker's `workers.dev` hostname as the **initial private acceptance origin**. A custom
domain later means re-registering with the new redirect URI and changing `APP_ORIGIN` — a two-command
change, planned for before the first paying customer.

## 1. Know the exact origin first

The Worker name is `leadpilot-prod` (`wrangler.prod.jsonc`), so the origin is:

```
https://leadpilot-prod.<your-workers-subdomain>.workers.dev
```

Find `<your-workers-subdomain>` in the Cloudflare dashboard (Workers & Pages → the Worker → its URL)
or from `npx wrangler whoami`. Treat the dashboard value as authoritative. The origin must match
**exactly** later: `https`, no trailing slash, no path. `APP_ORIGIN` is never derived from the
request `Host` header, so a mismatch produces 401s and a failed callback rather than a silent
downgrade.

## 2. Deploy once, without auth variables

This is safe: with no client id the app reports `auth: "off"` and every private API returns 401.
The point is to confirm the real URL printed by Wrangler before registering it.

```bash
npm run build
npx wrangler deploy --config wrangler.prod.jsonc
```

The command prints `Deployed leadpilot-prod triggers: https://leadpilot-prod.<subdomain>.workers.dev`.
Copy that origin. (If you would rather register first, use the origin you read from the dashboard —
both orders work; the callback must simply match what is deployed.)

## 3. Register the production client

Run this **while signed in to Freebuff as the project owner**. It is idempotent: re-run it whenever
the origin changes.

```bash
npx @freebuff/auth register --project leadpilot --name "LeadPilot" \
  --environment production \
  --redirect-uri https://leadpilot-prod.<subdomain>.workers.dev/auth/freebuff/callback
```

Flags verified against `@freebuff/auth@0.1.0` in this repo: `--project`, `--name`,
`--environment` (`production|development`), `--redirect-uri` (repeatable). The callback path is
always `/auth/freebuff/callback` on the canonical origin.

It prints only public values: `FREEBUFF_CLIENT_ID`, the issuer, and the registered redirect URI.
There is no client secret and no session secret — do not look for one, and do not paste a CLI or
platform token anywhere.

Use the **same project slug** for this project's environments so user ids stay stable, and never
point production at the development client.

## 4. Add the public variables

Edit `wrangler.prod.jsonc` (this is a configuration change and needs your approval):

```jsonc
"vars": {
  "ENVIRONMENT": "production",
  "SCHEMA_AUTO_MIGRATE": "false",
  "FREEBUFF_CLIENT_ID": "<printed by the register command>",
  "FREEBUFF_ISSUER": "https://freebuff.com/oidc",
  "APP_ORIGIN": "https://leadpilot-prod.<subdomain>.workers.dev"
}
```

- `FREEBUFF_CLIENT_ID` and `APP_ORIGIN` are required for auth to activate.
- `FREEBUFF_ISSUER`: use the value the register command prints. If it prints none, omit the key —
  the SDK's default issuer applies. (The value shown above is the expected production issuer; treat
  it as an assumption until the command confirms it.)
- Both auth values are public. Do not use `wrangler secret put` for them, and do not add a secret
  that the SDK does not ask for.

Then deploy again:

```bash
npx wrangler deploy --config wrangler.prod.jsonc
```

## 5. Verify (before any real data exists)

| Step | Command / action | Expected |
| --- | --- | --- |
| Auth mode | `curl -s https://<origin>/api/auth/status` | `{"mode":"freebuff","database":true,"files":false}` |
| Signed out | `curl -s -o /dev/null -w '%{http_code}' https://<origin>/api/me` | `401` |
| Sign-in link | open `https://<origin>/auth/freebuff/signin?returnTo=/` | Freebuff sign-in, then back to the app |
| Session | DevTools → Application → Cookies | session cookie is `HttpOnly`, `Secure`, `SameSite=Lax`; no token in `localStorage` |
| Identity | `GET /api/me` in the browser console after sign-in | `user.email` is your verified address, `platformRole` as bootstrapped |
| CSRF block | `curl -s -o /dev/null -w '%{http_code}' -X POST -H "Origin: https://evil.example" https://<origin>/api/leads` | `403` (same-origin check runs before authentication) |
| Auth required | `curl -s -o /dev/null -w '%{http_code}' -X POST -H "Origin: https://<origin>" https://<origin>/api/leads` | `401` (correct origin, no session) |
| Sign out | use the UI sign-out (a POST), then reload `/api/me` | `401` |

The same-origin rule is strict: `isSameOriginRequest` accepts only an `Origin` equal to
`APP_ORIGIN`, or `Origin: null` with `Sec-Fetch-Site: same-origin`. Scripts must send the matching
`Origin` header; plain `curl` without one gets 403 on any POST/PATCH/DELETE.

## 6. `workers.dev` caveats

- **No WAF zone.** Cloudflare WAF rules apply to a zone you control, not to `workers.dev`, so the
  only abuse protection is the per-isolate limiter. Fine for private acceptance with known testers;
  not fine for a public paid launch.
- Cloudflare's terms treat a `workers.dev` hostname as a Free-plan/hobby deployment. Use it for
  acceptance only and move to a custom domain before charging money.
- The Free plan allows 50 D1 queries per Worker invocation and 500 MB per database; a `db.batch()`
  counts as one query, so normal requests and seeding fit.
- Changing origin later requires: re-run `register` with the new `--redirect-uri`, update
  `APP_ORIGIN`, redeploy, and sign in again (existing sessions are bound to the old origin).

## 7. Do not do these

- Do not register the production client with an `http://` origin or a `localhost` origin.
- Do not put a development client id in `wrangler.prod.jsonc`.
- Do not create or paste a client secret, API token, CLI token or `FREEBUFF_TOKEN`.
- Do not hand-edit or `wrangler versions` roll the deployment while signed-in testers are active
  without telling them; sessions survive, but a broken `APP_ORIGIN` will sign everyone out.
