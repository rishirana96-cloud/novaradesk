-- Dedicated synthetic staging data only. Never run against the production D1 database.
CREATE TABLE IF NOT EXISTS tickets (
 id INTEGER PRIMARY KEY,
 workspace_id TEXT NOT NULL,
 subject TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open',
 priority TEXT NOT NULL DEFAULT 'normal'
);
INSERT OR IGNORE INTO tickets(id,workspace_id,subject,status,priority)
 VALUES(1,'novara-shopify-staging','Synthetic Shopify order enquiry','open','normal');
-- Negative isolation fixture; must never be returned to the Shopify staging admin.
INSERT OR IGNORE INTO tickets(id,workspace_id,subject,status,priority)
 VALUES(2,'isolation-negative-fixture','Other test workspace ticket','open','normal');
