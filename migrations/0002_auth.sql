-- Village Hub — auth tables (Phase 3)
-- Magic-link tokens are stored HASHED (SHA-256), single-use, with expiry.
-- Sessions themselves are stateless HMAC cookies signed with SESSION_SECRET — no table needed.

CREATE TABLE IF NOT EXISTS magic_links (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,                          -- UTC 'YYYY-MM-DD HH:MM:SS'
  used_at    TEXT,                                     -- set when consumed; tokens are single-use
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_magic_links_email ON magic_links(email, created_at);