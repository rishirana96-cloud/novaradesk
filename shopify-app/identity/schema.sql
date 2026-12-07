-- Separate staging identity D1 database only; no production users copied.
CREATE TABLE IF NOT EXISTS staging_workspace_admins (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 email TEXT NOT NULL UNIQUE,
 google_sub TEXT UNIQUE,
 workspace_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('active','blocked'))
);
-- Explicitly approve the owner's chosen staging Gmail and staging workspace
-- through the Cloudflare D1 console. Do not commit their email or credentials.
