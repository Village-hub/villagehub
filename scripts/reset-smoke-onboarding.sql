-- Reset smoke-test onboarding state so `npm run smoke:onboarding` is repeatable.
--
-- Phase 6 checks are stateful in three ways: approved village requests create villages + owner
-- memberships, the public form's dedupe/cooldown guards count recent village_requests rows per
-- contact email, and magic-link sign-in rate-limits per email (60s D1 counter in routes/auth.js).
-- This wipes only smoke-pattern state, preserving real local-dev data. The Site Owner used by the
-- suite is re-flagged automatically at sign-in via SITE_OWNER_EMAILS (the suite ensures the entry).
--
-- Invoked automatically by scripts/smoke-onboarding.mjs.

DELETE FROM village_members WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'smoke-%@example.org');

-- Slug columns need LIKE 'smoke%' WITHOUT the hyphen: village slugs ('smoke-onboardshire',
-- 'smokeshire') have no '-' after 'smoke'... they do here, but the pattern still matches both.
DELETE FROM villages WHERE slug LIKE 'smoke%';

DELETE FROM village_requests WHERE contact_email LIKE 'smoke-%@example.org' OR requested_slug LIKE 'smoke%';

-- Clear magic-link rows so /api/auth/request-link's 60s per-email rate limit can't 429 a re-run.
DELETE FROM magic_links WHERE email LIKE 'smoke-%@example.org';

-- Reset the onboarding answers so "unanswered card" checks are deterministic across runs.
UPDATE users SET role_intent = '' WHERE email LIKE 'smoke-%@example.org';