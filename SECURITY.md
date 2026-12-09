# Security review — Stage 2

Local review of the code and configuration. This is not a penetration test and does not
certify production.

## Controls verified in code/tests

- **Tenant isolation:** workspace id is resolved server-side from membership; client
  `x-workspace-id` is validated and foreign values return 403. Lead lookups are scoped by
  workspace and return 404 across tenants. Platform cross-tenant access is read-only and
  audited. Verified by local regression checks.
- **Authorization:** role permissions enforced by middleware for writes, members, data
  reset/export, settings, billing and platform. Unknown roles are denied.
- **Authentication:** real `@freebuff/auth` when configured; loopback-only dev identity,
  never on a deployed origin; no first-user promotion. Production auth remains unverified.
- **Public endpoints:** only approved FAQ entries for an enabled slug; no leads, notes,
  pending answers or billing/plan details; per-IP chatbot limit; generic error when the
  workspace's monthly question allowance is exhausted.
- **Secrets:** WhatsApp token AES-GCM encrypted at rest, never returned; webhook HMAC compared
  in constant time; no provider keys in client code; production config contains no secrets.
- **Mutations:** same-origin checks; API responses default to `private, no-store`.
- **Migration safety:** production requests cannot migrate; health probe is read-only.
- **Headers:** nosniff, frame denial, referrer policy, permissions policy, HSTS in production.
- **Rate limiting:** 300/min per IP on `/api/*`, 20/min per slug+IP on public asks, webhook
  exempt for Meta retries.

## Residual risks

| Risk | Severity | Action |
| --- | --- | --- |
| Rate limits are per isolate, not global | Medium | Add Cloudflare WAF/rate-limit rules |
| No CSP yet | Medium | Define and test against the production bundle |
| Production auth/Super Admin not exercised | High | Complete before launch |
| Restore is admissions/FAQ-only and capped | Medium | Test with real data size; add streaming/queue if needed |
| No scheduled backups/alerts | High | Add before charging |
| No payment provider, invoices or tax handling | High for billing | Build in sandbox after provider approval |
| WhatsApp templates/24-hour window absent | High if sold | Do not enable sending |
| No email verification for invites | Medium | Invites match verified sign-in address; add delivery later |
| Audit log retention not configured | Low-Medium | Set retention/export policy |

## Reporting

Security issues should go to the owner privately. Do not include customer personal data or
credentials in tickets, chat or screenshots.
