-- Reset listing-moderation smoke state so `npm run smoke:listings` is repeatable.
--
-- The script exercises submissions/approvals against a dedicated 'smokemod' village seeded at
-- moderation_level='auto'. Deleting the village cascades to its listings and any owner
-- memberships, so one delete + re-insert keeps every run deterministic without touching real
-- local-dev data or other smoke villages (e.g. roles-run 'smokeshire').
--
-- Invoked automatically by scripts/smoke-listings.mjs.
DELETE FROM villages WHERE slug = 'smokemod';
INSERT INTO villages (slug, name, moderation_level) VALUES ('smokemod', 'Smokemod', 'auto');

-- Clear the smoke identities' magic-link rows: /api/auth/request-link rate-limits per email with a
-- 60s D1 count query (src/worker/routes/auth.js), so stale rows from an earlier run would 429 this one.
DELETE FROM magic_links WHERE email IN ('smoke-modowner@example.org', 'smoke-modplain@example.org');

-- Governance audit trail (migration 0009): wipe this suite's events so exact-count assertions hold.
-- Every row it writes has smokemod as village_slug or a smoke-mod* actor - one pattern covers both.
DELETE FROM governance_events WHERE village_slug = 'smokemod' OR actor_email LIKE 'smoke-mod%@example.org';


-- Explicit moderator fixture. Signing in never grants village roles.
INSERT OR IGNORE INTO users (email) VALUES ('smoke-modowner@example.org');
INSERT INTO village_members (village_id, user_id, role)
SELECT v.id, u.id, 'owner' FROM villages v CROSS JOIN users u
WHERE v.slug = 'smokemod' AND u.email = 'smoke-modowner@example.org';
