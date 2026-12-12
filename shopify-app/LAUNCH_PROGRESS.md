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


## Verified continuation — 12 December 2026

- Opened the existing installed app in the development store. The persisted link showed **Workspace connected** on first load; the final confirmation from 7 December completed successfully.
- Confirmed both development orders still load. No reconnect, uninstall or data reset was needed.
- Implemented `/api/workspace/session` to validate the Google-authenticated active workspace administrator, persisted store/workspace association and the Shopify staff member's current `read_orders` scope.
- Added embedded Google sign-in and clear-access controls. After verification the existing order form uses `/api/workspace/orders`, requiring both identities on every lookup. Google credentials remain in page memory, never localStorage, URLs or D1. This remains an interactive admin-only bridge; unattended AI access is not implemented.
- Synced Wrangler staging configurations with the actual GOOGLE_CLIENT_ID, NOVARA_IDENTITY binding and separate identity database. Commented out the proposed retention trigger because no live schedule was authorized or enabled.
- 69 tests pass, including three new session boundary checks. Worker/bundle/browser-script syntax checks pass.
- Deployed tested bundle to isolated Shopify staging; clipboard round-trip exactly matched the tested bundle. Observed active version `fb167d2c`.
- Real embedded Google sign-in using the approved account succeeded. UI reported **Workspace access verified for novaradesk-staging.myshopify.com**; order #1002 returned PAID/FULFILLED, USD 0, through the dual-identity endpoint. Clearing workspace access removed the temporary sign-in state and rendered results; persisted store link remained intact.
- No production deployment, public app submission, billing change, new API scope or unattended access was enabled.

Still outstanding: attach order context to the actual ticket workflow with explicit database/workspace routing; authenticated customer verification and AI order access; theme app embed; real compliance delivery and uninstall/reinstall tests; approved billing, policies and reviewer materials. Current ticket backend tables are per-database and are not automatically partitioned by the app_users.workspace_id field. Do not treat that field alone as tenant isolation.


## Read-only ticket context continuation — 12 December 2026

- Added an optional ticket ID to the staging embedded order lookup. The new endpoint requires the Shopify session, linked active workspace administrator, fixed service binding and server-configured ticket workspace. It returns only a minimal ticket summary alongside one exact order number. The association is explicitly operator-selected; customer identity is not verified. No order mapping or customer messages are persisted.
- Deployed the 85-test Shopify bundle through the Cloudflare editor; clipboard round-trip matched exactly. Active staging version `7317906d` was observed. The embedded development store visibly renders the optional ticket control, persisted Workspace connected state and both existing synthetic orders.
- Inspected the old `novaradesk-workspace-staging` Worker and D1 binding read-only. Its live source uses a separate nonce/session login flow, and its isolated database contains staging-alpha and staging-beta ticket fixtures. It is incompatible with the current direct Google identity bridge without changes. No old service or records were changed or bound into Shopify.
- Prepared `tickets/worker.js`, schema, configuration example and deployment instructions for a NEW internal-only `novaradesk-tickets-staging` service and separate synthetic D1 database. Its independent identity check, workspace-qualified SQL, public-host denial and read-only behavior have seven tests. Full suite: **92 tests passed**, with syntax/build checks passed.
- Pending owner confirmation before creating the new identity service access and Shopify-to-ticket binding. Proposed access is limited to `novara-shopify-staging`, existing approved identity and a new synthetic ticket dataset; no production access. New ticket service and DB have NOT been created, configured or deployed. TICKET_WORKSPACE_ID and NOVARA_TICKETS remain unset, so live verified ticket context returns a configuration error.
- Real successful ticket/order lookup and cross-workspace negative fixture tests remain pending configuration. Local tests must not be represented as live acceptance.
- Production, billing, public App Store submission, scopes and unattended AI access remain unchanged.


## Ticket service enabled and verified — 12 December 2026

This section supersedes the preceding prepared/not-enabled ticket notes. The owner explicitly approved the new isolated service access.

- Created NEW D1 `novaradesk-tickets-staging`, ID `770735e0-9261-4cd5-b244-7bbda51f0c8f`. Created the tickets table and inserted both synthetic schema fixtures; Cloudflare console confirmed successful execution. No production or older workspace records copied or changed.
- Created Worker `novaradesk-tickets-staging`, disabled its public workers.dev URL (preview URLs were already off), and configured no custom routes. Disabled invocation logging before real credential testing.
- Saved DB binding to the exact new D1 ID, NOVARA_IDENTITY binding to the existing isolated identity Worker, and WORKSPACE_ID=`novara-shopify-staging`. Settings table confirmed both bindings.
- Deployed tested `tickets/worker.js`; clipboard round-trip exactly matched source. Observed active version `bc3e71a5`.
- Saved NOVARA_TICKETS binding on Shopify staging to this new service and TICKET_WORKSPACE_ID=`novara-shopify-staging`. Existing Shopify DB and identity binding retained.
- Real embedded Google sign-in with the existing approved staging admin succeeded. Ticket 1 + exact order 1002 returned the synthetic ticket subject/open status and #1002 PAID/FULFILLED, USD 0. UI clearly stated the order was manually selected and customer identity was not verified.
- Ticket 2, which belongs to another synthetic workspace, returned `Ticket not found in the linked workspace` and no order or ticket result.
- Cleared temporary workspace access, retried ticket 1, and observed `Verify workspace access before looking up ticket context`; results remained empty and persisted store connection remained intact.
- Local suite remains 92 passing tests, including 7 isolated service tests. No logic changes since the passing run; only deployment configuration and progress notes updated.
- Still staging only. No production code/database change, billing activation, public App Store submission, API scope expansion, unattended AI access or automatic customer matching. Next launch gates remain customer verification/AI access, theme embed, real compliance/uninstall tests, billing and reviewer materials.
