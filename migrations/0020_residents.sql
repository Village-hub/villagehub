-- Voluntary joins never grant village or listing permissions.
CREATE TABLE village_residents (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  village_id INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  is_home INTEGER NOT NULL DEFAULT 0 CHECK (is_home IN (0,1)),
  PRIMARY KEY (user_id, village_id)
);
CREATE UNIQUE INDEX resident_home ON village_residents(user_id) WHERE is_home = 1;
CREATE INDEX residents_by_village ON village_residents(village_id);

CREATE TABLE favourite_listings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, listing_id)
);
CREATE TABLE saved_events (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, event_id)
);
