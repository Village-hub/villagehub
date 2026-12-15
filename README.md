# villagehub

Village hub for community pages and sharing — every village gets its own subdomain page (e.g. `tideswell.villagehub.uk`) with listings, an events calendar and a community feed. See [project.md](./project.md) for the phase plan and [EXIT_PLAN.md](./EXIT_PLAN.md) for the Cloudflare-exit constraints.

Host: https://dash.cloudflare.com/

## Branches & deployment

`uat` is the integration branch — it deploys to the existing Cloudflare account as a `*.workers.dev` UAT build for extensive testing. `main` stays production-ready and only receives merges from `uat`, after UAT sign-off. Cut feature branches from `uat`. Full runbook (UAT deploy, magic-link collection, future production release): [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).

## How the site is built

A **single Cloudflare Worker** serves everything — no framework, no client-side JavaScript bundle. Village pages are server-rendered HTML strings assembled in `src/worker/lib/html.js`; routing is plain string logic on the request hostname (no CF-specific APIs), so the whole app would run unchanged on any host that can serve JavaScript and speak SQL (see [EXIT_PLAN.md](./EXIT_PLAN.md)).

**Request flow:** browser → Worker `fetch` handler (`src/worker/index.js`) → path match for auth API routes (`/api/auth/*`) and `/manage` → village-subdomain dispatch (`<slug>.villagehub.uk` resolved from the hostname, data loaded from D1) → apex `/` renders the Worker-driven village directory with server-side `?q=` search (`src/worker/routes/directory.js`) → remaining paths fall through to the static brand graphics in `public/img/`. State lives in Cloudflare D1 (SQLite, binding `DB`); sessions are stateless HMAC-signed cookies; magic-link tokens are stored hashed and single-use.

### File layout

```
src/worker/
  index.js                 entry point: path routing, village-host dispatch, asset fallback
  routes/
    auth.js                magic-link request / verify / logout endpoints
    manage.js              /manage — gated dashboard (login page + membership list + Site Owner admin card + per-owned-village management cards + account-deletion danger zone)
    admin.js               /api/manage/* — governance mutations (village-request review, Site Owner management, co-owner grants, listing approve/reject, moderation-level setting, role-intent capture, self-service account erasure)
    village-requests.js     public /request-village form + POST /api/village-requests (Phase 6)
    village.js             <slug>.villagehub.uk village page renderer
    directory.js           apex / — Worker-rendered village directory + ?q= search (Phase 6)
  lib/
    db.js                  D1 access seam — every query goes through here (EXIT_PLAN rule 1)
    auth.js                magic-link tokens, HMAC session cookies, identity wiring
    roles.js               Site Owner bootstrap/guards, Village Owner grants (Phase 5)
    mail.js                email provider adapter (console provider feeds local dev + smoke suites; Brevo via BREVO_API_KEY in production once villagehub.uk exists — Resend fallback kept)
    html.js                page shell + escaping helpers for server-rendered HTML
    village.js             hostname → slug resolution and cookie-domain logic (pure strings)
    dates.js               UTC storage / Europe-London display formatting (pure functions)
    ics.js                 RFC 5545 .ics builder for event downloads
    rss.js                 RSS 2.0 feed builder for /feed (pure strings)
public/                    static assets: img/ brand graphics only (logo mark, OG image, hero banner, icons) — the landing page is Worker-rendered now
schema.sql                 human-readable summary of the D1 schema (definitions live in migrations/)
migrations/                numbered additive-only SQL migrations (wrangler d1 migrations)
seed.sql                   local and UAT demo fixtures (npm run db:seed)
seed-production.sql        moderated Tideswell baseline, no demo data or owner
docs/                      brand asset inventory + regeneration prompts (brand-assets.md), deployment & release runbook (DEPLOYMENT.md)
scripts/
  smoke-auth.mjs           magic-link auth flow checks against a running dev server
  smoke-village.mjs        village routing, calendar + ICS, submissions, owner wiring
  smoke-roles.mjs          Site Owner bootstrap, approval queue, co-owner grants (Phase 5)
  smoke-listings.mjs        listing moderation lifecycle: level-aware /submit, owner approve/reject queue, settings guards (Phase 5)
  smoke-onboarding.mjs      public village-request form, role-intent capture, approval-queue visibility (Phase 6)
  smoke-phase5.mjs          feed posting, group pages, pinning, claims, ownership succession (Phase 5)
  smoke-account-delete.mjs   self-service account erasure: typed-email confirmation, governance guards, listing-ownership succession (v0.2.0)
  smoke-events.mjs          event CRUD UI on village subdomains, UK wall-time → UTC conversion, RSS/ICS subscription feeds (Phase 6)
  smoke-directory.mjs       apex directory route: D1-driven village cards, ?q= LIKE search incl. literal %/_ escaping (Phase 6)
  exit-dry-run.mjs         proves D1 export → plain SQLite restore (EXIT_PLAN.md)
  reset-smoke-members.sql  deterministic state reset for smoke runs
  reset-smoke-roles.sql    deterministic roles-state reset for smoke:roles
  reset-smoke-listings.sql deterministic state reset for smoke:listings (wipes + re-seeds the 'smokemod' village)
  reset-smoke-onboarding.sql deterministic onboarding-state reset for smoke:onboarding
  reset-smoke-phase5.sql     deterministic phase5-state reset for smoke:phase5
  reset-smoke-account-delete.sql deterministic account-deletion state reset for smoke:account-delete
  reset-smoke-events.sql    deterministic events/directory state reset for smoke:events + smoke:directory
wrangler.jsonc             Worker config: bindings, routes, assets.run_worker_first
.dev.vars.example          local secrets template — copy to .dev.vars (never committed)
```

