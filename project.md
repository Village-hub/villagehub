# Village Hub — Project Plan

**villagehub.uk** — an open source community hub where villages get their own subdomain page (e.g. `tideswell.villagehub.uk`) linking to Facebook groups, community groups, clubs, pubs and restaurants. Self-serve: businesses and groups manage their own listings through a management section; everyone else just sees the site.

**First village:** Tideswell (`tideswell.villagehub.uk`). New villages self-register and are approved by a **Site Owner** (see Roles & permissions below) before a subdomain is created.

---

## Guiding Principles

1. **Cost-first — $0/month target until the project earns.** Every phase notes its cost impact. Anything that breaks $0 requires an explicit entry in the Decision Log justifying it.
2. **Open source (AGPL-3.0).** The repo is public on GitHub so community members can contribute. Phases below are written as tickable checkboxes — claim one by opening a PR that ticks it. See [CONTRIBUTING.md](./CONTRIBUTING.md).
3. **Community-owned.** AGPL means no one can take the platform proprietary by hosting a modified copy without open-sourcing it. Villages own their content; the platform stays free at the point of use.
4. **No framework bloat.** Server-rendered HTML from a single Worker keeps CPU, cost and contributor onboarding minimal.

## Roles & permissions *(design settled 2026-12-08; implementation lands with Phases 5–6)*

Five roles across two scopes. **Global** roles apply platform-wide; **per-village** roles apply to one village subdomain only. Privileged roles are always granted by an approval from the right authority, so "change role later" is safe by construction — nobody can self-elevate. The schema already half-supported this: `village_members.role` exists (`owner` | `editor`) and `village_requests` (the new-village approval queue) was created in Phase 2; its consumer — the Site Owner admin block on `/manage` — shipped with Phase 5.

| Role | Scope | How granted | Can do |
|---|---|---|---|
| **Site Owner** | Global (platform) | Bootstrap: `SITE_OWNER_EMAILS` env allowlist checked at sign-in; afterwards existing Site Owners add more via the admin block on `/manage` | Approve/reject new-village requests (`village_requests`) — approval creates the village and makes the requester its Village Owner; manage Site Owners; implicit authority over everything else |
| **Village Owner** | Per village | Three paths: auto-owner wiring (first signer of an `auto`-moderated village — already built), Site Owner approval of a village request, or an existing owner of that village granting it | Add co-owners/editors for their village; approve/reject listing applications (`listings.status`) respecting the village's `moderation_level`; set moderation level (settings page) |
| **Village Editor** | Per village | An existing owner of that village granting it from `/manage` — v1 only to emails that already have a `users` row | Content moderation only: post to the village feed, pin/unpin/delete posts, create and edit group pages. Governance (role grants, listing review/claims, settings) stays owner-only |
| **Site User** | Global (default) | Any verified magic-link signer gets a `users` row — no request needed | See and interact with every village: submit listing applications, post to feeds, etc. as phases land |
| **Business/group owner** | Emergent — not a stored role | Identity = owning listing applications across villages (`listings.owner_user_id`, via the Phase 5 claim flow) | Apply to be listed in any village; each village's owners approve independently, so a club spanning three villages appears in all three |

The schema's existing `village_members.role` values are `'owner'` and `'editor'`; this design maps Village Owner → `'owner'`. The `'editor'` tier ships with Phase 5 member management: owners grant it from `/manage`, editors get content moderation only (feed posting, group pages), governance stays owner-only.

### Approval matrix

| Action | Requested by | Approved by | Storage |
|---|---|---|---|
| New village / subdomain | Anyone (public form — Phase 6) | **Site Owner** (admin block on `/manage` — Phase 5) | `village_requests` (table exists; first consumer is the admin queue) |
| Business/group listing in a village | Applicant (`/submit`) | **Village Owner(s)** of that village, per `moderation_level` | `listings.status` pending → published/rejected |
| New Village Owner for village X | Existing owner of X | Self-service grant — v1 only to emails that already have a `users` row (invitee must have signed in once) | `village_members.role = 'owner'` |
| New Village Editor for village X | Existing owner of X | Self-service grant — same v1 rule; content moderation only, governance stays owner-only | `village_members.role = 'editor'` |
| New Site Owner | Existing Site Owner | Self-service via the admin block | `users.is_site_owner` flag (migration `0004_roles.sql`) |

### Role request at signup / update later

Magic-link auth collects only an email address, so role intent is captured **after** first sign-in by a "What best describes you?" onboarding block on `/manage` (Phase 6): *resident* (nothing to do) · *I'd like to start a village* (creates a `village_requests` row → Site Owner approval queue) · *I run a business or group* (points at the claim-or-create listing flow). The same page lets people update their answer later; privileged roles always require approval by the right authority.

### Cross-village businesses & groups

A club that spans multiple villages appears in each of them as **one listing row per village**, linked by `listings.owner_user_id` (migration `0004_roles.sql`, additive only), each approved independently by that village's owners. This satisfies "appears in all its villages" with no new tables and reuses the existing moderation flow. The normalised alternative — a single `entities` source of truth plus an `entity_villages` join so business details aren't duplicated per village — is recorded as an optional Phase 6+ evolution; revisit if duplication becomes a real problem at scale (see Decision Log).

