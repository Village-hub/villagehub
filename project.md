# Village Hub — Project Plan

**villagehub.uk** — an open source community hub where villages get their own subdomain page (e.g. `tideswell.villagehub.uk`) linking to Facebook groups, community groups, clubs, pubs and restaurants. Self-serve: businesses and groups manage their own listings through a management section; everyone else just sees the site.

**First village:** Tideswell (`tideswell.villagehub.uk`). New villages self-register and are approved by the platform owner before a subdomain is created.

---

## Guiding Principles

1. **Cost-first — $0/month target until the project earns.** Every phase notes its cost impact. Anything that breaks $0 requires an explicit entry in the Decision Log justifying it.
2. **Open source (AGPL-3.0).** The repo is public on GitHub so community members can contribute. Phases below are written as tickable checkboxes — claim one by opening a PR that ticks it. See [CONTRIBUTING.md](./CONTRIBUTING.md).
3. **Community-owned.** AGPL means no one can take the platform proprietary by hosting a modified copy without open-sourcing it. Villages own their content; the platform stays free at the point of use.
4. **No framework bloat.** Server-rendered HTML from a single Worker keeps CPU, cost and contributor onboarding minimal.

## Stack (all Cloudflare free tier)

| Concern | Choice | Free-tier headroom | Cost impact |
|---|---|---|---|
| Hosting/compute | Cloudflare Workers | 100k requests/day | $0 |
| Database | D1 (SQLite) | 5 GB storage, 5M reads/day | $0 |
| Images | R2 + free CDN cache; resize on upload in Worker | 10 GB storage, no egress fees | $0 |
| Email (magic links) | Free transactional tier to start (e.g. Resend free: 100/day); fallback Cloudflare Email Workers + free SMTP | Plenty at village scale | $0 |
| Analytics | Cloudflare Web Analytics (cookieless — no consent banner) | Unlimited-ish | $0 |
| Domain | `villagehub.uk` (~£10/year) | The only fixed expense | ~£10/yr |

## Progress Dashboard

| Phase | Status | Last updated |
|---|---|---|
| 0 — Repo & tooling foundation | ✅ Done | 2026-12-07 |
| 1 — Domain & landing page | 🟡 In progress | 2026-12-07 |
| 2 — Data core (D1 schema) | ✅ Done | 2026-12-07 |
| 3 — Auth & identity (magic links, sessions) | 🟡 In progress | 2026-12-08 |
| 4 — Public village pages (categories, events calendar, feed summary) | 🟡 In progress | 2026-12-08 |
| 5 — Self-serve management (feeds, templates, images) | ⬜ Not started | — |
| 6 — Onboarding & growth (+ RSS/ICS feeds, privacy) | ⬜ Not started | — |
| 7 — Polish & launch | ⬜ Not started | — |

Status legend: ⬜ not started · 🟡 in progress · ✅ done

---

## Phase 0 — Repo & tooling foundation *(cost: $0)*

- [x] `.gitignore` (node_modules, .wrangler, .dev.vars)
- [x] `package.json` with wrangler; scripts: `dev`, `deploy`
- [x] Local dev verified (`npm run dev`) — `/` serves static assets (200), `/api/*` hits the Worker stub (501) on wrangler 4.171.1
- [x] Repo layout settled: `src/worker/index.js`, `public/`, `schema.sql`

## Phase 1 — Domain & landing page *(cost: ~£10/yr domain)*

- [ ] Buy/configure `villagehub.uk` on Cloudflare
- [ ] Wildcard custom domain `*.villagehub.uk` attached to Worker
- [x] Professional, modern landing page (hero, "find your village", signup CTA) — warm & rural theme, hand-written CSS, verified via `npm run dev`
- [ ] Tideswell seeded as first village

## Phase 2 — Data core: D1 schema *(cost: $0)*

- [x] `schema.sql`: `villages` (incl. `moderation_level`: auto | approve_featured_only | approve_all), `users`, `village_members` (roles), `listings` (incl. `status`: pending | published | rejected), `listing_images`, `categories`, `village_requests` (approval queue) — real schema in `migrations/0001_initial.sql`; `schema.sql` kept as a summary
- [x] Migrations workflow (`wrangler d1 migrations`) — npm scripts `db:migrate:local` / `db:migrate:remote`, verified against local Miniflare
- [x] Seed script for Tideswell — `seed.sql` + `npm run db:seed`, idempotent (NOT EXISTS guards, verified by double-run)

## Phase 3 — Auth & identity *(cost: $0)*

- [x] Migration `0002_auth.sql`: `magic_links` (tokens stored hashed, expiry, single-use)
- [x] Magic-link login behind a `mail.js` provider adapter (dev: console; prod: Resend free tier or SMTP — decision pending)
- [x] Stateless HMAC signed-cookie sessions (`auth.js`, secret from env — no CF-specific session APIs) + logout
- [x] `/manage` gated by auth: login page + signed-in dashboard skeleton
- [ ] Village-owner approval flow for new subdomain requests (`village_requests`) — deferred to Phase 4 (needs village_members wiring first)
- [ ] Village owner settings page: choose moderation level per village — deferred to Phase 4/5
- [x] Exit path proven: `npm run db:export` + `npm run exit:dry-run` (D1 export → plain SQLite restore, see EXIT_PLAN.md) — verified 2026-12-08: 9 tables restored, tideswell queryable
- [x] Smoke test: `node scripts/smoke-auth.mjs` — 14/14 checks pass against local dev server (login flow, cooldown, single-use tokens, tamper rejection, logout)

