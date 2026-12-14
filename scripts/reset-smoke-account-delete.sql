-- Reset smoke-test account-deletion state so `npm run smoke:account-delete` is repeatable.
--
-- The v0.2.0 deletion suite runs against a dedicated auto-moderated village ('smokeacctdel')
-- that it seeds itself, and deletes its identities mid-run (that IS the feature under test).
-- This file restores the preconditions every run assumes:
--   * the smoke village exists with moderation_level='auto' (first signer becomes Village Owner),
--   * no leftover membership/listing/ownership rows for the smoke identities,
--   * magic-link rate-limit history cleared so the 60s per-email cooldown can't 429 a re-run.
-- Only this one smoke village and smoke-pattern users are touched; real local-dev state is preserved.

INSERT OR IGNORE INTO villages (slug, name, moderation_level) VALUES ('smokeacctdel', 'Smoke Account Delete', 'auto');
UPDATE villages SET moderation_level = 'auto' WHERE slug = 'smokeacctdel';

-- Wipe any rows left by a previous run's partial state (deleted users leave no trace; these
-- cover the case where a run was interrupted mid-suite).
DELETE FROM village_members WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'smoke-acct%@example.org');
-- Village-scoped wipe too: a previous run may have left CO-OWNER memberships behind for this
-- smoke village, which would silently disable the sole-Village-Owner guard test below.
DELETE FROM village_members WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokeacctdel');
DELETE FROM listing_owners  WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'smoke-acct%@example.org');
-- Orphan cleanup: FKs are declared but never enforced (PRAGMA foreign_keys is off), so rows
-- pointing at deleted listings/users can outlive them. This only removes true orphans.
DELETE FROM listing_owners  WHERE listing_id NOT IN (SELECT id FROM listings);
DELETE FROM listings        WHERE village_id = (SELECT id FROM villages WHERE slug = 'smokeacctdel');

-- Attribution-history tables seeded by this suite: wipe per-run so exact-count assertions hold.
DELETE FROM posts           WHERE author_email LIKE 'smoke-acct%@example.org';
DELETE FROM events          WHERE created_by_email LIKE 'smoke-acct%@example.org';

-- /api/auth/request-link rate-limits per email with a 60s D1 count query (routes/auth.js),
-- so stale magic-link rows from an earlier run within the last minute would 429 this one.
DELETE FROM magic_links WHERE email LIKE 'smoke-acct%@example.org';

-- Remove any smoke identities left over from previous runs so sign-in state is deterministic.
DELETE FROM users WHERE email LIKE 'smoke-acct%@example.org';

-- Village requests submitted by smoke identities (attribution-retention checks count rows per
-- contact email; stale pending rows from earlier runs would make exact-count assertions flaky).
DELETE FROM village_requests WHERE contact_email LIKE 'smoke-acct%@example.org';

-- Governance audit trail (migration 0009): wipe this suite's events so exact-count assertions hold.
-- Every row it writes has a smoke-acct actor — one pattern covers grant/promote/erase alike.
DELETE FROM governance_events WHERE actor_email LIKE 'smoke-acct%@example.org';
