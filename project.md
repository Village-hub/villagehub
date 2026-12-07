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
| 3 — Auth & self-serve management | ⬜ Not started | — |
| 4 — Public village pages | ⬜ Not started | — |
| 5 — Listing management & images | ⬜ Not started | — |
| 6 — Onboarding & growth | ⬜ Not started | — |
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

## Phase 3 — Auth & self-serve management *(cost: $0)*

- [ ] Magic-link email login (Worker + free transactional tier)
- [ ] Session handling, logout
- [ ] Management section at `/manage` — only visible/usable when logged in
- [ ] Village-owner approval flow for new subdomain requests (`village_requests`)
- [ ] Village owner settings page: choose moderation level per village

## Phase 4 — Public village pages *(cost: $0)*

- [ ] Dynamic rendering of `<slug>.villagehub.uk` from D1 (single Worker, hostname → slug)
- [ ] Ordered sections: featured carousel (large image posts rotate), clubs, pubs/restaurants, community groups, quick links (Facebook group, Library of Things, housing group etc.)
- [ ] 404 / "village not found" page with signup CTA

## Phase 5 — Listing management & images *(cost: $0)*

- [ ] Business/group signup → claim or create listing
- [ ] CRUD for listings; image upload to R2 (resize on upload in Worker)
- [ ] Moderation queue UI respecting each village's chosen level (`auto` publishes instantly; others route through owner approval); signup copy adapts per-village so businesses aren't surprised by delays

## Phase 6 — Onboarding & growth *(cost: $0)*

- [ ] New village request form + owner approval queue UI
- [ ] SEO/OG meta per village, sitemap, favicon
- [ ] Accessibility pass (WCAG AA)
- [ ] Analytics wired up (Cloudflare Web Analytics)
- [ ] D1 backup/export routine documented

## Phase 7 — Polish & launch *(cost: $0)*

- [ ] Performance check (CF cache headers, image sizing)
- [ ] Security review (rate limits on auth endpoints, upload validation)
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