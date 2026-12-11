-- Village Hub — listing ownership transfer (Phase 5 addendum, Decision Log 2026-12-10)
-- Applied locally with:  npm run db:migrate:local
-- Additive only (project.md conventions): new table + backfill; no existing column changes.
--
--   listing_owners   the owner SET of a listing — who runs this business/group/club in this
--                    village. Organisers change over time, so ownership must be passable:
--                    current owners add/remove co-owners from /manage ("Your listings" card),
--                    and Village Owner/Site Owner keep a governance override (same guard as
--                    listing approve/reject). Scope is per listing row (= per village): a club
--                    spanning three villages manages each village's owner set independently,
--                    consistent with "each village's owners approve independently".
--
-- Invariant kept by every write path (/submit stamping, claim endpoint, ownership endpoints):
--   listings.owner_user_id (migration 0004) is the PRIMARY-owner pointer — always one of the
--   current listing_owners rows for that listing, or NULL exactly when the set is empty.
--   The backfill below seeds it from existing stamps so legacy rows satisfy the invariant too.

CREATE TABLE IF NOT EXISTS listing_owners (
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (listing_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_listing_owners_user ON listing_owners(user_id);

-- Backfill: every existing owner_user_id stamp becomes that listing's primary owner row.
INSERT OR IGNORE INTO listing_owners (listing_id, user_id)
SELECT id, owner_user_id FROM listings WHERE owner_user_id IS NOT NULL;