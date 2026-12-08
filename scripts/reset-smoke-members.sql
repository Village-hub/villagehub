-- Reset smoke-test membership rows so `npm run smoke:village` is repeatable.
--
-- "First signer of an auto-moderated village becomes its owner" is stateful:
-- once a previous smoke run claimed Tideswell, later runs' fresh smoke users
-- correctly do NOT become owner — which would fail the ownership check even
-- though the app is behaving exactly as designed. This wipes only membership
-- rows belonging to smoke-pattern users (email LIKE 'smoke-%@example.org'),
-- preserving any real local-dev memberships.
--
-- Invoked automatically by scripts/smoke-village.mjs; set SMOKE_RESET_MEMBERS=0
-- there to skip the reset and keep previous runs' membership rows.
DELETE FROM village_members
 WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'smoke-%@example.org');