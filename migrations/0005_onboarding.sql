-- Village Hub — onboarding & growth schema (Phase 6)
-- Applied locally with:  npm run db:migrate:local
-- Additive only (project.md conventions): new columns carry defaults so existing rows stay valid.
--
--   users.role_intent  "What best describes you?" role-intent capture from the /manage onboarding
--                      card (Roles & permissions §"Role request at signup"): '' = unanswered,
--                      'resident' | 'start_village' | 'business_group'. Records intent only —
--                      privileged roles still require approval by the right authority, so nobody
--                      can self-elevate through this column.

ALTER TABLE users ADD COLUMN role_intent TEXT NOT NULL DEFAULT '' CHECK (role_intent IN ('', 'resident', 'start_village', 'business_group'));