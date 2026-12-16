# NovaraDesk Gmail channel

## Scope

This branch adds a native Gmail channel to NovaraDesk. It is separate from ChatGPT's Gmail connector and is intended to connect a customer's own mailbox to that customer's NovaraDesk workspace.

## Test mailbox

The first internal test mailbox is `rishi.rana1996@gmail.com`. It must be authorized through NovaraDesk's Google OAuth flow as a test user. No messages are sent automatically during connection.

## Architecture

1. NovaraDesk starts Google OAuth with Gmail scopes.
2. OAuth callback exchanges the authorization code and stores an encrypted refresh token per workspace.
3. Gmail `users.watch` publishes mailbox notifications to a Google Pub/Sub topic.
4. A Cloudflare Worker HTTPS endpoint receives the push notification, calls Gmail `history.list`, and retrieves newly-added messages.
5. Messages are normalized into NovaraDesk conversations/tickets using the Gmail thread ID as the external thread key.
6. AI/human handling uses the existing conversation and ticket pipeline.
7. Replies are sent through Gmail's `users.messages.send` API with `In-Reply-To`, `References`, and the Gmail thread ID.

## Initial scope

- One connected mailbox per workspace for the first MVP.
- Inbox messages only.
- Plain text and HTML body extraction.
- Thread grouping and idempotent message ingestion.
- Outbound agent replies.
- Optional AI auto-reply behind an explicit workspace setting.
- Attachments are recorded as metadata initially; downloading and scanning is a follow-up.

## Required configuration

- Google Cloud project with Gmail API and Pub/Sub enabled.
- OAuth web client with NovaraDesk callback URI.
- Gmail test user configured in the OAuth consent screen.
- Cloudflare encrypted secrets for OAuth client ID, OAuth client secret, token-encryption key, and Pub/Sub verification configuration.
- A public privacy policy and Gmail data-use disclosure before public client rollout.

## Verification

The test plan must verify:

- OAuth connection for `rishi.rana1996@gmail.com`.
- New email appears once in NovaraDesk.
- Duplicate Pub/Sub/history notifications do not duplicate the message.
- AI reply is disabled by default until enabled.
- Human reply arrives in the original Gmail thread.
- Revoking access disables the channel and removes the stored token.
