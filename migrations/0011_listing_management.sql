-- Archiving is independent of moderation. Existing listings remain active.
ALTER TABLE listings ADD COLUMN archived_at TEXT;
ALTER TABLE listings ADD COLUMN contact_email TEXT NOT NULL DEFAULT '';

-- Only outstanding requests live here. Decisions are recorded in governance_events.
CREATE TABLE listing_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (listing_id, user_id)
);
CREATE INDEX idx_listing_claims_user ON listing_claims(user_id);
