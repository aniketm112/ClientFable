# First paying customer readiness checklist

Status: **not complete.** Every box must be true before charging a customer. Owner actions are
marked **[owner]**; engineering actions **[eng]**.

## Product and data

- [ ] **[owner]** Approve and apply the reviewed production schema; verify 24 tables.
- [ ] **[owner]** Real sign-in works on the production origin (sign-in → callback → setup → sign-out).
- [ ] **[owner]** Second account cannot see the first account's workspace; foreign header → 403.
- [ ] **[eng]** Automated backup export scheduled daily and stored outside the account.
- [ ] **[eng/owner]** Restore drill completed on production-like data with a timed result.
- [ ] **[owner]** Decide demo data policy: real customer workspaces start empty.
- [ ] **[eng]** Lead/FAQ/seat limits verified with the chosen commercial plan.

## Security and operations

- [ ] **[owner]** `PLATFORM_ADMIN_EMAILS` is the real verified owner address; no placeholder.
- [ ] **[owner]** All secrets set via `wrangler secret put`; none in repo/chat/logs.
- [ ] **[owner]** Cloudflare WAF/rate-limit rules enabled for auth and `/api/public`.
- [ ] **[eng]** CSP added and verified on the production bundle (currently deliberately unset).
- [ ] **[owner]** D1 Time Travel retention confirmed; recovery runbook rehearsed.
- [ ] **[eng]** Audit log reviewed for unexpected platform access.
- [ ] **[owner]** HTTPS custom domain, HSTS active, no `workers.dev` demo exposed unintentionally.

## Commercial

- [ ] **[owner]** Plan prices/limits approved (current catalogue is architecture, not an offer).
- [ ] **[owner]** Payment provider selected and activated **only with explicit approval**.
- [ ] **[eng]** Checkout/webhook/invoice/dunning built and tested in provider sandbox.
- [ ] **[owner]** Refund, cancellation, tax/GST and invoice details decided.
- [ ] **[owner]** Terms of service, privacy policy and data-processing terms published.
- [ ] **[owner]** Support channel and response expectations defined.

## WhatsApp (only if sold as a feature)

- [ ] **[owner]** Meta business verification and app review complete.
- [ ] **[owner]** Permanent token, WABA id, phone number id and app secret configured.
- [ ] **[owner]** Approved templates exist; template sending and 24-hour window logic implemented.
- [ ] **[owner]** Opt-in evidence and STOP handling process agreed.
- [ ] **[owner]** Sending flag enabled only after a supervised test to an owner-controlled number.

## Launch

- [ ] **[owner]** Final deployment approval.
- [ ] **[owner]** Supervised first-customer onboarding with a rollback plan.
- [ ] **[eng]** Post-launch checks: health, errors, sign-in, backup, public FAQ, limits.
- [ ] **[owner]** Written confirmation that production checks passed; only then declare ready.
