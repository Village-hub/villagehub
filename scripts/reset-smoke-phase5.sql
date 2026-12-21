-- Reset smoke-test state so `npm run smoke:phase5` is repeatable.
--
-- The Phase 5 self-serve suite runs against a dedicated village ('smokephase5',
-- moderation_level='auto') that it seeds itself. This file (a) guarantees the village
-- exists at the level the tests assume - an earlier run's settings check may have left
-- it 'approve_all' - and (b) wipes the village's child rows so every run starts from
-- empty feed/groups/listings/memberships.
-- Only this one smoke village is touched; real local-dev state and other suites' villages
-- are preserved.

INSERT OR IGNORE INTO villages (slug, name, moderation_level) VALUES ('smokephase5', 'Smoke Phase Five', 'auto');
UPDATE villages SET moderation_level = 'auto' WHERE slug = 'smokephase5';

DELETE FROM village_members WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokephase5');
DELETE FROM posts           WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokephase5');
DELETE FROM group_pages     WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokephase5');
-- listing_owners cascades from listings via its FK (migration 0006), so wiping the
-- village's listings also clears its ownership rows.
DELETE FROM listings        WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokephase5');

-- /api/auth/request-link rate-limits per email with a 60s D1 count query (routes/auth.js),
-- so stale magic-link rows from an earlier run within the last minute would 429 this one.
-- Same trick as reset-smoke-roles.sql: clear smoke-pattern link history before each run.
DELETE FROM magic_links WHERE email LIKE 'smoke-%@example.org';

-- Governance audit trail (migration 0009): wipe this suite's events so exact-count assertions hold.
-- Every row it writes has a smoke-* actor or the smokephase5 village_slug.
DELETE FROM governance_events WHERE actor_email LIKE 'smoke-%@example.org' OR village_slug = 'smokephase5';


-- Explicit moderator fixture. Signing in never grants village roles.
INSERT OR IGNORE INTO users (email) VALUES ('smoke-p5owner@example.org');
INSERT INTO village_members (village_id, user_id, role)
SELECT v.id, u.id, 'owner' FROM villages v CROSS JOIN users u
WHERE v.slug = 'smokephase5' AND u.email = 'smoke-p5owner@example.org';
