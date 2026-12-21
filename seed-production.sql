-- Tideswell launch baseline. No accounts, grants, demo content or destructive resets.
-- Existing village settings and categories are preserved. Review them before launch.
INSERT OR IGNORE INTO villages (slug, name, moderation_level)
VALUES ('tideswell', 'Tideswell', 'approve_all');

INSERT OR IGNORE INTO categories (village_id, name, slug, sort_order) VALUES
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Clubs',                'clubs',               1),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Pubs & restaurants',   'pubs-restaurants',     2),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Community groups',     'community-groups',     3),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Shops',                'shops',                4),
  ((SELECT id FROM villages WHERE slug = 'tideswell'), 'Services',             'services',             5);

-- County and place label for the village address (0027). Leaves an existing county alone.
UPDATE villages SET county = 'derbyshire', place = 'tideswell' WHERE slug = 'tideswell' AND county = '';
