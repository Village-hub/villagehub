# Detailed phase checklist

[Dashboard](../project.md) | [Decision Log](DECISIONS.md) | [Current release checklist](ROADMAP.md)

## Phase 0 — Repo & tooling foundation *(cost: $0)*

- [x] `.gitignore` (node_modules, .wrangler, .dev.vars)
- [x] `package.json` with wrangler; scripts: `dev`, `deploy`
- [x] Local dev verified (`npm run dev`) — `/` serves static assets (200), `/api/*` hits the Worker stub (501) on wrangler 4.171.1
- [x] Repo layout settled: `src/worker/index.js`, `public/`, `schema.sql`

## Phase 1 — Domain & landing page *(cost: ~£10/yr domain)*

- [x] Register `villagehub.uk` and configure production DNS and Brevo domain authentication.
- [x] Proxied apex and wildcard DNS with production Worker routes. Keep these routes out of UAT configuration.
- [x] Professional, modern landing page (hero, "find your village", signup CTA) — warm & rural theme, hand-written CSS; the static file was replaced by a Worker-rendered route on 2026-12-12 and the warm theme (`public/styles.css` + full document markup in `src/worker/routes/directory.js`) restored inside it on 2026-12-13 (see Decision Log)
- [x] Tideswell seeded as first village — idempotent seed.sql (NOT EXISTS guards, double-run verified); launch-day copy replaces the `[demo] `-prefixed rows shipped with PR-4 (Decision Log 2026-12-15)

## Phase 2 — Data core: D1 schema *(cost: $0)*

- [x] `schema.sql`: `villages` (incl. `moderation_level`: auto | approve_featured_only | approve_all), `users`, `village_members` (roles), `listings` (incl. `status`: pending | published | rejected), `listing_images`, `categories`, `village_requests` (approval queue) — real schema in `migrations/0001_initial.sql`; `schema.sql` kept as a summary
- [x] Migrations workflow (`wrangler d1 migrations`) — npm scripts `db:migrate:local` / `db:migrate:remote`, verified against local Miniflare
- [x] Seed script for Tideswell — `seed.sql` + `npm run db:seed`, idempotent (NOT EXISTS guards, verified by double-run)

## Phase 3 — Auth & identity *(cost: $0)*

- [x] Migration `0002_auth.sql`: `magic_links` (tokens stored hashed, expiry, single-use)
- [x] Magic-link login behind a `mail.js` provider adapter (local dev: console; deployed: Brevo transactional API via `BREVO_API_KEY` — Decision Log 2026-12-11)
- [x] Stateless HMAC signed-cookie sessions (`auth.js`, secret from env — no CF-specific session APIs) + logout
- [x] `/manage` provides sign-in, onboarding, listing management and role-specific controls.
- [x] New-village request approval flow (`village_requests`) — shipped with Phase 5: Site Owner admin block on `/manage` (approve → create village + grant requester Village Owner; reject), smoke-tested (`npm run smoke:onboarding`, `smoke:roles`)
- [x] Village Owner settings page: choose moderation level per village — landed with the listing-moderation slice: per-owned-village "Village management" card on `/manage` (POST `/api/manage/villages/:slug/settings`, validated against the schema CHECK values)
- [x] Exit path proven: `npm run db:export` + `npm run exit:dry-run` (D1 export → plain SQLite restore, see EXIT_PLAN.md) — verified 2026-12-08: 9 tables restored, tideswell queryable
- [x] Smoke test: `node scripts/smoke-auth.mjs` — 15/15 checks pass against local dev server (login flow, cooldown, single-use tokens, tamper rejection, logout, HTML responses carry a `text/html` content type)

## Phase 4 — Public village pages *(cost: $0)*