**Conventions:** migrations are additive only; every user-facing flow gets a check in the smoke scripts; hostname/date logic stays pure so it behaves identically under wrangler dev and any future host. The phase plan, Decision Log and roles design live in [project.md](./project.md); contribution rules in [CONTRIBUTING.md](./CONTRIBUTING.md).

## Roles & permissions *(Phases 5–6 — core slice landed)*

Five roles across two scopes, designed in [project.md](./project.md) ("Roles & permissions"): **Site Owner** (global platform admin — bootstrapped via a `SITE_OWNER_EMAILS` allowlist, approves new-village requests, can add other Site Owners), **Village Owner** (per village — approves listing applications for their village and can grant co-owners/editors), **Village Editor** (per village — content moderation only: feed posting, pinning/deletion, group pages; governance stays owner-only), **Site User** (any signed-in visitor — sees and interacts with every village) and an emergent **business/group owner** identity (`listings.owner_user_id`) that lets one organisation apply to appear in multiple villages. Listing ownership is passable: migration `0006_listing_owners.sql` adds a `listing_owners` set behind the primary pointer, so any current owner manages succession self-serve from the `/manage` "Your listings" card (add/remove co-owners, transfer primary ownership) with Village Owner/Site Owner keeping a governance override; v1 rule — targets must already have signed in once. The Site Owner bootstrap, the `/manage` admin card (village-request approval queue + Site Owner management), co-owner granting and the listing-moderation slice — level-aware `/submit`, owner approve/reject queue and per-village moderation-level setting (`npm run smoke:listings`) — plus the Phase 6 onboarding slice — the public `/request-village` form and the "What best describes you?" role-intent card (`npm run smoke:onboarding`), and the Phase 5 self-serve slice — feed posting (`/post`, owner/editor-gated), group-page CRUD + public `/groups/<slug>` rendering, exclusive post pinning/deletion, editor granting, owner-mediated listing claims and ownership succession (`npm run smoke:phase5`) — are implemented and smoke-tested; the kind-divergent business/group signup flow is still pending.

## Local development

Requires Node ≥ 18 (global Web Crypto) — develop on wrangler 4.x (`npm install`).

1. **Secrets:** copy `.dev.vars.example` → `.dev.vars` and set `SESSION_SECRET` to any random string. Add `SITE_OWNER_EMAILS=you@example.org` (comma-separated) to make those emails Site Owners at first sign-in — the Phase 5 roles bootstrap; see Roles & permissions above. Leave provider keys (`BREVO_API_KEY`, `RESEND_API_KEY`) and `DISPLAY_MAGIC_LINKS` **unset** locally — the console mail provider is what the smoke suites read magic links out of `dev-server.log`. Brevo email belongs to production (sender verification needs a verified domain); UAT uses on-page display mode via the `DISPLAY_MAGIC_LINKS` secret (docs/DEPLOYMENT.md).
2. **Database:** `npm run db:migrate:local`, then `npm run db:seed` (seeds Tideswell + sample events/posts/group page; idempotent, safe to re-run).
3. **Run:** `npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1`

   Redirecting output to `dev-server.log` is required for the smoke tests — the console mail provider prints magic links there and the scripts read tokens back out of it.

### Village subdomains in local dev

Village pages are routed by hostname (`src/worker/lib/village.js`, pure string logic). Locally we use the `*.localhost` convention: browsers resolve **every** `<slug>.localhost` to loopback, so just open <http://tideswell.localhost:8787/> in a browser — no hosts-file edits. Node does *not* resolve those names on Windows, so `scripts/smoke-village.mjs` overrides DNS lookup per request instead (see its `vfetch()` helper).

Note: `wrangler.jsonc` sets `assets.run_worker_first: ["/"]` so requests to `/` reach the Worker for hostname dispatch — historically this stopped Wrangler's asset-first routing serving `public/index.html` before the script ran. Since Phase 6 there is no static landing page at all: apex `/` is Worker-rendered (`src/worker/routes/directory.js`) and `public/` holds only `img/` brand graphics; the setting stays as a cheap guard.

### Smoke tests

With the dev server running (output redirected as above):

