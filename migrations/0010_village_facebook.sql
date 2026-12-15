-- Village Hub — villages.facebook_url (Decision 6, pulled forward from Phase 8 on 2026-12-15)
-- Applied locally with:  npm run db:migrate:local
-- Additive only (project.md conventions): one new column carrying a default so existing rows stay valid.
--
--   villages.facebook_url  the village's Facebook page, set by its Village Owner from /manage →
--                          Village management → Save settings (POST /api/manage/villages/:slug/settings).
--                          '' means "none". Render points re-check stored values with isFacebookUrl()
--                          before emitting an <a href>, so a bad/legacy value can never navigate — the
--                          same defence-in-depth pattern as listings.url (lib/validate.js). Plain portable
--                          SQL behind lib/db.js (EXIT_PLAN.md rules 1 & 2); no CF-specific APIs.
--
-- Phase 8 numbering note: the organisations migration planned as "0007" in project.md now takes
-- 0011_organisations.sql — this column pulled forward the next free number on 2026-12-15.

ALTER TABLE villages ADD COLUMN facebook_url TEXT NOT NULL DEFAULT '';