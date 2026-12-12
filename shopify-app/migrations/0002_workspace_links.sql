-- No access tokens or customer/order payloads are persisted.
CREATE TABLE IF NOT EXISTS workspace_links (
 shop TEXT PRIMARY KEY,
 workspace_id TEXT NOT NULL,
 approved_by TEXT NOT NULL,
 linked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS workspace_links_workspace ON workspace_links(workspace_id);
CREATE TABLE IF NOT EXISTS workspace_link_requests (
 code_hash TEXT PRIMARY KEY,
 shop TEXT NOT NULL UNIQUE,
 expires_at INTEGER NOT NULL
);