## Phase 4 — Public village pages *(cost: $0)*

- [x] Migration `0003_village_features.sql`: `events`, `posts`, `group_pages`, `listings.kind` column
- [x] Dynamic rendering of `<slug>.villagehub.uk` from D1 (single Worker, pure hostname → slug resolver) — verified locally via the `*.localhost` convention (`npm run smoke:village`, 20/20); production wildcard custom domain is Phase 1 config
- [x] Category sections in owner-defined order (`categories.sort_order`)
- [x] Events calendar: server-rendered month grid + upcoming list; one-off events v1 (UTC stored, UK displayed); `.ics` download per event — smoke-tested incl. invalid-month redirect and missing-event 404
- [x] "Latest from the village" summary block — v1 renders the chronological feed; featured-pin *ordering* arrives with the Phase 5 pinning UI (`posts.featured` column already exists)
- [ ] Group template pages rendered from structured fields (about, meets, activities, contacts, how-to-join) — table + seed data exist; route rendering pending
- [ ] Featured carousel (large pinned posts/images rotate)
- [ ] 404 / "village not found" page with signup CTA — page exists and is smoke-tested; signup CTA copy pending Phase 6 onboarding

## Phase 5 — Self-serve management *(cost: $0)*

- [ ] Business/group signup → claim or create listing (flow diverges by `listings.kind`)
- [ ] Business feed posting UI — chronological, text-first v1 (no comments/likes/reactions by design)
- [ ] Group template editor (structured optional fields) + "link to existing website" alternative
- [ ] Image upload with client-side Canvas resize → R2 via `storage.js` adapter; server validates dimensions/size
- [ ] Moderation queue UI respecting each village's chosen level (`auto` publishes instantly; others route through owner approval); signup copy adapts per-village so businesses aren't surprised by delays
- [ ] Owner/editor pinning of posts for the village summary block

## Phase 6 — Onboarding & growth *(cost: $0)*

- [ ] New village request form + owner approval queue UI
- [ ] SEO/OG meta per village, sitemap, favicon
- [ ] RSS/Atom feed per village + events `.ics` subscription link
- [ ] Search: LIKE-based filters first (portable); SQLite FTS5 only if needed later
- [ ] Accessibility pass (WCAG AA)
- [ ] Privacy page + account-deletion flow (FK cascades already support it); note UK ICO position before launch
- [ ] Analytics wired up (Cloudflare Web Analytics — optional, graceful degradation per EXIT_PLAN.md)

## Phase 7 — Polish & launch *(cost: $0)*

- [ ] Performance check (CF cache headers, image sizing)
- [ ] Security review: app-level rate limiting via D1 counters (portable), upload validation, cookie hardening
- [ ] Launch Tideswell publicly 🎉
- [ ] Announce + invite first contributing villages

---

## Decision Log

| Date | Decision | Rationale |
|---|---|---|
| 2026-12-07 | Cloudflare-native stack (Workers + D1 + R2) | Already provisioned; entire free tier covers village-scale traffic at $0 |
| 2026-12-07 | Per-village moderation levels (`auto` / `approve_featured_only` / `approve_all`) chosen by each village owner in settings | Trust-based where appropriate, moderated where needed; keeps approval logic local to the community that owns it |
| 2026-12-07 | AGPL-3.0 license retained | Community-owned platform; prevents proprietary take-under of hosted modifications |
| 2026-12-07 | Tideswell is first village / first user | Seed content and design partner |
| 2026-12-08 | Build order: auth-first (Phase 3 identity → Phase 4 public pages → Phase 5 self-serve) | Everything user-generated flows from identity; building auth first avoids rework in management UIs |
| 2026-12-08 | Events v1: one-off events only, UTC stored / UK displayed; recurring = multiple rows for now | Single timezone at village scale keeps it simple; RRULE proper is a later nice-to-have |
| 2026-12-08 | Posts/feed v1: text-only chronological feed; village summary via owner/editor `featured` pin — no comments/likes/reactions | Engagement metrics create moderation burden and ranking questions that contradict timestamp-order intent |
| 2026-12-08 | Group pages use structured optional fields, not free-form HTML | Predictable rendering, easy moderation, no XSS surface; "link to existing website" reuses `listings.url` |
| 2026-12-08 | Cloudflare exit discipline: DB/storage/email behind adapters, plain SQL schema, client-side image resize, proven export path | Leaving CF should be a weekend job, not a rescue mission — see EXIT_PLAN.md; any CF-only feature needs a Decision Log entry justifying lock-in |
| 2026-12-08 | `assets.run_worker_first: ["/"]` in wrangler.jsonc so `/` reaches the Worker for hostname dispatch | Wrangler's asset-first routing serves `public/index.html` for `/` *without* invoking the script — village subdomains never rendered until this fix. Apex hosts still fall through to `ASSETS.fetch()` and get the static landing page. Config-only; no CF lock-in (any host can order its middleware similarly) |
| 2026-12-08 | Local village testing uses the `*.localhost` convention + per-request DNS override in smoke tests | Browsers resolve every `<slug>.localhost` to loopback natively; Node on Windows does not (ENOTFOUND). `scripts/smoke-village.mjs` overrides DNS lookup per request instead of editing the hosts file — zero system config needed |