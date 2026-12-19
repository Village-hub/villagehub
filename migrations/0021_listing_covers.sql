-- UAT pilot. Reservations are cumulative, including failed operations.
CREATE TABLE cover_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bytes INTEGER NOT NULL DEFAULT 0 CHECK (bytes BETWEEN 0 AND 5000000000),
  writes INTEGER NOT NULL DEFAULT 0 CHECK (writes BETWEEN 0 AND 500000),
  reads INTEGER NOT NULL DEFAULT 0 CHECK (reads BETWEEN 0 AND 5000000),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1))
);
INSERT INTO cover_budget(id) VALUES(1);

ALTER TABLE listings ADD COLUMN cover_key TEXT;
ALTER TABLE listings ADD COLUMN cover_alt TEXT;
ALTER TABLE listings ADD COLUMN cover_attempt INTEGER;
