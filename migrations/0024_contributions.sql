-- Do not infer submitters from ownership or author edits from moderation revisions.
ALTER TABLE users ADD COLUMN display_name TEXT CHECK(length(display_name) BETWEEN 1 AND 40);
ALTER TABLE listing_reviews ADD COLUMN edit_count INTEGER NOT NULL DEFAULT 0 CHECK(edit_count >= 0);
CREATE INDEX reviews_by_author ON listing_reviews(user_id,hidden);
ALTER TABLE listings ADD COLUMN suggested_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE listings ADD COLUMN suggested_kind TEXT CHECK(suggested_kind IN ('business','group'));
ALTER TABLE listings ADD COLUMN suggestion_key TEXT;
CREATE UNIQUE INDEX suggestion_retries ON listings(suggested_by,village_id,suggestion_key)
  WHERE suggested_by IS NOT NULL AND archived_at IS NULL AND status IN ('pending','published');

-- A later resubmission must not block an authorised restore of the original.
CREATE TRIGGER release_suggestion_key AFTER UPDATE OF status, archived_at ON listings
WHEN NEW.suggestion_key IS NOT NULL AND (NEW.archived_at IS NOT NULL OR NEW.status='rejected')
BEGIN
  UPDATE listings SET suggestion_key=NULL WHERE id=NEW.id;
END;

-- The user submitting an unclaimed page gets credit but no ownership.
CREATE TRIGGER suggestion_primary AFTER INSERT ON listings
WHEN NEW.suggested_by IS NOT NULL AND NEW.owner_user_id IS NOT NULL AND NEW.organisation_key IS NULL
BEGIN
  INSERT INTO listing_owners(listing_id,user_id) VALUES (NEW.id,NEW.owner_user_id);
END;

-- Optional private snapshot. Never persist a GitHub access token.
CREATE TABLE contribution_github (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  github_id INTEGER UNIQUE,
  login TEXT,
  merged INTEGER NOT NULL DEFAULT 0,
  issues INTEGER NOT NULL DEFAULT 0,
  reviewed INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT,
  flow TEXT,
  verifier TEXT,
  started_at TEXT
);