- [x] Migration `0003_village_features.sql`: `events`, `posts`, `group_pages`, `listings.kind` column
- [x] Dynamic rendering of `<slug>.villagehub.uk` from D1 (single Worker, pure hostname → slug resolver) — verified locally via the `*.localhost` convention (`npm run smoke:village`, 21/21 incl. HTML content-type regression checks); production wildcard custom domain is Phase 1 config
- [x] Listings follow category order. Each card links to its public listing page and shows a category or business/group label.
- [x] Monthly calendar above content on mobile and beside it on wider screens. Event dates link to agenda entries. The full calendar supports organiser filtering and calendar downloads.
- [x] "Latest from the village" summary block — v1 renders the chronological feed; featured-pin ordering shipped with the Phase 5 pinning UI (home orders `featured DESC`, 📌 marker on pinned posts — `npm run smoke:phase5`)
- [x] Group template pages rendered from structured fields (about, meets, activities, contacts, how-to-join) — public `/groups/<slug>` routes on the village subdomain render straight from `group_pages`; CRUD via the /manage dashboard forms (`npm run smoke:phase5`)
- [ ] Featured carousel (large pinned posts/images rotate) *(deferred post-v1.0.0)*
- [x] 404 / "village not found" page with signup CTA — shipped: Worker-rendered via `layout()` on every host, real 404 status + security headers (PR-4); village-not-found carries the signup/request CTAs and is smoke-tested (`npm run smoke:village`)

## Phase 5 — Self-serve management *(cost: $0)*

- [ ] Dedicated business/group onboarding remains open. The village page supports claiming an existing listing and choosing the type when suggesting a new one.
- [x] Business feed posting UI — chronological, text-first v1 (no comments/likes/reactions by design); `/post` on each village subdomain is owner/editor-gated (`npm run smoke:phase5`)
- [x] Group template editor (structured optional fields) — create/edit/delete forms on the /manage dashboard with public `/groups/<slug>` rendering; the "link to existing website" alternative rides the existing `/submit` listing flow (`listings.url`) rather than a dedicated UI
- [ ] Image upload with client-side Canvas resize → R2 via `storage.js` adapter; server validates dimensions/size
- [x] Moderation queue UI respecting each village's chosen level — `/submit` is now level-aware (`auto` publishes instantly, others stay pending for the owner), signed-in submitters are stamped as `listings.owner_user_id`, and the `/manage` "Village management" card gives owners an approve/reject queue + moderation-level setting; submit-form/thank-you copy adapts per-village so businesses aren't surprised by delays — smoke-tested (`npm run smoke:listings`)
- [x] Owner/editor pinning of posts for the village summary block — feature/unfeature/delete endpoints; pinning is exclusive per village (featuring a second post unfeatures the first); home orders `featured DESC` with a 📌 marker (`npm run smoke:phase5`)
- [x] Migration `0004_roles.sql` (additive only): `users.is_site_owner`, `listings.owner_user_id` (+ index), `village_requests.requested_name` + `reviewed_by/reviewed_at` audit columns — see Roles & permissions; folded into one migration so the approval queue ships complete
- [x] Site Owner bootstrap: `SITE_OWNER_EMAILS` env allowlist checked at sign-in sets `users.is_site_owner`; portable, survives DB resets, no chicken-and-egg seeding (Decision Log 2026-12-08) — smoke-tested (`npm run smoke:roles`)
- [x] Admin block on `/manage` for Site Owners: village_requests approval queue (approve → create village + grant requester Village Owner; reject) and add/remove Site Owners by email — plain server-rendered forms, POST-redirect-GET banners
- [x] Village Owner member management: owners can grant `village_members.role = 'owner'` (co-owners) or `'editor'` within their own village — editors get content moderation only (feed posting, group pages); governance endpoints stay owner-only. v1 grants only to emails that already have a `users` row (invitee must have signed in once); invite flow for unknown emails is a later refinement
- [x] Migration `0006_listing_owners.sql` (additive only): `listing_owners` set table + backfill from `listings.owner_user_id`; ownership succession via the `/manage` "Your listings" card — any current owner adds/removes co-owners self-serve, transfers primary ownership; Village Owner/Site Owner keep a governance override. Last-owner guard applies to everyone (add a replacement first); v1 rule: targets must already have signed in once (`npm run smoke:phase5`)

