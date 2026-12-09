-- Reset listing-moderation smoke state so `npm run smoke:listings` is repeatable.
--
-- The script exercises submissions/approvals against a dedicated 'smokemod' village seeded at
-- moderation_level='auto'. Deleting the village cascades to its listings and any auto-owner
-- memberships, so one delete + re-insert keeps every run deterministic without touching real
-- local-dev data or other smoke villages (e.g. roles-run 'smokeshire').
--
-- Invoked automatically by scripts/smoke-listings.mjs.
DELETE FROM villages WHERE slug = 'smokemod';
INSERT INTO villages (slug, name, moderation_level) VALUES ('smokemod', 'Smokemod', 'auto');

-- Clear the smoke identities' magic-link rows: /api/auth/request-link rate-limits per email with a
-- 60s D1 count query (src/worker/routes/auth.js), so stale rows from an earlier run would 429 this one.
DELETE FROM magic_links WHERE email IN ('smoke-modowner@example.org', 'smoke-modplain@example.org');