# Shopify public launch progress — 7 December 2026

## Implemented and deployed to staging

- Existing online-token order lookup retained; no Shopify tokens stored.
- Added owner-initiated store/workspace link requests, hashed 256-bit one-time codes with ten-minute expiry, explicit standalone workspace sign-in and confirmation, owner-only disconnect, and uninstall/shop-redaction cleanup.
- Workspace is derived from authenticated active admin identity, never caller-supplied workspace IDs or email matching against Shopify.
- Added an admin-only workspace/order context endpoint requiring both identities and the persisted matching link. This is interactive only; it does not provide unattended AI/background order access.
- Added a cleanup handler and cron configuration for expired requests and receipt metadata older than 30 days. The live schedule has NOT been enabled.
- Applied migration 0002 to the existing isolated `novaradesk-shopify-staging` D1 database through Cloudflare Console (success confirmed).
- Deployed standalone bundle as staging version `299a774a`. Cloudflare health returned status ok. Embedded development-store app returned orders #1001 (PENDING/UNFULFILLED, USD 10) and #1002 (PAID/FULFILLED, USD 0).
- Verified the new connection UI reports `Workspace connection is not configured` when clicked, and does not bypass the missing binding.

## Prepared, not enabled

- Internal-only staging identity adapter, schema and configuration under identity/. It verifies real Google RS256 signatures, audience, issuer, expiry, verified Gmail ownership, an explicit admin allowlist, immutable Google subject binding and a server-selected staging workspace. Unknown users cannot self-enroll. This adapter is for staging tests, not a production workspace directory.
- Adapter is not deployed, has no identity D1 database, contains no user allowlist and is not bound to the Shopify Worker. Google authorized origin and client ID configuration are pending.
- New service access / test admin enrollment requires owner authorization before enabling. No production identity or customer database is used.

## Validation

66 local tests passed under Node 24, including RSA signature tests, cross-workspace denial, expiry/replay, owner checks, unknown/blocked identity rejection, uninstall and retention. Syntax and standalone bundle/browser-script compilation passed.

Live evidence covers health, existing order retrieval and the safe disabled connection state. It does not prove Google popup behavior, service-binding identity, live successful linking, restricted staff, actual compliance deliveries, uninstall/reinstall, or App Store approval.

## Remaining launch gates

1. Authorize and configure the isolated staging identity adapter, Google authorized origin, approved test Gmail and test workspace. Run a real dual-approval link and cross-store tests.
2. Build the actual NovaraDesk ticket/order UI and tenant-safe integration; current staging link stores a test workspace association only.
3. Implement unattended AI order lookup using expiring offline tokens and encrypted refresh-token storage, customer verification and minimal disclosures. Do not expose order results solely from an order number or public shop query.
4. Add and validate a theme app embed connecting to the correct verified workspace; no generic production chatbot hardcoded into a merchant theme.
5. Confirm compliance webhook subscriptions are registered; test real signed delivery, retries, uninstall/reinstall and deletion across every integration data store. Enable the retention schedule after approval.
6. Implement and test Shopify App Pricing entitlements using owner-approved plan definitions. No external app checkout or paid plan enabled.
7. Publish reviewed privacy/support/deletion information; produce real screenshots and reviewer instructions; pass Shopify automated checks.
8. Owner approval before public submission or any production rollout.

No live NovaraDesk application, production database, Instagram configuration or billing was changed. No App Store submission or merchant charge was made.


## Follow-up deployment — 7 December 2026

This section supersedes the earlier “not deployed” notes for the identity adapter.

- Owner approved the isolated staging Google sign-in service and test-admin enrollment.
- Created Cloudflare Worker `novaradesk-identity-staging`. Disabled the public workers.dev URL; preview URLs were also off. No custom domain or route was added.
- Created NEW D1 `novaradesk-identity-staging`, database ID `96745712-bedb-43d6-b315-98c600250121`. Executed identity/schema.sql and inserted only the owner's approved test-admin entry for workspace `novara-shopify-staging`; console confirmed successful execution. No production identities copied.
- Selected that exact database as identity Worker binding `DB`, added the binding and clicked Deploy. The database selector was explicitly checked before saving; production and other demo databases were not selected for the saved binding. Remote binding behavior is still untested.
- Disabled invocation logging on the new identity service and applied the configuration before transmitting any real sign-in credential.
- Configured public GOOGLE_CLIENT_ID using the existing NovaraDesk Web Google client. No OAuth secret or new private key was created or copied.
- Added `https://novaradesk-shopify-staging.rishi-rana96.workers.dev` to that client's Authorized JavaScript origins and saved; Google returned to Credentials. Existing origins were retained. Google propagation and real sign-in remain unverified.
- Deployed identity/worker.js via the Cloudflare editor. Clipboard round-trip matched the tested source exactly; active version `6a29f296` was observed.
- Browser timed out while opening Add variable on the SHOPIFY staging Worker. Do not assume that GOOGLE_CLIENT_ID was added there or that NOVARA_IDENTITY was bound: neither was verified or completed.
- Browser recovery also timed out. No successful live workspace link has been claimed. No additional production deployment, scope expansion, merchant billing, retention schedule activation or App Store submission.

Next: reconnect to Chrome; verify the new identity service binding/settings; add GOOGLE_CLIENT_ID and NOVARA_IDENTITY service binding on the Shopify staging Worker; test the approved Google sign-in and explicit connection consent. Existing permission for this exact staging setup remains valid; do not ask again unless scope changes.
