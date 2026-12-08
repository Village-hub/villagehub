-- Village Hub — seed data (Phase 2)
-- Idempotent: every insert is guarded with NOT EXISTS, safe to re-run.
-- Sample listings are placeholders; real Tideswell content replaces them in Phase 4/5.

INSERT OR IGNORE INTO villages (slug, name, moderation_level)
VALUES ('tideswell', 'Tideswell', 'auto');

INSERT OR IGNORE INTO categories (village_id, name, slug, sort_order) VALUES
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Clubs',                'clubs',               1),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Pubs & restaurants',   'pubs-restaurants',     2),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Community groups',     'community-groups',     3);

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'Library of Things', 'Lending library for tools, equipment and more.', '', 'published', 1
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'community-groups'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'Library of Things');

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'Village pub example', 'Placeholder listing — replace with real Tideswell content.', '', 'published', 0
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'pubs-restaurants'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'Village pub example');

INSERT INTO listings (village_id, category_id, title, description, url, status, featured)
SELECT v.id, c.id, 'Walkers group example', 'Placeholder listing — replace with real Tideswell content.', '', 'published', 0
FROM villages v JOIN categories c ON c.village_id = v.id AND c.slug = 'clubs'
WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.village_id = v.id AND l.title = 'Walkers group example');

-- Phase 4 sample content: events, feed posts and a group page for Tideswell.
-- Dates are relative to "now" so the calendar always has something upcoming.

INSERT INTO events (village_id, title, description, location, starts_at, ends_at, created_by_email)
SELECT v.id, 'Village litter pick', 'Bring gloves and a bag — we provide the rest.', 'Village Hall car park',
       datetime('now', '+3 days', 'start of day', '+10 hours'), NULL, ''
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.village_id = v.id AND e.title = 'Village litter pick');

INSERT INTO events (village_id, title, description, location, starts_at, ends_at, created_by_email)
SELECT v.id, 'Coffee morning', 'Raise money for the village funds. Cake provided.', 'St Mary''s Church hall',
       datetime('now', '+7 days', 'start of day', '+9 hours', '+30 minutes'), NULL, ''
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.village_id = v.id AND e.title = 'Coffee morning');

INSERT INTO posts (village_id, author_email, body, featured)
SELECT v.id, '', 'Welcome to the Village Hub feed! Local news, notices and photos will appear here.', 1
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.village_id = v.id AND p.featured = 1);

INSERT INTO group_pages (village_id, slug, title, about, meets, activities, contacts, how_to_join, sort_order)
SELECT v.id, 'parish-council', 'Tideswell Parish Council', 'The parish council for Tideswell and surrounding hamlets.',
       'First Monday of the month, 7:30pm, Village Hall', 'Planning applications, community grants, village hall bookings',
       'Clerk: clerk@tideswell.example.org', 'Attend a meeting or email the clerk', 1
FROM villages v WHERE v.slug = 'tideswell'
  AND NOT EXISTS (SELECT 1 FROM group_pages g WHERE g.village_id = v.id AND g.slug = 'parish-council');