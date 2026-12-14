-- Reset smoke-test state so `npm run smoke:security` is repeatable (run before AND after the suite).
-- rate_limits rows are ephemeral fixed-window counters — wiping keeps every run deterministic and
-- leaves clean state for the suites that follow alphabetically in CI (smoke-village runs last).
DELETE FROM rate_limits;
DELETE FROM magic_links WHERE email LIKE 'smoke-sec-%@example.org';
DELETE FROM listings WHERE title LIKE 'Smoke security probe%' AND village_id = (SELECT id FROM villages WHERE slug = 'tideswell');