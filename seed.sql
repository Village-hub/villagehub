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