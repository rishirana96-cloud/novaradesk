# Dedicated Shopify staging ticket service

Prepared for workspace `novara-shopify-staging`. Deployment and bindings were enabled after owner approval on 12 December 2026. See LAUNCH_PROGRESS.md for live acceptance evidence.

Use a NEW D1 database named `novaradesk-tickets-staging` and run schema.sql only there. The two fixtures are synthetic; ID 1 belongs to the approved workspace and ID 2 deliberately belongs to a different test workspace. Do not copy production records or reuse the earlier multi-workspace staging database.

Deploy worker.js to `novaradesk-tickets-staging` with workers.dev and preview URLs disabled, no public routes, and invocation logging disabled before testing credentials. Bind its DB to the new database and NOVARA_IDENTITY to `novaradesk-identity-staging`. Set WORKSPACE_ID to `novara-shopify-staging`.

On `novaradesk-shopify-staging`, add NOVARA_TICKETS service binding to this new service and TICKET_WORKSPACE_ID=`novara-shopify-staging`. These are the only new access relationships. Existing identity access remains unchanged.

The service accepts GET requests at the fixed internal hostname only. It independently validates the bearer credential through the existing identity service, requires the approved active workspace admin, and uses both ticket ID and authenticated workspace in its SQL query. It has no ticket mutation endpoints and does not persist credentials or order data. Host restriction is defense in depth; disabled public routes are required network isolation.

Live acceptance checks: verify workspace sign-in in the embedded Shopify app; pair ticket 1 with order 1002; confirm exact order and minimal ticket summary; ticket 2 must return not found; clear workspace access and confirm ticket lookup is denied. These checks passed live on 12 December 2026. Local mocks alone are not live acceptance evidence.