- `npm run smoke:auth` — magic-link auth flow (Phase 3).
- `npm run smoke:village` — village subdomain routing, events calendar + ICS export, listing submission, auto-owner identity wiring (Phase 4). Runs ~70 s longer than the others because it waits out the app's 60-second per-email rate limit to prove repeat sign-ins don't duplicate ownership rows; set `SMOKE_COOLDOWN_WAIT=0` to skip that check during fast iteration. Because "first signer becomes owner" is stateful, the script first wipes membership rows for smoke-pattern users (`scripts/reset-smoke-members.sql`) and then snapshots the test village's complete membership table before sign-in, clearing it so the fresh smoke user is guaranteed to claim ownership regardless of pre-existing real-user state (restored afterwards); set `SMOKE_RESET_MEMBERS=0` to keep previous runs' memberships instead.
- `npm run smoke:roles` — Site Owner bootstrap from `SITE_OWNER_EMAILS`, village-request approval queue (approve creates the village + grants its requester owner), Site Owner add/remove with last-owner guard, co-owner granting rules (Phase 5). Adds the required `SITE_OWNER_EMAILS` entry to `.dev.vars` itself and resets smoke-pattern roles state first (`scripts/reset-smoke-roles.sql`); for the last-owner-guard check it temporarily clears non-smoke `is_site_owner` flags (e.g. a developer's own allowlisted account) and restores them, so real local-dev state can't mask the guard; if the running dev server doesn't hot-reload that change it says so — restart once and re-run.
- `npm run smoke:listings` — listing moderation lifecycle against a seeded `smokemod` village (Phase 5): level-aware `/submit`, owner approve/reject queue with double-review guard, moderation-level setting incl. anonymous/non-owner/method guards, instant publish + `owner_user_id` stamping on `auto` villages. Wipes and re-seeds the smoke village first (`scripts/reset-smoke-listings.sql`) so every run is deterministic — including clearing the two fixed sign-in emails' `magic_links` rows, so the app's 60-second per-email rate limit can't make back-to-back runs flaky. Like the others it needs magic links in `dev-server.log`; the script decodes that file as UTF-16LE when Windows PowerShell writes it with a BOM (reading it as UTF-8 would hide every token).
- `npm run smoke:onboarding` — public village-request form (anonymous + signed-in submission, slug validation, pending-dedupe per contact email, 60s cooldown after rejection), Site Owner queue visibility/rejection of publicly-created requests, and the "What best describes you?" role-intent card incl. start-village → pending request creation (Phase 6). Resets smoke-pattern onboarding state first (`scripts/reset-smoke-onboarding.sql`).
- `npm run smoke:phase5` — Phase 5 self-serve slice against a dedicated `smokephase5` village: feed-post gating (anonymous/role-less refused; owner and editor accepted), pinning exclusivity + unpin/delete, group-page CRUD with public `/groups/<slug>` rendering, the editor grant flow and its governance limits, owner-mediated listing claims incl. negative assertions that non-owners cannot claim, and listing ownership succession (migration 0006): v1-rule refusal for never-signed-in targets, governance override, self-serve add/remove, last-owner guard, primary transfer with demotion, and "Your listings" card visibility. Resets the smoke village's state first (`scripts/reset-smoke-phase5.sql`), including clearing smoke-pattern `magic_links` rows so back-to-back runs can't hit the 60-second per-email rate limit.
- `npm run smoke:account-delete` — self-service account erasure (v0.2.0): danger-zone card on `/manage` → typed-email interstitial (`?confirm-delete=1`) → guarded `POST /api/manage/account/delete`. Covers the validation guards (anonymous POST refused, GET method guard, malformed and mismatched typed email), both governance guards (last Site Owner refused until another is promoted; sole Village Owner of a village refused until a co-owner exists — then deletion succeeds and listing ownership re-points to the survivor), happy-path erasure incl. `listing_owners` succession (`listings.owner_user_id` re-points to a surviving co-owner, NULLs only when the owner set empties), immediate re-sign-in after deletion, and the unknown-`/api/*` 501 JSON regression. Resets account-deletion state first (`scripts/reset-smoke-account-delete.sql`) — wipes `smoke-acct%@example.org` identities, the `smokeacctdel` village's memberships, orphaned `listing_owners` rows and per-run attribution history so exact-count assertions hold; like the others it needs magic links in `dev-server.log`, decoded UTF-16LE-aware when PowerShell writes it with a BOM.
- `npm run smoke:events` — Phase 6 events & feeds: moderator-gated event CRUD (`/events/manage` on a village subdomain), UK wall-time → UTC storage conversion for BST and GMT dates, cross-village scoping probes (a foreign event id must no-op), the RSS `/feed` envelope with stable guids, and the aggregate `/events.ics` calendar sharing the per-event UID scheme (`event-<id>@villagehub.uk`). Resets smoke state first (`scripts/reset-smoke-events.sql`); needs magic links in `dev-server.log` like the others.
- `npm run smoke:directory` — Phase 6 apex directory (the Worker-rendered landing): hero + search form, D1-driven village cards with published-listing counts (pending excluded), `?q=` LIKE filtering incl. literal `%`/`_` escaping and HTML-escaped echo of the query term, no-match banner, subdomain precedence and the `/index.html` regression. Public-only — no magic links needed; shares `scripts/reset-smoke-events.sql` for deterministic state.
