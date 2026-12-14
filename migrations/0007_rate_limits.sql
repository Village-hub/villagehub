-- Village Hub — app-level rate limiting counters (PREPROD_PLAN PR-2, Decision 4)
-- Applied locally with:  npm run db:migrate:local
-- Additive only (project.md conventions): new table; no existing schema changes.
--
-- Fixed-window counters behind the portable limiter in src/worker/lib/rate-limit.js:
--   bucket      what is being counted — e.g. 'submit:<ip>' (per-IP hourly),
--               'link-ip:<ip>' (per-IP hourly), 'link-global' (daily; protects the
--               Brevo quota once live). Buckets are plain strings, so a future
--               per-email or per-village window needs no schema change.
--   window_key  UTC window label computed by the limiter: 'YYYY-MM-DDTHH' (hourly)
--               or 'YYYY-MM-DD' (daily). Windows roll over on their own — old rows
--               simply stop being read; opportunistic pruning is PR-3 D1 hygiene.
--   count       hits within that window, incremented by one atomic upsert statement
--               (D1 serialises writes, so there is no read-modify-write race).

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket      TEXT    NOT NULL,
  window_key  TEXT    NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_key)
);