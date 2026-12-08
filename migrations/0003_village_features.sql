-- Village Hub — village feature tables (Phase 4)
--
-- Design decisions honoured here (see project.md Decision Log, 2026-12-08):
--   * events: one-off only in v1; stored UTC ('YYYY-MM-DD HH:MM:SS'), displayed UK.
--     Recurring = multiple rows for now; RRULE proper is a later nice-to-have.
--   * posts: text-only chronological feed; `featured` pin drives the village
--     summary block. No comments/likes/reactions by design.
--   * group_pages: structured optional fields, NOT free-form HTML — predictable
--     rendering, easy moderation, no XSS surface. "Link to existing website"
--     reuses listings.url (Phase 5).
--   * listings.kind: schema prep for Phase 5's divergent signup flows
--     ('business' vs 'group'); public pages don't branch on it yet.

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  village_id  INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',
  starts_at   TEXT NOT NULL,                          -- UTC 'YYYY-MM-DD HH:MM:SS'
  ends_at     TEXT,                                     -- UTC; NULL = open-ended
  created_by_email TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_events_village_starts ON events(village_id, starts_at);

CREATE TABLE IF NOT EXISTS posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  village_id   INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  author_email TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL,
  featured     INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_posts_village_created ON posts(village_id, created_at);

CREATE TABLE IF NOT EXISTS group_pages (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  village_id   INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  slug         TEXT NOT NULL,
  title        TEXT NOT NULL,
  about        TEXT NOT NULL DEFAULT '',
  meets        TEXT NOT NULL DEFAULT '',                -- e.g. "2nd Tuesday, Village Hall, 7:30pm"
  activities   TEXT NOT NULL DEFAULT '',
  contacts     TEXT NOT NULL DEFAULT '',
  how_to_join  TEXT NOT NULL DEFAULT '',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  UNIQUE (village_id, slug)
);

-- Phase 5 branches signup flows by listing kind; default keeps existing rows valid.
ALTER TABLE listings ADD COLUMN kind TEXT NOT NULL DEFAULT 'business' CHECK (kind IN ('business', 'group'));