## Stack (all Cloudflare free tier)

| Concern | Choice | Free-tier headroom | Cost impact |
|---|---|---|---|
| Hosting/compute | Cloudflare Workers | 100k requests/day | $0 |
| Database | D1 (SQLite) | 5 GB storage, 5M reads/day | $0 |
| Images | R2 + free CDN cache; resize on upload in Worker | 10 GB storage, no egress fees | $0 |
| Email (magic links) | UAT: on-page display mode (`DISPLAY_MAGIC_LINKS` secret renders the link after requesting sign-in). Production: Brevo transactional API v3 (`BREVO_API_KEY`) once `villagehub.uk` exists — sender verification needs DNS control of the sender domain; Resend kept as fallback in `mail.js` | Free-plan daily quota — plenty at village scale | $0 |
| Analytics | Cloudflare Web Analytics (cookieless — no consent banner) | Unlimited-ish | $0 |
| Domain | `villagehub.uk` (~£10/year) | The only fixed expense | ~£10/yr |

## Progress Dashboard

| Phase | Status | Last updated |
|---|---|---|
| 0 — Repo & tooling foundation | ✅ Done | 2026-12-07 |
| 1 — Domain & landing page | 🟡 In progress | 2026-12-07 |
| 2 — Data core (D1 schema) | ✅ Done | 2026-12-07 |
| 3 — Auth & identity (magic links, sessions) | 🟡 In progress | 2026-12-10 |
| 4 — Public village pages (categories, events calendar, feed summary) | 🟡 In progress | 2026-12-08 |
| 5 — Self-serve management (feeds, templates, images) | 🟡 In progress | 2026-12-10 |
| 6 — Onboarding & growth (+ RSS/ICS feeds, privacy) | 🟡 In progress | 2026-12-12 |
| 7 — Polish & launch | ⬜ Not started | — |
| 8 — Growth: clubs, businesses & governance *(backlog only)* | ⬜ Not started | 2026-12-11 |

Status legend: ⬜ not started · 🟡 in progress · ✅ done

Roles & governance work spans Phases 5–6 rather than forming its own phase — the design lives in the "Roles & permissions" section above.

---

## Phase 0 — Repo & tooling foundation *(cost: $0)*

- [x] `.gitignore` (node_modules, .wrangler, .dev.vars)
- [x] `package.json` with wrangler; scripts: `dev`, `deploy`
- [x] Local dev verified (`npm run dev`) — `/` serves static assets (200), `/api/*` hits the Worker stub (501) on wrangler 4.171.1
- [x] Repo layout settled: `src/worker/index.js`, `public/`, `schema.sql`

## Phase 1 — Domain & landing page *(cost: ~£10/yr domain)*

- [ ] Buy/configure `villagehub.uk` on Cloudflare
- [ ] Wildcard custom domain `*.villagehub.uk` attached to Worker
- [x] Professional, modern landing page (hero, "find your village", signup CTA) — warm & rural theme, hand-written CSS; the static file was replaced by a Worker-rendered route on 2026-12-12 and the warm theme (`public/styles.css` + full document markup in `src/worker/routes/directory.js`) restored inside it on 2026-12-13 (see Decision Log)
- [ ] Tideswell seeded as first village

## Phase 2 — Data core: D1 schema *(cost: $0)*

- [x] `schema.sql`: `villages` (incl. `moderation_level`: auto | approve_featured_only | approve_all), `users`, `village_members` (roles), `listings` (incl. `status`: pending | published | rejected), `listing_images`, `categories`, `village_requests` (approval queue) — real schema in `migrations/0001_initial.sql`; `schema.sql` kept as a summary
- [x] Migrations workflow (`wrangler d1 migrations`) — npm scripts `db:migrate:local` / `db:migrate:remote`, verified against local Miniflare
- [x] Seed script for Tideswell — `seed.sql` + `npm run db:seed`, idempotent (NOT EXISTS guards, verified by double-run)

## Phase 3 — Auth & identity *(cost: $0)*

- [x] Migration `0002_auth.sql`: `magic_links` (tokens stored hashed, expiry, single-use)
- [x] Magic-link login behind a `mail.js` provider adapter (local dev: console; deployed: Brevo transactional API via `BREVO_API_KEY` — Decision Log 2026-12-11)
- [x] Stateless HMAC signed-cookie sessions (`auth.js`, secret from env — no CF-specific session APIs) + logout
- [x] `/manage` gated by auth: login page + signed-in dashboard skeleton
- [ ] New-village request approval flow (`village_requests`) — deferred to Phase 5 (Site Owner admin queue; see Roles & permissions)
- [x] Village Owner settings page: choose moderation level per village — landed with the listing-moderation slice: per-owned-village "Village management" card on `/manage` (POST `/api/manage/villages/:slug/settings`, validated against the schema CHECK values)
- [x] Exit path proven: `npm run db:export` + `npm run exit:dry-run` (D1 export → plain SQLite restore, see EXIT_PLAN.md) — verified 2026-12-08: 9 tables restored, tideswell queryable
- [x] Smoke test: `node scripts/smoke-auth.mjs` — 15/15 checks pass against local dev server (login flow, cooldown, single-use tokens, tamper rejection, logout, HTML responses carry a `text/html` content type)

