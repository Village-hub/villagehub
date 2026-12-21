-- Reset smoke-test roles state so `npm run smoke:roles` is repeatable.
--
-- Phase 5 governance checks are stateful in three ways: approved village requests create
-- villages + owner memberships, admin-added Site Owners flip users.is_site_owner, and the
-- last-owner guard depends on how many flagged rows exist. This wipes only smoke-pattern
-- state, preserving real local-dev data. The env-bootstrap Site Owner is re-flagged
-- automatically at sign-in via SITE_OWNER_EMAILS.
--
-- Invoked automatically by scripts/smoke-roles.mjs.

DELETE FROM village_members WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'smoke-%@example.org');

-- Slug columns need LIKE 'smoke%' WITHOUT the hyphen: village slugs ('smokeshire', 'smokemod')
-- have no '-' after 'smoke', so an email-shaped 'smoke-%' pattern silently matches zero rows here.
DELETE FROM villages WHERE slug LIKE 'smoke%';

DELETE FROM village_requests WHERE contact_email LIKE 'smoke-%@example.org' OR requested_slug LIKE 'smoke%';

-- The co-owner v1 rule ("grants only to emails that already have a users row") is only testable
-- while the invitee has NOT signed in yet - and signIn() creates their users row permanently.
-- Wipe the five fixed roles-suite identities so every run starts from "never signed in"; they are
-- recreated on demand by sign-in / the admin endpoints. Timestamped smoke-village-* rows are left
-- alone: other suites own those (and deleting users that own listings could trip FK constraints).
DELETE FROM users WHERE email IN ('smoke-siteowner@example.org', 'smoke-villager@example.org', 'smoke-plainroles@example.org', 'smoke-coowner@example.org', 'smoke-addedowner@example.org');

UPDATE users SET is_site_owner = 0 WHERE email LIKE 'smoke-%@example.org';

-- Clear the smoke identities' magic-link rows: /api/auth/request-link rate-limits per email with a
-- 60s D1 count query (src/worker/routes/auth.js), so stale rows from an earlier run would 429 this one.
DELETE FROM magic_links WHERE email LIKE 'smoke-%@example.org';

-- Governance audit trail (migration 0009): wipe this suite's events so exact-count assertions hold.
-- Every row it writes has a smoke-* actor or a smoke% village_slug ('smokeshire').
DELETE FROM governance_events WHERE actor_email LIKE 'smoke-%@example.org' OR village_slug LIKE 'smoke%';

INSERT INTO villages (slug, name, moderation_level) VALUES ('smokefirst', 'Smoke First', 'auto');
