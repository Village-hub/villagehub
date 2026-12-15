-- Reset smoke-test state so `npm run smoke:events` is repeatable.
--
-- The Phase 6 events/feeds suite runs against a dedicated village ('smokeevents',
-- moderation_level='auto') that it seeds itself. This file (a) guarantees the village
-- exists at the level the tests assume, and (b) wipes its child rows + memberships so
-- every run starts from empty events/feed/memberships. It also ensures
-- 'tideswell' exists (the cross-village scoping probe needs a second village to prove
-- deletes/updates can't cross boundaries) and clears smoke-pattern magic-link history
-- so the 60s request-link rate limit can't 429 this run. Only these two villages are
-- touched; real local-dev state and other suites' villages are preserved.

INSERT OR IGNORE INTO villages (slug, name, moderation_level) VALUES ('smokeevents', 'Smoke Events', 'auto');
UPDATE villages SET moderation_level = 'auto' WHERE slug = 'smokeevents';
INSERT OR IGNORE INTO villages (slug, name, moderation_level) VALUES ('tideswell', 'Tideswell', 'auto');

DELETE FROM events          WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokeevents');
DELETE FROM posts           WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokeevents');
DELETE FROM village_members WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokeevents');

-- /api/auth/request-link rate-limits per email with a 60s D1 count query (routes/auth.js),
-- so stale magic-link rows from an earlier run within the last minute would 429 this one.
-- Same trick as reset-smoke-phase5.sql: clear smoke-pattern link history before each run.
DELETE FROM magic_links WHERE email LIKE 'smoke-%@example.org';

-- The apex-landing directory suite (scripts/smoke-directory.mjs) asserts exact card counts,
-- so it needs a known set of villages and no leftover listings from earlier runs. Wipe the
-- two fixed smoke villages' listings + memberships here; real villages/listings are untouched.
DELETE FROM listings        WHERE village_id IN (SELECT id FROM villages WHERE slug IN ('smokedir', 'tideswell'));
DELETE FROM village_members WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokedir');
INSERT OR IGNORE INTO villages (slug, name, moderation_level) VALUES ('smokedir', 'Smoke Directory', 'auto');

-- The directory suite also needs a second, differently-named village to prove ?q= filtering.
-- 'tideswell' is shared with smoke:village (which seeds its own events/posts), so only the
-- name/slug are guaranteed here — never its child rows.
INSERT OR IGNORE INTO villages (slug, name, moderation_level) VALUES ('smoketown', 'Smoke Town', 'auto');

-- Decision 6 (migration 0010): smoke-directory.mjs asserts that a village's Facebook page link
-- renders on its directory card only when set — smoketown gets one here so the suite can prove
-- both branches. Reset to '' first: the suite sets it, and repeatability means every run starts
-- from the same state (same pattern as the moderation_level resets above).
UPDATE villages SET facebook_url = '' WHERE slug IN ('smokedir', 'smoketown');


-- Explicit moderator fixture. Signing in never grants village roles.
INSERT OR IGNORE INTO users (email) VALUES ('smoke-eventsowner@example.org');
INSERT INTO village_members (village_id, user_id, role)
SELECT v.id, u.id, 'owner' FROM villages v CROSS JOIN users u
WHERE v.slug = 'smokeevents' AND u.email = 'smoke-eventsowner@example.org';
