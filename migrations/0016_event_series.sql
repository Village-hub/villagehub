-- Previously generated dates have no reliable series identity. Leave them independent.
ALTER TABLE events ADD COLUMN series_id TEXT;
CREATE INDEX idx_event_series ON events(village_id, series_id, starts_at) WHERE series_id IS NOT NULL;
