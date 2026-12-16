-- Disposable local fixtures only. Clear child rows explicitly for hosts without FK enforcement.
DELETE FROM events WHERE village_id IN (SELECT id FROM villages WHERE slug = 'smokeorg');
UPDATE villages SET status = 'active', moderation_level = 'approve_all' WHERE slug = 'smokeorg';
INSERT OR IGNORE INTO users (email) VALUES ('smoke-org-site@example.org');
UPDATE users SET is_site_owner = 1 WHERE email = 'smoke-org-site@example.org';
DELETE FROM listing_claims WHERE listing_id IN (SELECT id FROM listings WHERE village_id IN (SELECT id FROM villages WHERE slug = 'smokeorg'));
DELETE FROM listing_owners WHERE listing_id IN (SELECT id FROM listings WHERE village_id IN (SELECT id FROM villages WHERE slug = 'smokeorg'));
DELETE FROM listings WHERE village_id IN (SELECT id FROM villages WHERE slug = 'smokeorg');
DELETE FROM governance_events WHERE village_slug = 'smokeorg' OR actor_email LIKE 'smoke-org-%@example.org';
DELETE FROM magic_links WHERE email LIKE 'smoke-org-%@example.org';
INSERT OR IGNORE INTO villages (slug, name, moderation_level) VALUES ('smokeorg', 'Smoke Organisations', 'approve_all');
INSERT OR IGNORE INTO users (email) VALUES ('smoke-org-owner@example.org'), ('smoke-org-editor@example.org');
INSERT OR IGNORE INTO village_members (village_id, user_id, role)
  SELECT v.id, u.id, CASE WHEN u.email = 'smoke-org-owner@example.org' THEN 'owner' ELSE 'editor' END
  FROM villages v CROSS JOIN users u WHERE v.slug = 'smokeorg' AND u.email IN ('smoke-org-owner@example.org','smoke-org-editor@example.org');
INSERT OR IGNORE INTO categories (village_id, name, slug) SELECT id, 'Societies', 'societies' FROM villages WHERE slug = 'smokeorg';
