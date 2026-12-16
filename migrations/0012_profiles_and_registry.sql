-- Bounded weekly schedule and labelled links are read and moderated together.
ALTER TABLE listings ADD COLUMN profile_json TEXT;
ALTER TABLE events ADD COLUMN listing_id INTEGER REFERENCES listings(id) ON DELETE SET NULL;
CREATE INDEX idx_events_listing ON events(listing_id);
ALTER TABLE villages ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'suspended'));
