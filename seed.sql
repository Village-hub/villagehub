-- Local and isolated UAT fixtures only. Never apply this file to production.
-- See seed-production.sql for the moderated village and category baseline.

INSERT OR IGNORE INTO villages (slug, name, moderation_level)
VALUES ('tideswell', 'Tideswell', 'auto');

-- County and place label for the village address (0027).
UPDATE villages SET county = 'derbyshire', place = 'tideswell' WHERE slug = 'tideswell' AND county = '';

-- Postcode district and approximate village centre for search and nearest-first ordering (0026).
UPDATE villages SET postcode_districts = 'SK17', latitude = 53.28, longitude = -1.77
WHERE slug = 'tideswell' AND postcode_districts = '' AND latitude IS NULL;

INSERT OR IGNORE INTO categories (village_id, name, slug, sort_order) VALUES
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Clubs',                'clubs',               1),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Pubs & restaurants',   'pubs-restaurants',     2),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Community groups',     'community-groups',     3),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Shops',                'shops',                4),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Services',             'services',             5);

-- Retire the old Phase-2 placeholder rows once, so re-running the seed on an existing
-- local DB doesn't leave both placeholders and demo content side by side.
DELETE FROM listings WHERE village_id = (SELECT id FROM villages WHERE slug = 'tideswell')
  AND title IN ('Village pub example', 'Walkers group example');

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'Library of Things', '[demo] Lending library for tools, equipment, cake tins and more - based at the Village Hall. Open Wednesdays 10am-noon.', '', 'published', 1
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'community-groups'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'Library of Things');

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'Tideswell Village Shop & Post Office', '[demo] Corner shop with post office counter, local produce and the village noticeboard. Open daily 8am-5:30pm.', '', 'published', 0
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'shops'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'Tideswell Village Shop & Post Office');

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'The Old Bell Inn', '[demo] Traditional village pub serving real ale, guest beers and Sunday roasts. Dog-friendly garden with moorland views.', '', 'published', 1
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'pubs-restaurants'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'The Old Bell Inn');

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'Tideswell Walkers Circle', '[demo] Guided walks across the High Peak moors every Sunday, 10am from the church car park. All abilities welcome.', '', 'published', 0
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'clubs'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'Tideswell Walkers Circle');

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'Tideswell Players', '[demo] Amateur dramatic society putting on two productions a year in the Village Hall. New members welcome at the September auditions.', '', 'published', 0
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'clubs'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'Tideswell Players');

-- Phase 4 sample content: events, feed posts and a group page for Tideswell.
-- Dates are relative to "now" so the calendar always has something upcoming.
-- NOTE: smoke-village.mjs asserts the titles 'Village litter pick' and 'Coffee morning'
-- appear in the calendar - keep those two titles stable when replacing demo content.

INSERT INTO events (village_id, title, description, location, starts_at, ends_at, created_by_email)
SELECT v.id, 'Village litter pick', '[demo] Bring gloves and a bag - we provide the rest.', 'Village Hall car park',
       datetime('now', '+3 days', 'start of day', '+10 hours'), NULL, ''
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.village_id = v.id AND e.title = 'Village litter pick');

INSERT INTO events (village_id, title, description, location, starts_at, ends_at, created_by_email)
SELECT v.id, 'Coffee morning', '[demo] Raise money for the village funds. Cake provided.', 'St Mary''s Church hall',
       datetime('now', '+7 days', 'start of day', '+9 hours', '+30 minutes'), NULL, ''
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.village_id = v.id AND e.title = 'Coffee morning');

INSERT INTO events (village_id, title, description, location, starts_at, ends_at, created_by_email)
SELECT v.id, 'Quiz night', '[demo] Teams of up to six; £3 on the door, proceeds to the village funds. Starts 7:30pm.', 'Village Hall',
       datetime('now', '+14 days', 'start of day', '+19 hours', '+30 minutes'), NULL, ''
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.village_id = v.id AND e.title = 'Quiz night');

INSERT INTO posts (village_id, author_email, body, featured)
SELECT v.id, '', '[demo] Welcome to the Village Hub feed! Local news, notices and photos will appear here.', 1
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.village_id = v.id AND p.featured = 1);

INSERT INTO group_pages (village_id, slug, title, about, meets, activities, contacts, how_to_join, sort_order)
SELECT v.id, 'parish-council', 'Tideswell Parish Council', '[demo] The parish council for Tideswell and surrounding hamlets.',
       'First Monday of the month, 7:30pm, Village Hall', 'Planning applications, community grants, village hall bookings',
       'Clerk: clerk@tideswell.example.org', 'Attend a meeting or email the clerk', 1
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM group_pages g WHERE g.village_id = v.id AND g.slug = 'parish-council');

INSERT INTO group_pages (village_id, slug, title, about, meets, activities, contacts, how_to_join, sort_order)
SELECT v.id, 'walkers-circle', 'Tideswell Walkers Circle', '[demo] Friendly walking group exploring the High Peak moors around Tideswell.',
       'Sundays 10am, church car park', 'Guided moorland walks, seasonal socials',
       'Circle secretary: walkers@tideswell.example.org', 'Just turn up on a Sunday - no need to book', 2
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM group_pages g WHERE g.village_id = v.id AND g.slug = 'walkers-circle');
