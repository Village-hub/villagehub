CREATE TABLE listing_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 40),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5 AND typeof(rating) = 'integer'),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 600),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revision INTEGER NOT NULL DEFAULT 1,
  reported INTEGER NOT NULL DEFAULT 0 CHECK(reported IN (0,1)),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
  UNIQUE(listing_id, user_id)
);
CREATE INDEX reviews_recent ON listing_reviews(listing_id, hidden, updated_at DESC, id DESC);
CREATE INDEX reviews_queue ON listing_reviews(hidden, id) WHERE reported = 1 OR hidden = 1;
