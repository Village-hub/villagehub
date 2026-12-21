-- Find your village. Additive only.
-- villages: postcode districts for search (comma-separated outward codes such as 'SK17') and an
-- optional centre point used only to list nearer villages first.
-- The home village itself is resident membership (village_residents.is_home, 0020).
ALTER TABLE villages ADD COLUMN postcode_districts TEXT NOT NULL DEFAULT '';
ALTER TABLE villages ADD COLUMN latitude REAL;
ALTER TABLE villages ADD COLUMN longitude REAL;
