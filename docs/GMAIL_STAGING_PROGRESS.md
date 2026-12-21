# Gmail staging handoff — 21 December 2026

## Live verified
- Gmail API enabled, OAuth External audience Testing with approved test users, and independent NovaraDesk Gmail Staging web client. Production OAuth sign-in client was not changed.
- Isolated Cloudflare Worker `novaradesk-gmail-staging` and dedicated D1 instance were created; GMAIL_DB is bound. GMAIL_CLIENT_SECRET and GMAIL_TOKEN_KEY are encrypted Worker secrets. GMAIL_CLIENT_ID, GMAIL_REDIRECT_URI, GMAIL_TEST_MAILBOX, GMAIL_TEST_WORKSPACE, and GMAIL_STAGING are configured. Logs and traces are disabled.
- Worker address: https://novaradesk-gmail-staging.rishi-rana96.workers.dev/ ; health endpoint /health. Last verified code version 52b22639, with Gmail staging activation true.
- Verified Google identity-only sign-in, separate Gmail read/send consent, genuine inbound marked test email import, then explicit authorized threaded Gmail reply. No personal inbox-wide import or automated sending. Live production backend and existing channels were untouched.

## Ready in source but NOT deployed
- `gmail-ticket-inbox.mjs`: isolated workspace tickets and ticket_messages; one ticket per Gmail thread, stable NX- IDs, idempotent messages, status transitions, reopening when a new email arrives, reply target check, projection of confirmed outgoing sends.
- `gmail-ticket-page.mjs`: small staging ticket inbox, status filters, thread and explicit reply. Shapes follow the existing NovaraDesk dashboard, but this is not yet the actual main frontend.
- `gmail-staging-worker.mjs`: authenticated API routes plus a scheduled sync handler. `gmail-channel.mjs`: efficient skip-existing imports and outbound message history for future sends. The earlier successful reply predates the outgoing history table and is not retrospectively projected.
- 16 local automated checks passed, including SQLite transaction tests, duplicate prevention, workspace isolation, stale-reply rejection, mocked successful outgoing projection and replay protection. No real message was sent by these local tests.
- Merged staging Worker bundle syntax checked. Deployment blocked when connected Chrome returned HTTP 401 despite user's signed-in Cloudflare dashboard. Do not redeploy the original production worker.

## Resume deployment
1. Open the isolated Worker dashboard (not novara-cx-ai). Replace staging worker.js with validated bundle from the branch (adapter + ticket inbox + ticket page + staging wrapper; strip imports when combining, and duplicated encoder/random declarations in wrapper). Preserve all existing secret and D1 bindings and confirm logging remains disabled.
2. Verify /health, authenticated ticket list, projection of existing marked test email, and status changes. Confirm no production changes. If testing outbound, obtain explicit approval for a new send.
3. Configure a five-minute Cloudflare cron trigger and set GMAIL_AUTO_SYNC=true on the isolated Worker only; verify an actual scheduled import, rather than merely showing the flag. Cron uses bounded marked test-only queries; no AI or automatic reply. The token may expire in seven days while Google OAuth remains Testing.
4. Bring the adapter into the main NovaraDesk ticket UI and staging identity/session flow with an isolated DB, tenant-scoped auth, accurate channel send routing and tests. Do not point the public site at the personal test mailbox. No deployment to production before verifying the migration and auth boundaries.

## Public OAuth review
- Restricted Gmail read-only scope requires Google verification; send scope also needs review. Because the service stores restricted Gmail data server-side, plan for applicable third-party security assessment and comply with Google's limited-use rules. Prepare verified owned domain, accurate privacy policy and user deletion/revocation flow, scope justification, reviewer instructions, demo video, and security documentation.
- Current consent project is in Testing. Do not change the project audience/publishing state or submit a review until the production-ready application, consent branding and policy documents are verified; this project includes an existing sign-in client.
- Official documentation: https://developers.google.com/workspace/gmail/api/auth/scopes ; https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification ; https://support.google.com/cloud/answer/15549945
