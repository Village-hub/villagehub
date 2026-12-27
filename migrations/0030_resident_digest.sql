-- One opt-in village per account. Membership deletion removes consent.
CREATE TABLE digest_choices (
  user_id INTEGER PRIMARY KEY,
  village_id INTEGER NOT NULL,
  slot INTEGER UNIQUE NOT NULL CHECK(slot BETWEEN 0 AND 9),
  opted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id,village_id) REFERENCES village_residents(user_id,village_id) ON DELETE CASCADE
);
-- Bounded replay protection, independent of account deletion. No addresses.
CREATE TABLE digest_slots (
  slot INTEGER PRIMARY KEY CHECK(slot BETWEEN 0 AND 9),
  last_day TEXT NOT NULL
);
