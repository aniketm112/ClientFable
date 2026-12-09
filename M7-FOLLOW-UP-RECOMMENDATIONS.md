# M7 — Follow-up recommendations (local only)

This document lists recommended future improvements discovered during the third M7 stage (code review, defect fixes and verification). Nothing here has been implemented. Grouped by priority, each item includes business value, technical complexity, dependencies, risks and estimated cost.

## Essential before first customer

### R1. Real authentication and session handling

- **Business value:** Required to onboard a real business; without it the app runs only as the development identity and cannot be sold.
- **Technical complexity:** Medium. Wire the Freebuff auth client, handle sign-in, session expiry, sign-out and the 401 screen; update the shell and Settings.
- **Dependencies:** Freebuff client ID and app origin; production deployment.
- **Risks:** Auth flows touch every request; regression risk across all pages.
- **Estimated cost:** 3-5 days.

### R2. Staff "Plan & usage" access message

- **Business value:** Staff users currently see a blank page on `/billing` (403 with no explanation); a clear access message avoids confusion and support tickets.
- **Technical complexity:** Low. Render an access-denied state in `Billing.tsx` when the request fails with 403.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 0.5 day.

### R3. Staff "Data & backups" section visibility

- **Business value:** Staff still sees Download/Restore/Clear controls that the server rejects with 403; hiding them reduces confusion and failed attempts.
- **Technical complexity:** Low. Gate the section on the `settings.write` permission in `Settings.tsx`.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 0.5 day.

### R4. `/platform` main landmark

- **Business value:** Improves accessibility and screen-reader navigation for the super admin.
- **Technical complexity:** Low. Wrap the platform content in a `<main>` element.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 0.5 day.

### R5. Loading button accessible name

- **Business value:** A button in its loading state currently loses its accessible name; keeping the label helps screen-reader users.
- **Technical complexity:** Low. Keep the button text and add `aria-busy` instead of replacing content with a spinner.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 0.5 day.

### R6. Toast live region

- **Business value:** Toasts are announced to assistive technology only after this change.
- **Technical complexity:** Low. The toast container already has `role="status"` and `aria-live="polite"`; verify announcement behaviour and add `aria-atomic`.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 0.5 day.

## Important after first customer

### R7. Cross-browser and screen-reader testing

- **Business value:** Confirms the app works for Firefox/WebKit users and screen-reader users.
- **Technical complexity:** Medium. Extend Playwright to Firefox and WebKit; run manual screen-reader checks.
- **Dependencies:** R1 (real auth) for full journeys.
- **Risks:** May surface new accessibility issues.
- **Estimated cost:** 2-3 days.

### R8. Performance and load sanity

- **Business value:** Ensures acceptable response times under load.
- **Technical complexity:** Medium. Add basic load testing and Lighthouse checks.
- **Dependencies:** Production-like environment.
- **Risks:** May require infrastructure changes.
- **Estimated cost:** 2-3 days.

### R9. Dialog `aria-describedby` wiring

- **Business value:** Improves screen-reader context for dialogs.
- **Technical complexity:** Low. The `Dialog` component already accepts `description`; verify it is passed and announced.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 0.5 day.

### R10. Lead rows keyboard opening

- **Business value:** Lead rows are currently mouse-only for opening; a keyboard path exists via the row menu but is not obvious.
- **Technical complexity:** Medium. Add `role="button"` and `tabIndex` to lead rows or improve the row menu discoverability.
- **Dependencies:** None.
- **Risks:** May affect table semantics.
- **Estimated cost:** 1-2 days.

### R11. Error boundary and offline handling

- **Business value:** Prevents white screens on unexpected errors.
- **Technical complexity:** Medium. Add a React error boundary and offline detection.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 1-2 days.

## Optional future enhancements

### R12. Industry-specific flow testing

- **Business value:** Validates labels, stages and seed content for each vertical.
- **Technical complexity:** Medium. Extend the audit with industry-specific journeys.
- **Dependencies:** None.
- **Risks:** Low.
- **Estimated cost:** 2-3 days.

### R13. Performance budgets and Lighthouse CI

- **Business value:** Catches regressions in bundle size and load time.
- **Technical complexity:** Medium. Add Lighthouse CI to the pipeline.
- **Dependencies:** CI setup.
- **Risks:** Low.
- **Estimated cost:** 1-2 days.

### R14. Automated visual regression

- **Business value:** Catches unintended UI changes.
- **Technical complexity:** Medium. Add screenshot comparison to the audit.
- **Dependencies:** Stable test data.
- **Risks:** Flaky on dynamic content.
- **Estimated cost:** 2-3 days.

### R15. Offline/PWA support

- **Business value:** Allows use without network.
- **Technical complexity:** High. Add service worker and caching.
- **Dependencies:** Stable API.
- **Risks:** Cache invalidation complexity.
- **Estimated cost:** 1-2 weeks.
EOF
echo "created"