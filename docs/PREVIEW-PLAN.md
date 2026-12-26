# Voiceover Studio Finder preview implementation plan

## Release boundary

Use dev-1 for reliability and performance review. Build dev-2 directly on the accepted dev-1 commit so visual differences can be reviewed separately. Both are private Vercel previews of the same source snapshot. Keep main, customer traffic, domain aliases and production configuration unchanged. No production release or migration is included. Matt and the client must approve major changes before release.

## Prepare and isolate

1. Compare the local revision with main and the ready production deployment. Use separate worktrees.
2. Compare Vercel database targets with local configuration by host without logging secrets. Use a read-only PostgreSQL snapshot, preserve the prior development schema, and verify table counts in the refreshed development database and each separate preview copy.
3. Give each review branch a dedicated database role and auth secret. Require Vercel Authentication for previews and exclude indexing. Disable payment, delivery, cron and external management integrations. Keep review access details outside Git.
4. Treat copied records as private. A snapshot is a point in time. Refresh deliberately before a future acceptance cycle. Retire review copies and access credentials after sign-off under a separate approved cleanup.

## Phase 1 • Reliability and trust

- Require affirmative analytics consent at the client and API. Strip query data and provide preferences. Test without a choice, both refusals and acceptance.
- Separate Maps credentials and use a transient geocoding fallback for typed location searches. Test a radius, zero coordinates and provider failure.
- Make Stripe receipts retryable with atomic claims, stale recovery and a completion check. Exercise concurrency, renewal, cancellation, newer entitlements and interrupted delivery using fixtures only. Never replay historic events during review.
- Isolate preview sign-in and skip unconfigured providers. Keep authentication state checks. Reduce noisy logs, retry temporary Sentry read failures and distinguish missing membership context from a payment failure.
- Check database waits and callback groups again only after any later approved rollout. These previews cannot prove production incident resolution.

## Phase 2 • Performance and discovery

- Share publication rules and paged candidate reads across API and browse. Select full details for requested cards, keep public location precision and tier filtering, preserve default daily order and support explicit ordering. Test more than 500 fixtures.
- Scope Maps to its consumers and share one script. Aggregate community statistics in PostgreSQL with a short cache and suppress failed totals. Keep the preferred listing and rotate eligible cards.
- Render the sitemap from current publication data. Compare profile coverage and check visibility rules. Verify the upgraded Next.js patch line against the existing application.
- Deploy dev-1 and check access denial, directory count, representative searches, sitemap, home, signup and sign-in. Check that production still points at its original deployment.

## Phase 3 • Experience review on dev-2 only

Preserve the client's identity and journey. Refine the mobile hero, consent layout, accessible radius and map controls, filter actions, empty states, profile navigation, motion and signup explanation. Inspect desktop and narrow screens. Compare both versions side by side before accepting any visual change.

## Phase 4 • Quality and growth on dev-2 only

Add automated validation for code, tests, build, dependencies and representative public routes. Record a repeatable review for regional discoverability, signups, membership conversion, performance and operating costs. Avoid fabricating landing pages or conversion results from a snapshot. Document operational checks requiring live provider data.

## Acceptance and rollback

Run application type checking, source lint, isolated unit tests and Vercel builds. Compare preview aliases to their branch SHAs. Verify public browse parity and absence of Maps on non-map routes. Check the consent endpoint only against the copies. Hold approval for real payments, outbound messaging, production auth and broad changes until separately tested. A failed preview can be withdrawn or superseded on its branch without promoting either commit. Never import review writes back into production.

## Repeatable review on dev-2

