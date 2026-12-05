# Instagram public access — NovaraDesk

Prepared 5 December 2026. Status: draft, not submitted and not public.

## Verified implementation
- Meta app: NovaraDesk, app ID 1194466773146387; business portfolio: Novara CX.
- Connected professional Instagram account: @digiglora.
- Signed callback: https://novara-cx-ai.rishi-rana96.workers.dev/webhooks/instagram
- Both app and account subscriptions include messages and comments.
- Real incoming DM from approved tester @shivani_garg09 generated an AI reply that was visibly delivered in Instagram on 4 December.
- Signed Meta sample webhook returned HTTP 200.
- Unit checks cover HMAC, batching, deduplication, active human-ticket AI silence, reply-window expiry, comment intake and failed-send recording.
- Human handoff and an agent's Instagram reply need a live demonstration.
- Comments create human-review tickets. Public comment replies, hiding and deletion are not enabled.

## Meta draft changes
- Removed whatsapp_business_messaging and whatsapp_business_management from this review request only.
- Draft still lists instagram_basic, instagram_manage_messages, instagram_manage_comments and public_profile.
- Saved descriptions for the three Instagram permissions without accepting the allowed-use declarations.
- No screencasts uploaded, no final declarations accepted, no review submitted.
- Meta notes that every submission also reviews existing access and app settings.

## Blocking prerequisites
1. Business verification: Novara CX is incomplete/pending submission; flow began 1 November 2026. Exact legal name must match accepted records. Meta asks for business name, address, phone, email, website and connection verification; supporting documents may be required.
2. Public privacy policy and data-deletion instructions: not found in website source. Drafts in this folder need owner approval and publication at working HTTPS URLs.
3. App icon, category and website platform information must be completed using the current approved brand asset.
4. Reviewer access: currently the app uses Google sign-in and approved users. A safe, restricted reviewer account and reproducible login instructions are needed. Do not provide a personal account or an API token as reviewer credentials.
5. Show authorized business account connection, account identity, incoming DM, AI reply, human handoff and agent reply in genuine screen recordings.
6. For comments, demonstrate an actual comment becoming a ticket and make an API test call that uses the comment permission. If not ready, defer that permission instead of claiming a completed feature.
7. Meta's instagram_basic counter showed 0/1 test calls although yesterday's Graph account-ID/username request succeeded. Check Testing and repeat a supported call using the correct app/token if required. Counters can take 24 hours to update.
8. Confirm data-processing facts and declarations with the owner before final certification.

## Data flow to disclose
Meta Instagram webhook -> Cloudflare Worker -> Cloudflare D1 event/conversation/ticket storage. Relevant conversation text and recent context -> configured AI provider (current deployment has a DeepSeek API credential and supports configurable providers). Replies -> Meta Graph API -> originating Instagram conversation. Authenticated support agents can access assigned support records. App credentials are encrypted Cloudflare secrets; they are not in the source repository.

Do not promise India-only storage, zero retention, no model training or a fixed deletion deadline without verified provider commitments and an implemented operational process. The source currently has no scheduled Instagram-data expiry or self-service deletion.

## Owner confirmations still required
- Exact legal name on verification records.
- Whether any Meta personal data was disclosed to public authorities for national-security purposes in the preceding 12 months.
- Which public-authority request policies actually exist (legality review, challenge, minimization, documentation); do not select controls merely because they sound desirable.
- Processor legal entities and processing countries (Cloudflare, active AI provider, and any human delivery providers with access).
- Privacy/deletion contact address and the actual retention/deletion workflow.
- Permission to publish the reviewed policy pages and share the actual demo recording and restricted reviewer access with Meta.

## Reviewer walkthrough to record
1. Show the real NovaraDesk application at https://desk.novaracx.com and its branding.
2. Sign in using a dedicated, restricted review account.
3. Show the actual account-authorization/connection workflow. Do not describe an unimplemented Connect button.
4. Show the authorized account identity @digiglora and how the integration routes to this account.
5. From an approved Instagram tester, send a customer-support enquiry, then show receipt in the workspace and the AI reply in Instagram.
6. Request a human, show ticket creation/context, then send an explicitly authorized synthetic agent response and show delivery in Instagram.
7. If requesting comments, add an explicitly authorized test comment on owned test content and show the resulting review ticket. State that public replies are currently handled in Instagram.
8. Show disconnect/data-deletion instructions and privacy policy. Do not expose app secrets, tokens, unrelated conversations or personal inboxes in footage.

## Operational limitations
- The 60-day system-user token needs renewal before expiry; rotation must not be missed.
- Only approved app roles/testers are verified in development. Public availability is not established until Meta grants required access and publishing is complete.
- The webhook stores failed sends for investigation; there is no scheduled automatic retry/repair worker. Do not market it as guaranteeing exactly-once delivery.