## Phase 6 — Onboarding & growth *(cost: $0)*

- [x] Public new-village request form (creates `village_requests` rows; approved via the Site Owner admin block built in Phase 5 — see Roles & permissions) — shipped as `/request-village` + `POST /api/village-requests`; smoke:onboarding covers anonymous/signed-in submission, slug validation, pending-dedupe and post-rejection cooldown
- [x] "What best describes you?" onboarding block on `/manage` after first sign-in: resident / would like to start a village (→ village request) / runs a business or group (→ claim-or-create listing flow); updatable later from the same page — see Roles & permissions. Intent persisted as `users.role_intent` (migration 0005); the business/group branch explains how to claim or suggest a listing.
- [ ] Optional evolution if per-village duplication of business details becomes a problem: normalised `entities` + `entity_villages` tables giving one source of truth across villages (see Roles & permissions) — Phase 8's structured profiles (hours, links, kind) make cross-village duplication costlier; the revisit trigger is defined in the Phase 8 cross-cutting notes
- [x] SEO/OG meta per village, sitemap — shipped 2026-12-15 (PR-4): canonical + Open Graph/Twitter meta on village pages; `/sitemap.xml` built from D1 at request time (`src/worker/routes/site.js`, host-agnostic — no CF-specific APIs per EXIT_PLAN rule 2) so newly approved villages appear without a deploy; plus `/robots.txt`. Site-level OG image + PNG favicon landed with the brand graphics — see docs/brand-assets.md
- [x] RSS/Atom feed per village + events `.ics` subscription link — shipped as RSS 2.0 (`lib/rss.js`, `/feed` on each village subdomain, linked from the village footer) plus an aggregate upcoming-events calendar at `/events.ics`; per-event `.ics` downloads pre-date Phase 6; smoke-tested (`npm run smoke:events`). Atom rejected in favour of RSS for widest reader support (Decision Log 2026-12-12)
- [x] Feed discovery polish — shipped 2026-12-15 (PR-4): `feedHref` head slot wired into the village shell (`<link rel="alternate" type="application/rss+xml">`) and a visible `/events.ics` subscription link on each calendar page; footer already links `/feed`
- [x] Search: LIKE-based filters first (portable) — village name/slug `?q=` filtering shipped with the Worker-rendered directory (`src/worker/routes/directory.js`, literal `%`/`_` escaped; `npm run smoke:directory`); SQLite FTS5 still deferred until needed
- [x] Accessibility pass (WCAG AA) — first-pass fixes landed 2026-12-10 (skip links on both shells, `lang="en-GB"`, calendar `<caption>`/`scope="col"`, `<fieldset>`+`<legend>` for radio groups, sr-only text for decorative emoji/arrows, `prefers-reduced-motion`); contrast verification + focus rings landed 2026-12-15 (PR-4): dual-tone `:focus-visible` ring keeps ≥3:1 on cream and dark surfaces; `--green-500`/`--honey-dark` darkened for AA text contrast. Inline field-level errors remain a separate open item below
- [x] Self-service account-deletion flow — v0.2.0: danger-zone card on `/manage` → typed-email interstitial (`/manage?confirm-delete=1`) → guarded `POST /api/manage/account/delete`; governance guards refuse to strand roles (last Site Owner; sole Village Owner per village must promote a co-owner first), then one explicit atomic batch erases every user-keyed row with listing-ownership succession — no FK-cascade reliance (`PRAGMA foreign_keys = ON` is never issued, so cascades would silently differ between local and remote D1); text columns that merely mention the email are retained as attribution/audit history (Decision Log 2026-12-11) — smoke-tested (`npm run smoke:account-delete`)
- [x] Privacy page — shipped 2026-12-15 (PR-4): host-agnostic plain-English notice at `/privacy` on every host (`src/worker/routes/site.js`), footer-linked from both shells; covers stored data, self-service erasure via the /manage danger zone and how to reach a human. UK ICO fee check remains open as Track B item 4 (non-code)
- [ ] Analytics wired up (Cloudflare Web Analytics — optional, graceful degradation per EXIT_PLAN.md)
- [x] Dynamic village directory — shipped as a Worker-rendered apex route (`src/worker/routes/directory.js`): approved villages render from D1 as cards with published-listing counts, and the hero search box now hits a server-side LIKE filter (name/slug); static `public/index.html` deleted 2026-12-12 — app pages keep one rendering path (`layout()`), while the landing renders its own warm-theme document since 2026-12-13 (`npm run smoke:directory`) *(fleet review 2026-12-11)*
- [x] Event creation & management UI for Village Owners/Editors — shipped as `/events/manage` (+ per-event edit at `/events/manage/<id>`) on each village subdomain, gated by `canModerateVillage` (owner and editor tiers both pass — event CRUD is content moderation); UK wall-time → UTC conversion on save; `created_by_email` attribution stamped on insert; cross-village scoping probes prove a foreign event id no-ops (`npm run smoke:events`) *(fleet review 2026-12-11)*