- Use Node 22 or 24. Run npm ci, npm run type-check, npm test and npx eslint src. The pull-request workflow also checks the lockfile for critical runtime advisories and builds with inert credentials. Do not supply production secrets to CI.
- Run node scripts/review-browser.cjs dev-1 and repeat for dev-2. Use an authorised Vercel session in a private Playwright storage state file outside the repository and set VSF_REVIEW_STATE to its path. Checks exercise the challenge, mobile width, tracked requests after refusal, map markers, filter count parity and sign-up availability without creating accounts.
- Run node scripts/review-snapshot.cjs with the relevant preview-only DATABASE_URL. It refuses other database names and roles. The report reads aggregate counts only. Compare geocoded coverage, signups and verified accounts, overdue job leases and failed receipts. A zero queue does not establish successful scheduled execution.
- For performance reviews, run Lighthouse CI locally against an isolated server on port 4000. Reports stay on disk. Record median results across three runs and compare like devices and consent states. Preview map tiles and private image delivery differ from production. Do not treat these timings as production field metrics.
- For discoverability, compare the usernames in search map markers to sitemap profile paths. Investigate any missing URL, verify preferred canonical origins, and review regional demand and contact success before adding location pages.
- Before any release, test Google Maps and Places on an allowed hostname. Public review maps use Leaflet with OpenStreetMap tiles and review city suggestions from the snapshot. Typed radius searches can use the existing Mapbox integration. Verify the separate server geocoding credential on an approved environment. Client decisions on tier behaviour, placement and the proposed visual changes remain authoritative.
- Require an isolated test-mode checkout and webhook replay, controlled email sink, overlapping scheduled job tests, consent withdrawal, a supported-device walkthrough and a restore rehearsal before production sign-off. Compare revenue and entitlements using the provider ledger. Never infer customer impact from error counts alone.


## Dev 3 · Phases 5 to 8

Dev 3 extends Dev 2. Production, Dev 1 and Dev 2 remain separate. Bind its own reviewed copy and random auth secret before building. Vercel authentication and NEXT_PUBLIC_REVIEW_BUILD=1 are required. VSF_REVIEW_READ_ONLY=1 enables the selected admin GET routes under their usual app-level authorisation. Grant only SELECT to the review database role. Clear copied passwords, verification and reset tokens, OAuth account records and sessions before exposing the copy. A dedicated synthetic admin can inspect the review. Do not restore customer credentials.

- Phase 5 covers test credentials, dependency fixes, public FAQ reads, encoded profile paths, mobile consent and image filenames. Rotate any exposed credentials separately with the owner. Never commit test credentials.
- Phase 6 covers admin reporting, navigation, pagination, template recovery and accessible controls. Dashboard payment amounts are grouped by original payment date, not refund date.
- Phase 7 uses disposable local fixtures for write workflows. Use TEST_DATABASE_URL with the exact loopback fixtures required by each suite. Test both annual and single-payment Stripe sandbox prices. Keep outgoing email, live keys, Stripe mutations and scheduled jobs disabled on the hosted snapshot. Do not replay historical transactions.
- Phase 8 checks browser behaviour across sizes, private access, FAQ and sitemap coverage, admin reads, images and consent. Record the actual deployed commit and compare against the production alias independently.

Use VSF_TEST_ADMIN_EMAIL and VSF_TEST_ADMIN_PASSWORD only with isolated browser test accounts. Legacy seed scripts require VSF_SEED_PASSWORD. A browser Maps key must be restricted to approved preview origins. Use a separate credential for server geocoding. Retain alternate preview tiles and location suggestions when these credentials are unavailable.

## Dev 3 writable admin review

The writable sandbox supersedes the read-only walkthrough above only for Dev 3. It requires VSF_SANDBOX=1, VSF_REVIEW_READ_ONLY=0, a branch-only database writer and isolated authentication settings. Its two approved logins are a point-in-time match to the existing admin accounts. They do not sync automatically. Revoke a reviewer by deleting their Dev 3 login row and removing their Vercel preview permission. Refresh the scoped verifiers when the corresponding credentials change. Never put production connection strings into this branch.

Use /admin/review to inspect captured mail, process a queue batch and generate a test payment for the regular refund form. Shared changes persist. Images are stored in the preview database. Sentry sync, live delivery, scheduled jobs, registration and customer billing routes stay closed. A rollback can point the preview alias at the previous read-only deployment. Leave its bindings separate.
