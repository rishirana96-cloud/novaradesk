# NovaraDesk data-deletion instructions — draft

Proposed public page. Owner approval and an operational deletion procedure are required before publication.

1. Email rishi@novaracx.com with the subject “NovaraDesk data deletion request”.
2. Identify the Instagram business account you contacted or connected, your Instagram username, and the approximate conversation date. Do not send passwords, OTPs, API keys or identity documents by email.
3. State whether you want to disconnect an integration, delete your conversation data, or both. Disconnecting a connection does not automatically delete historical records.
4. We may ask for reasonable confirmation that you own the relevant account or participated in the conversation before acting on the request.
5. After review, we will confirm the action taken or explain any applicable reason particular records must be retained. Deletion from NovaraDesk does not delete independent copies held by Instagram/Meta or the business in other systems.

## Internal implementation checklist (remove from public page)
- Assign a request owner and a record of requests, decisions and completion.
- Verify requester authority without collecting unnecessary sensitive identity information.
- Locate account/session records, instagram_events payloads/replies, instagram_sessions, chat_logs, ticket_messages, ticket_notes and tickets.
- Delete or de-identify eligible records in dependency order and verify completion. Do not delete another business/customer's records.
- Address retained logs/backups and applicable AI-provider requests under actual provider policies.
- For a business disconnection, unsubscribe the account and revoke/remove the relevant token without disrupting other channels.
- Decide and implement a response/deletion timeframe before publishing any fixed-time promise.
