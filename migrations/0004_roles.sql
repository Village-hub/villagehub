-- Village Hub — roles & governance schema (Phase 5)
-- Applied locally with:  npm run db:migrate:local
-- Additive only (project.md conventions): new columns carry defaults so existing rows stay valid.
--
--   users.is_site_owner          global Site Owner flag, flipped at sign-in from the
--                                SITE_OWNER_EMAILS env allowlist (Decision Log 2026-12-08)
--                                and by existing Site Owners via /api/manage/site-owners
--   listings.owner_user_id       emergent business/group owner identity — one listing row per
--                                village linked to the same user (Roles & permissions section)
--   village_requests.requested_name  display name for the proposed village; the approval matrix
--                                promises "approve → create village", and villages.name is NOT NULL,
--                                so the request must carry it (folded into this migration rather
--                                than a later one — see Decision Log)
--   village_requests.reviewed_by/reviewed_at  audit trail for the Site Owner approval queue

ALTER TABLE users ADD COLUMN is_site_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_site_owner IN (0, 1));

ALTER TABLE listings ADD COLUMN owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_listings_owner ON listings(owner_user_id);

ALTER TABLE village_requests ADD COLUMN requested_name TEXT NOT NULL DEFAULT '';
ALTER TABLE village_requests ADD COLUMN reviewed_by TEXT;
ALTER TABLE village_requests ADD COLUMN reviewed_at TEXT;