## Phase 4 — Public village pages *(cost: $0)*

- [x] Migration `0003_village_features.sql`: `events`, `posts`, `group_pages`, `listings.kind` column
- [x] Dynamic rendering of `<slug>.villagehub.uk` from D1 (single Worker, pure hostname → slug resolver) — verified locally via the `*.localhost` convention (`npm run smoke:village`, 21/21 incl. HTML content-type regression checks); production wildcard custom domain is Phase 1 config
- [x] Category sections in owner-defined order (`categories.sort_order`)
- [x] Events calendar: server-rendered month grid + upcoming list; one-off events v1 (UTC stored, UK displayed); `.ics` download per event — smoke-tested incl. invalid-month redirect and missing-event 404
- [x] "Latest from the village" summary block — v1 renders the chronological feed; featured-pin ordering shipped with the Phase 5 pinning UI (home orders `featured DESC`, 📌 marker on pinned posts — `npm run smoke:phase5`)
- [x] Group template pages rendered from structured fields (about, meets, activities, contacts, how-to-join) — public `/groups/<slug>` routes on the village subdomain render straight from `group_pages`; CRUD via the /manage dashboard forms (`npm run smoke:phase5`)
- [ ] Featured carousel (large pinned posts/images rotate)
- [ ] 404 / "village not found" page with signup CTA — page exists and is smoke-tested; signup CTA copy pending Phase 6 onboarding

## Phase 5 — Self-serve management *(cost: $0)*

- [ ] Business/group signup → claim or create listing (flow diverges by `listings.kind`) — owner-mediated claim endpoint shipped (`POST /api/manage/villages/:slug/listings/claim`, Village Owner/Site Owner only, Decision Log 2026-12-10); signed-in `/submit` submitters are stamped as `owner_user_id`; the kind-divergent signup flow itself is still open — Phase 8 scopes it fully (type chooser + self-serve claim via contact-email match)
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
- [x] "What best describes you?" onboarding block on `/manage` after first sign-in: resident / would like to start a village (→ village request) / runs a business or group (→ claim-or-create listing flow); updatable later from the same page — see Roles & permissions. Intent persisted as `users.role_intent` (migration 0005); the business/group branch currently points at the existing `/submit` flow rather than a dedicated claim-or-create UI
- [ ] Optional evolution if per-village duplication of business details becomes a problem: normalised `entities` + `entity_villages` tables giving one source of truth across villages (see Roles & permissions) — Phase 8's structured profiles (hours, links, kind) make cross-village duplication costlier; the revisit trigger is defined in the Phase 8 cross-cutting notes
- [ ] SEO/OG meta per village, sitemap (site-level OG image + PNG favicon landed with the brand graphics — see docs/brand-assets.md)
- [x] RSS/Atom feed per village + events `.ics` subscription link — shipped as RSS 2.0 (`lib/rss.js`, `/feed` on each village subdomain, linked from the village footer) plus an aggregate upcoming-events calendar at `/events.ics`; per-event `.ics` downloads pre-date Phase 6; smoke-tested (`npm run smoke:events`). Atom rejected in favour of RSS for widest reader support (Decision Log 2026-12-12)
- [ ] Feed discovery polish — `layout()` already supports a `feedHref` head slot (`<link rel="alternate" type="application/rss+xml">`) but no route passes it, and the aggregate `/events.ics` has no visible subscription link yet; wire both into the village shell (the footer already links `/feed`)
- [x] Search: LIKE-based filters first (portable) — village name/slug `?q=` filtering shipped with the Worker-rendered directory (`src/worker/routes/directory.js`, literal `%`/`_` escaped; `npm run smoke:directory`); SQLite FTS5 still deferred until needed
- [ ] Accessibility pass (WCAG AA) — first-pass fixes landed 2026-12-10 (skip links on both shells, `lang="en-GB"`, calendar `<caption>`/`scope="col"`, `<fieldset>`+`<legend>` for radio groups, sr-only text for decorative emoji/arrows, `prefers-reduced-motion`); full audit + colour-contrast verification still pending
- [x] Self-service account-deletion flow — v0.2.0: danger-zone card on `/manage` → typed-email interstitial (`/manage?confirm-delete=1`) → guarded `POST /api/manage/account/delete`; governance guards refuse to strand roles (last Site Owner; sole Village Owner per village must promote a co-owner first), then one explicit atomic batch erases every user-keyed row with listing-ownership succession — no FK-cascade reliance (`PRAGMA foreign_keys = ON` is never issued, so cascades would silently differ between local and remote D1); text columns that merely mention the email are retained as attribution/audit history (Decision Log 2026-12-11) — smoke-tested (`npm run smoke:account-delete`)
- [ ] Privacy page; note UK ICO position before launch
- [ ] Analytics wired up (Cloudflare Web Analytics — optional, graceful degradation per EXIT_PLAN.md)
- [x] Dynamic village directory — shipped as a Worker-rendered apex route (`src/worker/routes/directory.js`): approved villages render from D1 as cards with published-listing counts, and the hero search box now hits a server-side LIKE filter (name/slug); static `public/index.html` deleted 2026-12-12 — app pages keep one rendering path (`layout()`), while the landing renders its own warm-theme document since 2026-12-13 (`npm run smoke:directory`) *(fleet review 2026-12-11)*
- [x] Event creation & management UI for Village Owners/Editors — shipped as `/events/manage` (+ per-event edit at `/events/manage/<id>`) on each village subdomain, gated by `canModerateVillage` (owner and editor tiers both pass — event CRUD is content moderation); UK wall-time → UTC conversion on save; `created_by_email` attribution stamped on insert; cross-village scoping probes prove a foreign event id no-ops (`npm run smoke:events`) *(fleet review 2026-12-11)*