## Phase 7 — Polish & launch *(cost: $0)*

- [x] Performance check — 2026-12-15: static assets served asset-first by Cloudflare with immutable caching; Worker-rendered HTML sends `Cache-Control: no-store` on session-dependent pages (`/manage`, auth errors) and CSP/nosniff/Referrer-Policy everywhere (PR-2 hardening bundle); image sizing deferred to the R2 upload item (placeholder art is small, pre-sized PNGs)
- [x] v0.7.0 review covers request methods, origin checks, session cookies, rate limits and role boundaries. File uploads remain deferred and require validation before introduction.
- [x] **Listing URL scheme validation** — fixed 2026-12-13: shared `lib/validate.js` (`isHttpUrl`, absolute http(s) only) gates the public `/submit` url field server-side (err banner otherwise) and the village-page render re-checks every stored `listings.url` before emitting `<a href>`, so legacy bad rows can never navigate; negative + positive smoke coverage in `npm run smoke:listings` *(fleet review 2026-12-11 — High)*
- [x] **Session invalidation on account deletion** — fixed 2026-12-13: sessions embed the signer's `users.id`; `verifySession` requires a matching live row, so erasure kills stale cookies at the single choke point every route already passes through — no tombstone table, no session epoch, no migration (`users.id` AUTOINCREMENT → ids never reused); resurrection probe in `npm run smoke:account-delete` *(fleet review 2026-12-11 — High)*
- [x] **Public-write abuse limits** — fixed 2026-12-14: D1 fixed-window counters (migration `0007_rate_limits.sql`, `lib/rate-limit.js`) cap `/submit` at 10/hr/IP and magic-link requests at 5/hr/IP + 200/day site-wide (env-overridable `RATE_LIMIT_*`; per-IP buckets only enforce when the client IP is known — inert under local wrangler dev, exercised via spoofed X-Forwarded-For in `npm run smoke:security`); `parseCookies` treats malformed %-escapes as absent instead of throwing URIError → unauthenticated 500s *(fleet review 2026-12-11)*
- [x] **Response-hardening bundle** — fixed 2026-12-14: CSP (`default-src 'self'`; styles keep `unsafe-inline`, scripts need none), nosniff + Referrer-Policy on every Worker-rendered response via the index.js wrapper; same-origin Origin check on state-changing POSTs (CSRF defence-in-depth behind SameSite=Lax); `Cache-Control: no-store` on `/manage` + auth error pages; the app's only inline handler (event-delete confirm) moved to `public/app.js` + `data-confirm` so CSP stays strict for scripts *(fleet review 2026-12-11)*
- [x] Focus-visible ring audit — shipped 2026-12-15 (PR-4): dual-tone `:focus-visible` ring (dark-green outline + honey halo; inverted variant inside the dark header/footer block) keeps ≥3:1 contrast on both cream and dark surfaces across all server-rendered pages
- [ ] Dark mode support (`prefers-color-scheme`) — pages are currently pinned light via the `color-scheme` meta *(deferred post-v1.0.0)*
- [ ] Inline field-level validation errors (forms currently surface errors as page banners only) *(banners remain the v1 error surface; revisit if UX feedback demands it)*
- [ ] Responsive images / `srcset` for hero art and listing imagery once real village photos land *(rides the R2 upload item — Decision 5: post-launch v1.0.x)*
- [x] **CI workflow** — shipped 2026-12-13: `.github/workflows/ci.yml` runs every `scripts/smoke-*.mjs` suite (auto-discovered glob, so new suites join with no workflow edit) against local-mode `wrangler dev` + fresh D1 on PRs into uat — npm ci → smoke-only `.dev.vars` → migrate+seed → readiness probe → sequential suites; `dev-server.log` uploaded as an artifact on failure; `workflow_dispatch` for manual uat verification. Linux runners sidestep the Windows batch-run flakiness (libuv `-1073740791`, D1 `SQLITE_BUSY`); $0 for a public repo *(fleet review 2026-12-11)*
- [x] **Global error boundary + mail resilience** — fixed 2026-12-14: index.js fetch wrapper renders a friendly 500 (layout() shell) with structured console logging; `sendMail` wrapped in try/catch → friendly 502; `AbortSignal.timeout(10s)` on Brevo/Resend fetches; `/api/health` probe added (`{ ok, version }`) *(fleet review 2026-12-11)*
- [x] Governance audit trail — listing approve/reject, role grants, post deletion and account erasure leave no record of who did what (only `village_requests` has reviewed_by); minimal additive migration (actor_email, action, target, created_at) or structured console logs first; supports the privacy/ICO item above *(fleet review 2026-12-11)* — **shipped 2026-12-14** as `governance_events` (migration 0009 + `lib/governance.js`); Site Owner read view deferred until needed
- [x] **D1 query & index hygiene** — shipped 2026-12-14 (PR 3a): opportunistic bounded purge of expired/used `magic_links` rows + stale `rate_limits` windows piggybacked on the request-link path (`lib/auth.js`, `lib/rate-limit.js`); `village_members(user_id)` index (`migrations/0008_d1_hygiene.sql`); myListings N+1 co-owner loop collapsed into one grouped query + JS Map (`routes/manage.js`); stale PRAGMA claim in `migrations/0001_initial.sql` corrected comment-only *(fleet review 2026-12-11)*
- [ ] Consolidate repeated app styles and redirect helpers when working on the affected routes. Keep the standalone landing theme.
- [x] The v0.4.0 candidate folds ICS by UTF-8 byte count. `scripts/smoke-helpers.mjs` checks Unicode, calendar dates, shared validation and version parity.
- [ ] Document `/api/manage/*` status semantics — every failure is a 302 + ?err= redirect (browser PRG), inconsistent with index.js's JSON 501 contract for unknown /api/*; add content negotiation (auth.js errorResponse pattern) or document the browser-only contract in README *(fleet review 2026-12-11)*
- [x] Branded apex 404 page — shipped 2026-12-15 (PR-4): Worker-rendered via `layout()` rather than a static `public/404.html` (one rendering path; CF routes everything through the Worker anyway); real 404 status + security headers replace the bare 'Not found' fallback *(fleet review 2026-12-11)*
- [x] `/api/health` endpoint — shipped with PR-2 abuse hardening (responds `{ ok, version }` on any host); per-deploy markers stay backlog *(fleet review 2026-12-11)*
- [x] Deploy production Worker with separate D1, verified sender and explicit Tideswell ownership. Verify directory, calendar and public listing access.
- [ ] After v0.10.0, begin the [Tideswell beta](BETA.md) with friends and real businesses. Continue development during beta from v0.11.0.
- [ ] After beta, review findings, complete remaining [operator checks](PREPROD_PLAN.md) and obtain formal v1.0.0 launch sign-off.
- [ ] Announce + invite first contributing villages *(post-launch)*

