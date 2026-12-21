# Gmail staging handoff — 21 December 2026

## Confirmed
- Gmail API enabled in Google Cloud project novaradesk.
- OAuth data access changes saved: gmail.readonly and gmail.send.
- External audience stays Testing; second test mailbox added while retaining existing tester.
- Separate web OAuth client named NovaraDesk Gmail Staging created. Existing sign-in client not modified by this session. Callback: https://novaradesk-gmail-staging.rishi-rana96.workers.dev/integrations/gmail/callback (planned Worker, not deployed).
- OAuth secret is not stored in this repository. Keep the one-time creation dialog open until securely provisioning the client secret.
- Back-end adapter and staged route committed. Five local unit tests passed.

## Remaining
- Sign in to Cloudflare account. Create isolated Worker and D1 database, not the production database.
- Provision GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_TOKEN_KEY (32 random bytes base64url); bind GMAIL_DB, set GMAIL_STAGING=true, GMAIL_REDIRECT_URI, GMAIL_TEST_MAILBOX, GMAIL_TEST_WORKSPACE. Authenticate staging administrator with NovaraDesk's session verifier, isolated from production. Do not log credentials, messages, or OAuth callback parameters.
- Add staged UI for Connect Gmail, manual sync, test messages, human reply, disconnect. Present clear consent and read/send scope; no automatic AI processing.
- Test OAuth with approved mailbox, only new marked [NovaraDesk test] email, reply on original thread, duplicate prevention, revocation. Current implementation is a staging adapter and separate message store; not yet connected to the tickets UI or deployed.
- Pub/Sub and periodic renewal, safe ticket mapping, attachments, verification/security assessment, provider data-use review before public rollout. No automatic replies or data transfer to AI providers until policy and customer consent requirements are satisfied.

Cloudflare sign-in is currently the immediate blocker. No Gmail messages imported or sent.
