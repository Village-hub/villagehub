# Village Hub — Cloudflare Exit Plan

**Goal:** leaving Cloudflare should be a weekend job, not a rescue mission. These are architectural constraints, not aspirations — they're enforced in review (see CONTRIBUTING.md).

## Why exit is feasible at all

- **D1 *is* SQLite.** The schema in `migrations/` is plain standard SQL — no D1-specific types or extensions. Any SQLite host can serve it.
- **R2 speaks the S3 API.** Any S3-compatible store (Backblaze B2, Wasabi, MinIO self-hosted) replaces it behind one adapter.
- **The app is server-rendered HTML from a single ESM Worker.** It runs anywhere Node runs (VPS with `node:sqlite`/better-sqlite3, Fly.io, Railway) or any Workers-compatible platform.

## Rules (enforced in PR review)

1. **Bindings behind adapters.** All access to the database (`lib/db.js`), object storage (`lib/storage.js`, Phase 5) and email (`lib/mail.js`) goes through thin modules. Business logic never touches CF-specific APIs directly.
2. **No CF-only services in the request path.** No KV, no Durable Objects, no Workers Analytics Engine dependency, no CF rate-limiting rules as a security control. Rate limiting = app-level counters in D1 (portable).
3. **Plain SQL only** in migrations — standard SQLite types and built-ins (`datetime('now')` etc.). No D1-only extensions.
4. **Sessions are stateless HMAC cookies** signed with an env secret; magic-link tokens stored *hashed* in D1, single-use. Works on any host with Web Crypto (Node ≥ 18 has it globally).
5. **Images resized client-side** (Canvas API) before upload; server validates dimensions/size only. Avoids dependence on CF Images (paid) or CPU-heavy server resizing.
6. **Email behind `mail.js`** — dev: console provider; prod: any provider (Resend free / SMTP relay). Swapping providers is a one-file change.
7. **Every CF-only feature needs an entry here** justifying the lock-in *before* it ships, plus a [Decision Log](docs/DECISIONS.md) row.

## Migration path if we ever leave

| Concern | Cloudflare now | Exit target | Effort |
|---|---|---|---|
| Compute | Workers | Node on VPS / Fly.io / Railway (or any Workers-compatible host) | Adapter-level; app code unchanged |
| Database | D1 | SQLite file via `db.js` adapter — restore from `npm run db:export` dump | One adapter + one dump restore |
| Images | Separate private R2 Standard buckets | S3-compatible via `storage.js` | Copy objects with keys intact alongside the SQL export. Reconcile the budget before reopening writes. Replace the Cloudflare Images binding in entry.js with a full WebP decoder checking width and height and returning a boolean, as in smoke-covers.mjs. Retain the frame and size checks. |
| Email | Resend / SMTP | Same — already provider-agnostic | None |
| Village addresses | Paths on the main host (`/<county>/<village>`) | The same paths. No wildcard DNS, wildcard certificate or catch-all vhost | None |
| Analytics | CF Web Analytics | Optional; graceful degradation or self-hosted | None required |

## Proving the exit path (not just claiming it)

- `npm run db:export` — dumps local D1 to `exports/local-dump.sql`.
- `npm run exit:dry-run` — loads that dump into plain SQLite via Node's built-in `node:sqlite` and runs verification queries. **If this passes, the database leaves Cloudflare untouched.**
- Run the dry run at least once per phase that adds migrations.

## Watch list (what would make exit hard)

- Growing reliance on CF-only bindings (KV / DO / Queues / Images / AI) — forbidden by rules 1–2 without a logged exception.
- Email deliverability reputation tied to one provider — keep the adapter swappable and monitor bounces.
- Village address assumptions - `villageAddress()` (lib/village.js) must stay a pure path function with no CF-specific request properties. Villages need no subdomains since v0.16.0.
- Asset-first routing — Wrangler serves `public/` assets *before* the Worker runs; `run_worker_first: ["/"]` in wrangler.jsonc keeps `/` reaching the hostname dispatcher. Any new asset-backed path that needs Worker logic must be added there or it will silently bypass the app.

### Rough visitor location

`approximateLocation()` in `lib/location.js` is the only code that reads Cloudflare's `request.cf`. It lists nearer villages first and is optional. On another host it returns null and the directory stays alphabetical. To keep the ordering elsewhere, return a latitude and longitude from that one function. Search by name or postcode district and the home village are plain SQL and move unchanged.

### Worker diagnostics

Replace Cloudflare metrics and live logs with host request counts, duration and error metrics plus the existing fixed application error labels. No stored log history or telemetry SDK needs migration.

## Optional UAT address

The optional uat.villagehub.uk front end uses a Cloudflare Worker Custom Domain.
On exit, drop the alias or replace src/uat-host.mjs with a reverse proxy preserving
its fixed destination, origin checks, session cookie isolation and noindex header.

## Weekly digest portability

The optional 0.18 scheduler uses a Worker scheduled handler. On another host, run the same delivery function on Mondays at 08:00 through 08:45 UTC every five minutes. Keep the SQLite consent and slot records and disable the old schedule before cutover. Keep the mail adapter and opt-out path. Logo files use the same storage adapter and backup requirements as covers. Copy objects for both listing keys.