## Phase 8 — Growth: clubs, businesses & governance *(scoped 2026-12-11; cost: $0)*

Growth feature set for when the site scales: village owners creating unclaimed club/business listings that organisations claim later, a Site Owner registry to see and manage every village, structured opening/meeting times, event attribution aggregating into the village calendar, Facebook links per village, multiple URLs per organisation, and GitHub contributor badges. Constraints carried forward: additive-only migrations, portable plain SQL behind the existing adapters (EXIT_PLAN rules 1–2), privileged grants always approved by the right authority, no new runtime dependencies.

### Organisations & claiming
- [x] Migration `0011` adds a private claim email, archive timestamp and pending requests. Existing listings stay active.
- [x] Village and Site Owners can publish unclaimed businesses and groups. They and listing owners can edit, archive and restore. Moderated villages review organisation edits before republication.
- [x] Public claims return to the listing after sign-in. Matching verified addresses can claim immediately. Other requests and all display-mode claims require Village or Site Owner review. Ownership grants no village role.
- [x] Migration `0012` stores a bounded schedule and links in `listings.profile_json`. Both change atomically with listing moderation. Legacy listings remain visible.
- [ ] Onboarding type chooser — `role_intent = 'business_group'` branch asks club vs business (→ `listings.kind`) and routes to the create/claim flow; closes the Phase 5 open item "kind-divergent signup flow is still open"
- [x] Weekly UK opening and meeting times with current availability. New submissions and profile edits require at least one time range or day by arrangement.
- [x] Five additional labelled HTTP(S) links per listing, editable alongside the primary website.

