-- Village Hub — governance audit trail (PREPROD_PLAN PR-3)
-- Applied locally with:  npm run db:migrate:local
-- Additive only (project.md conventions): new table; no existing schema changes.
--
-- Append-only record of governed actions, written by src/worker/lib/governance.js at every
-- governance write point in routes/admin.js: village-request review, Site Owner add/remove,
-- Village role grants, listing approve/reject, feed-post deletion and account erasure.
-- Deliberately insert-only from the app's perspective — no UPDATE/DELETE path exists, so it
-- answers "who did what" without becoming a mutable target itself (closes the accountability-
-- trail concern flagged in Decision Log 2026-12-08 and supports the ICO transparency item).
-- Plain portable SQL behind lib/db.js (EXIT_PLAN.md rules 1 & 2); no CF-specific APIs.
--
--   actor_email    who performed the action (lowercased session email; for account erasure it
--                  is the erased identity's own address — self-service deletion, not an admin act)
--   action         stable snake_case verb: village_request_approved / _rejected,
--                  site_owner_added / _removed, village_role_granted, listing_approved / _rejected,
--                  post_deleted, account_erased. Plain TEXT (like rate_limits.bucket) so a new
--                  governance point needs no schema change — just a new constant in lib/governance.js
--   target_type    what was acted on: 'village_request' | 'user' | 'listing' | 'post' | 'account'
--   target_id      id of the target row where one exists (request/listing/post id); '' otherwise.
--                  TEXT, not INTEGER: account erasure records the erased users.id as text and some
--                  targets have no numeric id at all — keeps every action shape in one column set
--   village_slug   owning village for village-scoped actions; '' for site-wide ones (site owners,
--                  account erasure). Denormalised on purpose: a read view can filter without joins
--   detail         free-text human context (e.g. the granted role) — never parsed, just readable
--   created_at     UTC timestamp stamped by SQLite's datetime('now'), same convention as every
--                  other table; no app clock involved

CREATE TABLE IF NOT EXISTS governance_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_email  TEXT    NOT NULL,
  action       TEXT    NOT NULL,
  target_type  TEXT    NOT NULL DEFAULT '',
  target_id    TEXT    NOT NULL DEFAULT '',
  village_slug TEXT    NOT NULL DEFAULT '',
  detail       TEXT    NOT NULL DEFAULT '',
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_governance_events_village ON governance_events(village_slug, id);
CREATE INDEX IF NOT EXISTS idx_governance_events_actor   ON governance_events(actor_email, id);