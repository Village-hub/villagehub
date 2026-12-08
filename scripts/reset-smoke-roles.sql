-- Reset smoke-test roles state so `npm run smoke:roles` is repeatable.
--
-- Phase 5 governance checks are stateful in three ways: approved village requests create
-- villages + owner memberships, admin-added Site Owners flip users.is_site_owner, and the
-- last-owner guard depends on how many flagged rows exist. This wipes only smoke-pattern
-- state (email/slug LIKE 'smoke-%'), preserving real local-dev data. The env-bootstrap
-- Site Owner is re-flagged automatically at sign-in via SITE_OWNER_EMAILS.
--
-- Invoked automatically by scripts/smoke-roles.mjs.
DELETE FROM village_members WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'smoke-%@example.org');
DELETE FROM villages WHERE slug LIKE 'smoke-%';
DELETE FROM village_requests WHERE contact_email LIKE 'smoke-%@example.org' OR requested_slug LIKE 'smoke-%';
UPDATE users SET is_site_owner = 0 WHERE email LIKE 'smoke-%@example.org';