## Phase 7 — Polish & launch *(cost: $0)*

- [ ] Performance check (CF cache headers, image sizing)
- [ ] Security review: app-level rate limiting via D1 counters (portable), upload validation, cookie hardening
- [ ] **Listing URL scheme validation** — public `/submit` accepts any string into `listings.url`, rendered as `<a href>` on village pages (`src/worker/routes/village.js:156,297`); allow only http(s) server-side (escapeHtml stops attribute breakout but not `javascript:`/`data:` schemes; the form's `type="url"` is client-side only) + negative smoke assertion *(fleet review 2026-12-11 — High)*
- [ ] **Session invalidation on account deletion** — stateless HMAC sessions stay valid up to 30 days after erasure, and a stale cookie can resurrect the deleted identity via `ensureAutoOwner` on an 'auto'-moderated village (`src/worker/routes/admin.js:433`, `lib/auth.js:193`, seeded Tideswell is 'auto'); decide tombstone table vs session epoch vs documented acceptance — needs a Decision Log entry *(fleet review 2026-12-11 — High)*
- [ ] Public-write abuse limits — `/submit` has no rate limiting at all (anonymous flood publishes instantly in 'auto' villages); magic-link requests are per-email but unlimited across distinct addresses (Brevo bombing + D1 write amplification once live); harden `parseCookies` (`lib/auth.js:160` — a malformed `%`-escaped cookie header throws URIError → unauthenticated 500s) *(fleet review 2026-12-11)*
- [ ] Response-hardening bundle — security headers on all responses (CSP, X-Content-Type-Options, Referrer-Policy, frame-ancestors for /manage clickjacking), Origin/Referer check on state-changing POSTs (CSRF defence-in-depth beyond SameSite=Lax), `Cache-Control: no-store` on session-dependent HTML *(fleet review 2026-12-11)*
- [ ] Focus-visible ring audit across all interactive elements (all server-rendered pages currently rely on UA defaults)
- [ ] Dark mode support (`prefers-color-scheme`) — pages are currently pinned light via the `color-scheme` meta
- [ ] Inline field-level validation errors (forms currently surface errors as page banners only)
- [ ] Responsive images / `srcset` for hero art and listing imagery once real village photos land
- [ ] CI workflow — GitHub Actions runs all nine smoke suites against `wrangler dev` local mode on PRs to uat (npm ci → migrate+seed local → suites); $0 for a public repo, and today nothing guards regressions between the maintainer's machine and UAT *(fleet review 2026-12-11)*
- [ ] Global error boundary + mail resilience — wrap the fetch handler (`src/worker/index.js`) so thrown exceptions render a friendly 500 page with structured logging instead of Cloudflare's default; try/catch `sendMail` in `routes/auth.js:79` and add `AbortSignal.timeout()` to provider fetches (`lib/mail.js:31,56`) *(fleet review 2026-12-11)*
- [ ] Governance audit trail — listing approve/reject, role grants, post deletion and account erasure leave no record of who did what (only `village_requests` has reviewed_by); minimal additive migration (actor_email, action, target, created_at) or structured console logs first; supports the privacy/ICO item above *(fleet review 2026-12-11)*
- [ ] D1 query & index hygiene — purge expired/used `magic_links` rows opportunistically (table grows unbounded), add a `village_members(user_id)` index (dashboard joins filter by user_id), collapse the myListings N+1 co-owner loop (`routes/manage.js:89-96`) into one query; also correct the stale PRAGMA claim in the `migrations/0001_initial.sql` header comment (comment-only edit — FK cascades are deliberately never relied on, see Decision Log 2026-12-11) *(fleet review 2026-12-11)*
- [ ] Unify app shell styling & shared helpers — identical inline style strings repeated across manage.js/village.js (palette note: the landing keeps its own warm theme via `public/styles.css` since 2026-12-13; app pages use `layout()`'s #2d4a22/#e8b04b); `redirect()` ×3, `htmlPage()` ×2, EMAIL_RE ×3, SLUG_RE ×2 and reserved-label sets ×2 are copy-paste drift risks → extract a lib/validate.js + shared CSS classes (the stale "Phase 4 unifies with the landing theme" comment at `lib/html.js:10` was corrected 2026-12-12) *(fleet review 2026-12-11)*
- [ ] ICS folding is character-based, not octet-based (`lib/ics.js:22-32`) — multi-byte titles produce >75-octet lines (RFC 5545 violation for non-ASCII content); add unit tests for the pure libs (dates.js month grid / DST midnight `hour % 24`, ics escaping/folding, village.js slug parsing) *(fleet review 2026-12-11)*
- [ ] Document `/api/manage/*` status semantics — every failure is a 302 + ?err= redirect (browser PRG), inconsistent with index.js's JSON 501 contract for unknown /api/*; add content negotiation (auth.js errorResponse pattern) or document the browser-only contract in README *(fleet review 2026-12-11)*
- [ ] Branded apex 404 page (`public/404.html`) — unknown paths on the main domain currently get Cloudflare's default error page; village subdomains already have a styled not-found with signup CTA *(fleet review 2026-12-11)*
- [ ] `/api/health` endpoint (+ per-deploy version marker, per Decision Log 2026-12-11) for uptime pings and deploy verification *(fleet review 2026-12-11)*
- [ ] Launch Tideswell publicly 🎉
- [ ] Announce + invite first contributing villages

## Phase 8 — Growth: clubs, businesses & governance *(scoped 2026-12-11; cost: $0)*

Growth feature set for when the site scales: village owners creating unclaimed club/business listings that organisations claim later, a Site Owner registry to see and manage every village, structured opening/meeting times, event attribution aggregating into the village calendar, Facebook links per village, multiple URLs per organisation, and GitHub contributor badges. Constraints carried forward: additive-only migrations (next is `0007`), portable plain SQL behind the existing adapters (EXIT_PLAN rules 1–2), privileged grants always approved by the right authority, no new runtime dependencies.

### Organisations & claiming
- [ ] Migration `0007_organisations.sql` (additive only): `listings.contact_email` — listings currently carry **no contact identity at all**, and this is the missing piece for self-serve claims; `listing_hours` (listing_id FK CASCADE, day_of_week 0–6, opens_at/closes_at TEXT 'HH:MM', UNIQUE(listing_id, day_of_week)); `listing_links` (listing_id FK CASCADE, label, url, sort_order) for multiple labelled URLs. No new type column needed — `listings.kind` ('business'|'group') already distinguishes clubs from businesses
- [ ] Village Owner "create on behalf of" form — a card in the /manage village-management block to create unclaimed club/business listings (title, kind, category, description, contact email, hours/links); publishes without an owner set and shows an "Unclaimed — run this business/group? Claim it" banner
- [ ] Self-serve claim flow — public "Claim this listing" → magic-link sign-in; verified email matching `listings.contact_email` auto-grants ownership (maintaining the listing_owners set + primary-pointer invariant, Decision Log 2026-12-10); non-matching emails create a claim request queued for Village Owner approval. The owner-mediated endpoint stays as fallback/governance override
- [ ] Onboarding type chooser — `role_intent = 'business_group'` branch asks club vs business (→ `listings.kind`) and routes to the create/claim flow; closes the Phase 5 open item "kind-divergent signup flow is still open"
- [ ] Opening hours & meeting times UI — businesses get a weekly schedule editor (per-day open/close, closed/by-arrangement); groups get structured meeting slots alongside free-text `group_pages.meets`; require at least one hours/meeting entry before an organisation profile can publish; public profiles render both plus a server-computed "Open now" indicator (Europe/London)
- [ ] Multiple labelled URLs per organisation — listing_links CRUD in /manage; http(s)-only validation reuses the shared lib/validate.js from the Phase 7 unification item

### Calendar & events
- [ ] Event organiser attribution — optional `listing_id` on `events`; the village calendar shows "hosted by X" and can filter by organiser, so club/business events aggregate into the single village-page calendar with provenance; pairs with the Phase 6 event-creation UI item
- [ ] Recurring meeting expansion *(future consideration)* — generate next N occurrences from structured weekly schedules instead of manual duplicate rows (Decision Log 2026-12-08 keeps recurrence = multiple rows for now); revisit once hours are structured

### Villages & governance
- [ ] `villages.facebook_url` column + render in the village header/footer and landing directory cards; http(s) validation, loose facebook.com domain check
- [ ] Site Owner village registry — extend the /manage admin block: list every village with stats (members, listings, posts, events, created_at, last activity), plus actions: suspend/unsuspend (`villages.status` 'active'|'suspended' — suspended villages hide from the directory and block writes behind a friendly page; soft-disable only, never delete, per EXIT_PLAN portability) and moderation-level override
- [ ] Organisation directory per village — browse/filter clubs vs businesses by category with search (rides the Phase 6 LIKE-search item); unclaimed entries show the claim banner

### Badges & identity
- [ ] GitHub contributor badge — `user_badges` table (email, badge_type TEXT CHECK extensible beyond 'github_contributor', granted_by, granted_at) rather than a users column, so future badge types ride the same machinery; Site Owner admin UI grants/revokes by email; optional helper verifies the GitHub username exists via public `api.github.com/users/:login` before granting (unauthenticated rate limit noted); render next to author names in posts/feed where the user is identifiable
- [ ] Claim & grant notifications *(nice-to-have)* — email village owners when a listing is claimed and log badge grants; depends on Brevo production mail (Phase 7 launch)

### Cross-cutting notes
- [ ] Privacy/ICO coverage for `listings.contact_email` + badge data (personal data: fold into the Phase 6 privacy-page item); smoke coverage for claim-by-email-match, hours rendering, suspend behaviour and badge grant follows the established snapshot→mutate→restore pattern
- [ ] Revisit `entities` normalisation trigger — structured profiles (hours, links, kind) now duplicate per village row for cross-village organisations; define the concrete trigger (e.g. an organisation active in 3+ villages, or hours edited across N rows) and decide before that scale is reached (Phase 6 optional item, Decision Log 2026-12-08)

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
| 2026-12-08 | Role model: two scopes — global Site Owner (`users.is_site_owner`) and per-village Village Owner (`village_members.role='owner'`); Business/group owner is an emergent identity via `listings.owner_user_id`, not a stored role; Site User = any verified signer | Maps onto the existing schema with additive-only changes; privileged roles always require approval by the right authority, so self-elevation is impossible by construction. See Roles & permissions section |
| 2026-12-08 | First Site Owner bootstrapped via `SITE_OWNER_EMAILS` env allowlist checked at sign-in (not a DB seed or first-signer-wins) | Portable (plain env var, no CF-specific APIs), survives local/remote DB resets, and avoids the chicken-and-egg problem of who appoints the first owner. Alternative considered: separate `site_owners(user_id, added_by)` audit table — revisit if an accountability trail becomes valuable |
| 2026-12-08 | Cross-village businesses/groups appear as one listing row per village linked by `listings.owner_user_id`; normalised `entities` + `entity_villages` deferred as an optional Phase 6+ evolution | Satisfies "a club spanning three villages appears in all three" with no new tables and reuses the existing moderation flow; avoids a large schema/UI change before self-serve exists. Trade-off accepted: business details duplicate per village row until (if) the entities table lands |
| 2026-12-08 | Brand graphics integrated from Gemini-generated PNGs, processed at import: logo mark cropped to its inscribed full-bleed square, OG image centre-cropped to exact 1200×630, `favicon.svg` retired in favour of derived PNG icons; `placeholder-listing.png` committed ahead of the Phase 5 listing fallback | Generated masters carried opaque white corner cutouts and off-spec dimensions; System.Drawing processing keeps repo assets web-ready with no new npm dependencies. Inventory + regeneration prompts: docs/brand-assets.md |
| 2026-12-08 | `village_requests.requested_name` (NOT NULL DEFAULT '') folded into migration `0004_roles.sql` alongside the roles columns, rather than added by a later migration | The approval matrix promises "approve → create village" and `villages.name` is NOT NULL, so a request must carry its display name; adding it while the admin queue is still unshipped avoids a second schema change. Additive-only convention preserved — the DEFAULT keeps existing rows valid |
| 2026-12-09 | `approve_featured_only` v1 semantics: approving a listing in such a village also sets `featured=1`; the queue UI is otherwise identical to `approve_all` | Gives the level distinct meaning ahead of the owner pinning UI (Phase 5 backlog — note #13 tracks magic-link auth, not pinning) without new schema; revisit once featured ordering/pinning UI lets owners choose featured listings directly |
| 2026-12-09 | `/submit` respects `moderation_level` (`auto` → published instantly, others → pending) and stamps `listings.owner_user_id` for signed-in submitters; listing review audit is status + `updated_at` only (no reviewed_by/reviewed_at columns like village_requests has) | Keeps the Phase 5 "auto publishes instantly" promise on both submit and approve sides and finally materialises the emergent business/group-owner identity — all with zero schema change. Audit trail deferred; add columns if accountability ever matters |
| 2026-12-09 | Role-intent capture stored as a CHECK-constrained TEXT column on `users` (migration 0005); the "start a village" intent reuses the public form's request-creation path (`createVillageRequest`) instead of duplicating validation/spam control | Additive-only schema convention; one code path means dedupe + cooldown guards apply identically to anonymous and signed-in submitters. Plain TEXT column — no CF-specific lock-in |
| 2026-12-09 | Smoke suites isolate themselves from pre-existing real-user state in-script (snapshot → mutate → restore) rather than relying on reset SQL alone | Reset scripts deliberately wipe only `smoke-%` pattern rows, so documented preconditions ("first signer owns an auto village", "OWNER_EMAIL is the last Site Owner") could be violated by a developer's own flagged account; suites now control their own preconditions and leave real state untouched |
| 2026-12-10 | UI/UX review pass against the Web Interface Guidelines: skip links on both shells, explicit image dimensions (CLS), `prefers-reduced-motion` support, human-readable month nav labels (`monthKeyLabel`, lib/dates.js), sr-only text for decorative emoji/arrows, `<fieldset>`+`<legend>` for radio groups, calendar `<caption>`/`scope="col"`, `autocomplete="off"` on non-auth fields, distinct danger styling for Reject buttons | Server-rendered HTML must stay accessible without client JS; every fix is plain CSS/HTML (no framework, no CF lock-in). Verified by full smoke run — all 5 suites green. Later improvements logged under Phases 6–7 |
| 2026-12-10 | Magic-link tokens are consumed by POST only (issue #13): GET `/api/auth/verify` renders a confirmation interstitial whose form consumes the token; `peekMagicLinkToken()` validates without consuming | Corporate/webmail link-scanners prefetch GET links and would silently burn single-use tokens before the user clicks; now one deliberate click consumes it. All six smoke suites verify via POST, matching real-browser behaviour |
| 2026-12-10 | Listing claims are owner-mediated: `POST /api/manage/villages/:slug/listings/claim` requires Village Owner (or Site Owner) — the same guard as listing approve/reject; the editor tier is content-only (feed posting, group pages), governance stays owner-only | An unguarded claim endpoint let any signed-in user self-elevate to Village Editor in any village, contradicting "privileged roles always require approval by the right authority". Businesses/groups establish identity through `/submit` + an owner granting them editor; negative assertions in `npm run smoke:phase5` cover refused and accepted claims |
| 2026-12-10 | Listing ownership succession (migration `0006_listing_owners.sql`, additive only): new `listing_owners` set table (PK `(listing_id, user_id)`, FK cascades) + backfill from existing `listings.owner_user_id` stamps. Invariant: the primary pointer is always one of the listing_owners rows for that listing, or NULL exactly when the set is empty — every write path (`/submit` stamping, claim endpoint, ownership endpoints) maintains it. Scope is per listing row (= per village): a club spanning three villages manages each village's owner set independently | Organisers change over time, so business/group ownership must be passable without site-admin intervention: any current owner adds/removes co-owners self-serve from the `/manage` "Your listings" card; Village Owner/Site Owner keep a governance override (same guard as approve/reject). The set + pointer split keeps migration 0004's single-column identity working while enabling succession; backfill means legacy rows satisfy the invariant from day one. v1 rule: ownership targets must already have signed in once (same as village role grants) — invite flow for unknown emails is a later refinement |
| 2026-12-10 | Ownership-succession guards resolved: the last-owner guard applies uniformly — governance cannot remove the last owner either ("add a replacement first", or use `transfer`); self-serve `transfer` requires being the current primary pointer, while Village Owner/Site Owner can override and transfer any listing's ownership | "Ownership never empties" mirrors the Site Owner last-owner guard (`routes/admin.js`) — an emptied set would orphan the emergent business/group identity. Primary-only self-serve transfer keeps demotion semantics honest (a co-owner cannot silently hand over the listing); governance override preserves a recovery path when the primary is unreachable |
| 2026-12-11 | UAT-first release flow: long-lived `uat` integration branch deploys to the existing Cloudflare account (`*.workers.dev`); only uat merges into main, which stays production-ready for the future domain + new account. Runbook: docs/DEPLOYMENT.md | Testing against real Workers/D1 before production protects launch day; main remains a clean production mirror. GitHub can't natively enforce head-branch restrictions on main, so the rule is convention + runbook. UAT covers every path-routed flow (auth API, /manage governance, village requests); village-subdomain pages stay local-only (`*.localhost`) until the wildcard domain exists — by design, with no code change needed at that point |
| 2026-12-11 | Magic-link email provider settled: **Brevo transactional API v3** via `BREVO_API_KEY` secret (priority in `mail.js`: Brevo → Resend → console); default sender identity `Village Hub <villagehub@proton.me>` — *superseded same day, see next entry* | Brevo verifies a single sender address without domain ownership, so real magic-link email works from day one of workers.dev UAT — testers get actual sign-in emails instead of tail-scraped tokens. Plain HTTPS POST through the existing adapter seam: zero new dependencies, no CF lock-in (EXIT_PLAN rule 6). Resend support kept as a fallback option |
| 2026-12-11 | Magic-link delivery split per environment — **correction to the previous entry**: Brevo cannot verify a free `@proton.me` sender (verification requires DNS control of the sender's domain), so UAT uses on-page display mode (`DISPLAY_MAGIC_LINKS` secret: request-link renders the single-use link on the page and console-logs `[mail:dev]`); real email sending via Brevo is deferred to production, when `villagehub.uk` exists | Display mode is env-gated in `routes/auth.js` and must never be set in production (it would let anyone sign in as any address). The `mail.js` provider chain (Brevo → Resend → console) is unchanged — dormant until `BREVO_API_KEY` exists. No new dependencies; local dev + smoke suites keep using the console provider |
| 2026-12-11 | Lightweight versioning adopted: single semver tag stream — every uat → main release merge is tagged `v<package.json version>` and published as a GitHub Release (first: **v0.1.0** = f969bcd); no separate UAT/prod streams; `v1.0.0` reserved for public launch | Environments differ by config/secrets/domain, not code, so one linear history answers both "what is production-ready" (tags on main; rollback = checkout tag + deploy) and "what is in flight" (uat HEAD) at $0 cost. Separate UAT versioning would double ceremony while branch + wrangler deployment history already answer it; per-deploy markers (`uat-<date>` tags / `/api/version`) stay backlog until external testers make UAT deploys frequent |
| 2026-12-11 | Self-service account deletion (v0.2.0): typed-email confirmation behind a `/manage` danger zone; two governance guards — the last Site Owner cannot self-delete, and the sole Village Owner of a village must promote a co-owner first; erasure is one explicit atomic `batch()` with ordered deletes (listing ownership re-points to a surviving co-owner via correlated subquery; `listings.owner_user_id` NULLs only when the owner set empties); text columns that merely mention the email are retained as attribution/audit history | `PRAGMA foreign_keys = ON` is never issued anywhere in this codebase (SQLite defaults it off per connection), so FK cascades would silently no-op on some paths and behave differently between wrangler dev and remote D1 — deletion must be explicit to stay portable (EXIT_PLAN rule 2). Guards mirror the existing last-owner guards so erasure can't strand governance; typed-email confirmation makes an errant click non-destructive. Retained attribution text keeps public content coherent after a user leaves; `scripts/reset-smoke-account-delete.sql` wipes it per-run for deterministic smoke counts |
| 2026-12-11 | Full-codebase reviewer-fleet pass (correctness, security & abuse, architecture, conventions, simplicity/scope, product/UX/accessibility, performance/reliability, telemetry, testing strategy, API compatibility, docs/DX + Web Interface Guidelines audit) run against v0.2.0 on uat; findings triaged into the Phase 6–7 backlog checkboxes above | Two High-severity items flagged for fixing before launch: listing URL scheme validation (`javascript:`/`data:` hrefs reachable via public /submit) and session invalidation after account deletion (stale HMAC cookies can resurrect erased identities on 'auto' villages). No Critical findings. Architecture/simplicity reviewers judged the codebase appropriately scoped for its size — no redesign warranted; the if-chain router in admin.js stays until a feature genuinely needs a route table |
| 2026-12-11 | Phase 8 growth scope set (backlog only, no code): village-owner-created unclaimed club/business listings with self-serve claiming via contact-email match; Site Owner village registry with soft-suspend; structured opening hours/meeting slots (`listing_hours`); event organiser attribution aggregating into the village calendar; `villages.facebook_url`; multiple labelled org URLs (`listing_links`); Site-Owner-approved GitHub contributor badges (`user_badges`) | Maintainer direction as the site scales. Claim identity reuses magic-link verified email — no new auth surface; badge storage is a set-table (not a users column) so future badge types ride the same machinery; suspension is soft-disable to preserve data portability (EXIT_PLAN). Additive-only migrations continue (`0007` next); `entities` normalisation stays deferred until a concrete duplication trigger is defined |
| 2026-12-12 | Static landing page retired: `public/index.html` + `public/styles.css` deleted; apex `/` is now Worker-rendered (`src/worker/routes/directory.js`) with D1-driven village cards and server-side `?q=` LIKE search | One rendering path for all HTML (`layout()`), so the directory can't drift from live data, the hero search box finally works end-to-end, and the palette split (#2d5a3d landing vs #2d4a22 worker) resolves in favour of the worker theme. `assets.run_worker_first: ["/"]` kept as a cheap guard; smoke coverage: `npm run smoke:directory` |
| 2026-12-12 | Village subscription feeds ship as RSS 2.0 (`/feed`, `lib/rss.js`) rather than Atom, plus an aggregate upcoming-events calendar at `/events.ics` sharing the per-event UID scheme (`event-<id>@villagehub.uk`) so clients de-duplicate across subscriptions | RSS has the widest reader support for a text-first feed with no client JS; pure-string builders keep EXIT_PLAN portability (rule 2). Discovery polish (head `<link rel="alternate">` via the unused `feedHref` slot + visible aggregate-ICS link) logged as a Phase 6 follow-up |
| 2026-12-13 | Warm landing theme restored on the Worker-rendered apex route: `public/styles.css` revived (served asset-first at `/styles.css`) and `routes/directory.js` now renders the full standalone landing document — sticky brand header with logo mark, hero frieze (`hero-village.png`), badge pill, card grid, numbered steps, strip callout and dark-green footer — instead of the minimal `layout()` shell | Phase 6 traded the graphics-rich static landing for a plain one; D1-driven cards + working `?q=` search were kept (all 19 smoke-directory checks still pass). The landing intentionally opts out of `layout()` so it can keep its own palette (#2d5a3d/#e8a33d); app pages are unchanged. A small `.banner` rule was added to styles.css for the no-match search state |