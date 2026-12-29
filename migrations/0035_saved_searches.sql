-- Only store the filters and matching IDs, never copies of listing details.
CREATE TABLE saved_searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filters TEXT NOT NULL,
  seen TEXT NOT NULL,
  previous_seen TEXT,
  UNIQUE(user_id, filters)
);
