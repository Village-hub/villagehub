-- Village Hub — D1 hygiene (PREPROD_PLAN PR-3a, fleet review 2026-12-11)
-- Applied locally with:  npm run db:migrate:local
-- Additive only (project.md conventions): new index; no schema changes.
--
--   idx_village_members_user — the /manage dashboard joins village_members by user_id
--   (routes/manage.js membership queries filter on vm.user_id via users.email); without
--   this index every such join scans the table. Plain portable SQL behind lib/db.js
--   (EXIT_PLAN.md rule 1). The companion dead-row purges (magic_links, rate_limits) are
--   code-side opportunistic deletes piggybacked on the request-link path — no schema needed.

CREATE INDEX IF NOT EXISTS idx_village_members_user ON village_members(user_id);