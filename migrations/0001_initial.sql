-- Village Hub — initial D1 schema (Phase 2)
--
-- Applied locally with:  npm run db:migrate:local
-- Applied remotely with: npm run db:migrate:remote   (after `wrangler d1 create village-hub-db`)
--
-- NOTE: SQLite foreign keys are per-connection opt-in and this codebase deliberately NEVER
-- issues `PRAGMA foreign_keys = ON` — cascade behaviour would silently differ between hosts,
-- so every delete is explicit and portable (see the lib/db.js batch() docs; Decision Log
-- 2026-12-11). The REFERENCES clauses below document the intended model only.
-- (Comment-only correction 2026-12-14, PREPROD_PLAN PR-3a — safe to edit: wrangler tracks
-- applied migrations by name in d1_migrations, never by content hash.)

CREATE TABLE IF NOT EXISTS villages (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  slug             TEXT NOT NULL UNIQUE,          -- subdomain label, e.g. 'tideswell'
  name             TEXT NOT NULL,
  moderation_level TEXT NOT NULL DEFAULT 'approve_all'
                   CHECK (moderation_level IN ('auto', 'approve_featured_only', 'approve_all')),
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS village_members (
  village_id INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('owner', 'editor')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (village_id, user_id)
);

CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  village_id INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,                        -- e.g. 'Clubs', 'Pubs & restaurants'
  slug       TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,            -- controls section order on the village page
  UNIQUE (village_id, slug)
);

CREATE TABLE IF NOT EXISTS listings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  village_id  INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url         TEXT NOT NULL DEFAULT '',             -- external link (Facebook group, website, ...)
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'published', 'rejected')),
  featured    INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),  -- rotates in the main-page carousel
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_listings_village_status ON listings(village_id, status);

CREATE TABLE IF NOT EXISTS listing_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  r2_key     TEXT NOT NULL,                         -- object key in the R2 bucket (Phase 5)
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_listing_images_listing ON listing_images(listing_id, sort_order);

CREATE TABLE IF NOT EXISTS village_requests (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  requested_slug TEXT NOT NULL,                       -- proposed subdomain label
  contact_email  TEXT NOT NULL,
  note           TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);