### Calendar & events
- [x] Published local organisers on events, calendar filters and attribution in both ICS outputs.
- [ ] Recurring meeting expansion *(future consideration)* — generate next N occurrences from structured weekly schedules instead of manual duplicate rows (Decision Log 2026-12-08 keeps recurrence = multiple rows for now); revisit once hours are structured

### Villages & governance
- [x] Village Facebook links shipped in migration `0010` with host validation and directory and village rendering.
- [x] Site Owner registry with counts, activity, moderation override and audited suspension and restoration. Suspended villages leave discovery and block village writes.
- [x] Public business and group pages at `/listings/<id>` with village-scoped access, public fields and claim links on village cards. Site Owners and Village Owners can review suggestions separately from ownership requests.
- [x] Search and category/type filters in UAT (#68). Run the organisations and listings suites for publication and isolation checks.

### Badges & identity
- [ ] GitHub contributor badge — `user_badges` table (email, badge_type TEXT CHECK extensible beyond 'github_contributor', granted_by, granted_at) rather than a users column, so future badge types ride the same machinery; Site Owner admin UI grants/revokes by email; optional helper verifies the GitHub username exists via public `api.github.com/users/:login` before granting (unauthenticated rate limit noted); render next to author names in posts/feed where the user is identifiable
- [ ] Claim & grant notifications *(nice-to-have)* — email village owners when a listing is claimed and log badge grants; depends on Brevo production mail (Phase 7 launch)

### Cross-cutting notes
- [x] Privacy notice covers claim contacts and requests. `npm run smoke:organisations` checks matching and reviewed claims.
- [ ] Review badge privacy and ICO requirements. Add tests for badge grants when implemented.
- [ ] Revisit `entities` normalisation trigger — structured profiles (hours, links, kind) now duplicate per village row for cross-village organisations; define the concrete trigger (e.g. an organisation active in 3+ villages, or hours edited across N rows) and decide before that scale is reached (Phase 6 optional item, Decision Log 2026-12-08)

---
