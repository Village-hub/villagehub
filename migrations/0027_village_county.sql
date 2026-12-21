-- County paths (v0.16.0). Additive only.
-- villages.county: a slug from the fixed list in src/worker/lib/counties.js, '' until one is set.
-- villages.place: the village's label inside its county, used in /<county>/<place>.
-- villages.slug stays unique across the site as the internal key, so two counties can each
-- have a place called 'newton' while their slugs differ.
ALTER TABLE villages ADD COLUMN county TEXT NOT NULL DEFAULT '';
ALTER TABLE villages ADD COLUMN place TEXT NOT NULL DEFAULT '';
UPDATE villages SET place = slug WHERE place = '';
UPDATE villages SET county = 'derbyshire' WHERE slug = 'tideswell' AND county = '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_villages_county_place ON villages(county, place) WHERE county <> '';

-- The county a requester chose. requested_slug holds the place label they asked for.
ALTER TABLE village_requests ADD COLUMN requested_county TEXT NOT NULL DEFAULT '';
