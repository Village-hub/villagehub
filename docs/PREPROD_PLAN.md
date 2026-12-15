# Production Readiness Plan — first release

Formed 2026-12-13 on branch `docs/preprod-plan`. Anchor: the maintainer expects a new Cloudflare account + the `villagehub.uk` domain around mid-to-late December → production release target shortly after. Everything below is sequenced so **nothing in Tracks A/B depends on the domain**; only Track C's release-day steps do.

Companion docs: [DEPLOYMENT.md](./DEPLOYMENT.md) (runbook), [project.md](../project.md) (backlog + Decision Log), EXIT_PLAN.md (portability rules).

## Track A — UAT PR sequence (code)

Ordering rationale: CI first so every later PR is guarded; abuse hardening before real email traffic and public exposure; the audit trail while migration numbering is cheap; launch content last so it reflects final UX. **Migration numbering note (updated 2026-12-14):** `0008_d1_hygiene.sql` shipped as PR 3a; governance-audit takes **0009_governance_events.sql** (PR 3b); the organisations table shifts to **0010_organisations.sql** (update the Phase 8 header when it lands).

### PR 1 — `ci/smoke-suite` (infra; $0 for a public repo)
- [x] `.github/workflows/ci.yml` on `pull_request → uat`: checkout → `npm ci` → start `wrangler dev` local mode → apply migrations + seed locally → run all nine smoke suites (+ PR 2's `smoke:security`) → upload logs as artifacts on failure. *(shipped 2026-12-13, PR #33 — suite glob auto-discovers new suites; action majors v7)*
- [x] Linux runners sidestep the Windows-specific flakiness seen in batch runs (libuv crash `-1073740791`, D1 `SQLITE_BUSY` contention). *(confirmed — first two Actions runs green/red exactly as designed)*
- Acceptance: green on a docs-only PR; red on an intentionally broken assertion.

### PR 2 — `fix/abuse-hardening` (pre-launch must-have)
Closes the Phase 7 fleet-review items "Public-write abuse limits", "Response-hardening bundle", "Global error boundary + mail resilience" and "/api/health":
- [x] Harden `parseCookies` (`lib/auth.js:160`) — a malformed `%`-escaped cookie header currently throws URIError → unauthenticated 500s; treat as absent instead. *(shipped 2026-12-14)*
- [x] Security headers on all responses: CSP (`default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. *(shipped 2026-12-14 — CSP needs no script unsafe-inline: the app's only inline handler moved to public/app.js)*
- [x] `Cache-Control: no-store` on session-dependent HTML (`/manage`, auth pages). *(shipped 2026-12-14)*
- [x] Origin check on state-changing POSTs (CSRF defence-in-depth behind SameSite=Lax): same-host only. *(shipped 2026-12-14 — absent Origin allowed for non-browser clients; browsers always send it on cross-origin POSTs)*
- [x] App-level rate limiting via D1 counters — migration `0007_rate_limits.sql` (additive; portable plain SQL behind the existing adapters): `/submit` per IP window; magic-link requests per IP **and** globally across distinct addresses (protects the Brevo quota once live). Thresholds = Decision 4. *(shipped 2026-12-14 — env-overridable via RATE_LIMIT_SUBMIT_PER_HOUR / RATE_LIMIT_LINK_PER_HOUR_IP / RATE_LIMIT_LINK_PER_DAY_GLOBAL; per-IP buckets only enforce when the client IP is known)*
- [x] Global error boundary in `src/worker/index.js` → friendly 500 page + structured console log; try/catch `sendMail` (`routes/auth.js:79`); `AbortSignal.timeout()` on provider fetches (`lib/mail.js:31,56`). *(shipped 2026-12-14 — mail timeout 10s)*
- [x] `/api/health` → `{ ok: true }` (+ a version constant in index.js bumped with package.json at release time; per-deploy markers stay backlog). *(shipped 2026-12-14 — responds `{ ok, version }` on any host)*
- [x] New `scripts/smoke-security.mjs` + `npm run smoke:security`; wired into CI. *(shipped 2026-12-14 — auto-discovered by the ci.yml glob; resets rate-limit state before AND after via scripts/reset-smoke-security.sql)*
- [x] Bump `package.json` → **0.3.0** here so the next uat→main promotion tags cleanly (v0.2.0 is consumed by #29; #31 went untagged — Decision 1). *(shipped 2026-12-14)*

### PR 3 — `feat/governance-audit` (+ D1 hygiene ✅ shipped as PR 3a, 2026-12-14)
- [x] Migration `0009_governance_events.sql` (additive; renumbered from 0008 — the hygiene bundle took that slot): `governance_events(id, actor_email, action, target_type, target_id, village_slug, detail, created_at)` + indexes. Insert-only wiring: listing approve/reject, role grants, post deletion, account erasure, village-request review. Site Owner read view deferred until needed. *(shipped 2026-12-14 — action vocabulary in `lib/governance.js`; site-owner add/remove also recorded, closing the Decision Log 2026-12-08 accountability concern; erasure event rides inside the deletion batch)*
- [x] ~~D1 hygiene~~ — **shipped 2026-12-14 (PR 3a)**: opportunistic bounded purge of expired/used `magic_links` + stale `rate_limits` windows (`pruneStaleWindows`, fulfilling the 0007 header promise), both piggybacked on the request-link path; `village_members(user_id)` index (`migrations/0008_d1_hygiene.sql`); myListings N+1 co-owner loop collapsed into one grouped query + JS Map (`routes/manage.js`); stale PRAGMA claim in `migrations/0001_initial.sql` corrected (comment-only). Smoke coverage: 6 new checks in `scripts/smoke-auth.mjs`.
- [x] Smoke assertions for audit rows (extend roles/phase5 suites, or a new smoke-governance.mjs). *(shipped 2026-12-14 — extended the three suites that already exercise the actions: roles (+5 checks), listings (+2), phase5 (+1), account-delete (+1); reset SQL wipes per-suite events for repeatability)*

### PR 4 — `feat/launch-readiness` (content & SEO)
- [x] Privacy page `/privacy` (+ footer link): data collected (magic-link email; listing contact email post-Phase 8), session cookie scoping, retention, erasure rights (flow already shipped), ICO fee status note. The site is a UK data controller → Track B item 4. *(shipped 2026-12-15 — `src/worker/routes/site.js` renders host-agnostic plain-English copy on every host; footer-linked from both shells; self-service erasure signposted via the /manage danger zone. ICO fee check remains open as Track B item 4 — non-code)*
- [x] Per-village SEO/OG meta + `sitemap.xml` route on the apex + `robots.txt`. *(shipped 2026-12-15 — canonical + Open Graph/Twitter meta on village pages; `/sitemap.xml` built from D1 at request time so newly approved villages appear without a deploy; host-derived URLs, no CF-specific APIs (EXIT_PLAN rule 2))*
- [x] Feed discovery polish: wire `layout()`'s `feedHref` head slot into the village shell; visible `/events.ics` subscription link on the calendar page (Phase 6 open item). *(shipped 2026-12-15 — closes the Phase 6 follow-up)*
- [x] Branded apex 404 — Worker-rendered via `layout()` (keeps one rendering path; CF routes everything through the Worker anyway). *(shipped 2026-12-15 — real 404 status + security headers replace the bare 'Not found' fallback)*
- [x] Accessibility full pass: focus-visible rings, WCAG AA colour-contrast verification, inline field-level errors if cheap. *(shipped 2026-12-15 — dual-tone `:focus-visible` ring keeps ≥3:1 on cream and dark surfaces; `--green-500`/`--honey-dark` darkened for AA text contrast. Inline field-level errors stay backlog — banners remain the v1 error surface)*
- [x] Tideswell launch content — Decision 2 (extend seed.sql vs manual entry on launch day; recommendation: seed — testable and reproducible in UAT first). *(Decision 2 resolved seed-first 2026-12-15: realistic demo rows in `seed.sql`, every invented free-text field prefixed `[demo] ` as the single grep handle; swap to real Tideswell copy on launch day)*

### Deliberately deferred (post-v1.0.0)
Phase 8 growth set (organisations/claims/hours/badges), image upload → R2 (placeholder fallback ships at launch — Decision 5), `SMOKE_BASE_URL` mode for running suites against deployed environments (small PR once CI exists; valuable on release day), dark mode, recurring-event expansion.

## Track B — Non-code prep (parallel, now → domain week)

1. **Domain:** buy `villagehub.uk` via Cloudflare Registrar (~£10/yr); the zone joins the CF account automatically. Immediately after: verify the sender in Brevo (SPF/DKIM from the dashboard) and add a DMARC record (start `p=quarantine`, monitor, tighten later).
2. **Production account:** create next week; use per-command `CLOUDFLARE_API_TOKEN` to keep two accounts distinct without wrangler login toggling (DEPLOYMENT.md anticipates this); label contexts clearly.
3. **Brevo:** free account now; sender identity — recommend `hello@villagehub.uk`; note the free daily quota (magic links are low-volume by nature).
4. **ICO:** check the data-protection fee obligation/tier for a UK community site processing personal data (emails); register before launch if required. The privacy page + erasure flow already cover the transparency/rights basics.
- [x] **Versioning — Decision 1 resolved 2026-12-15:** package.json + `VERSION` constant at **0.3.0** on uat (shipped with PR #38); tag `v0.3.0` at the next uat→main promotion; v1.0.0 reserved for Tideswell-live; no retro-tag for untagged #31 — gap noted in project.md's Decision Log instead. Lightweight `uat-<date>` tags stay backlog until external testers make UAT deploys frequent (DEPLOYMENT.md versioning note).
6. **Uptime monitoring:** free tier (e.g. UptimeRobot) pointed at `/api/health` once PR 2 ships; GitHub Releases as the rollback reference.
- [x] **Backups — weekly manual D1 export** *(shipped 2026-12-15, PR #38: `npm run db:export:remote` script + DEPLOYMENT.md "Backups (weekly, manual)" section; cron→R2 export stays a later optional enhancement — verify free-tier Cron Trigger limits when the production account exists)*
8. **Repo optics for public launch:** README/CONTRIBUTING polish, GitHub social-preview image upload (manual, repo settings), topics/tags, Discussions decision (Decision 7).

## Track C — Release-day sequence (production week)

Follows DEPLOYMENT.md "Production release" steps 1–6, with two refinements:

- **database_id refinement:** `main` is branch-protected ("changes must be made through a pull request"), so the production D1 id edit rides as a tiny chore PR against main immediately after the uat→main release merge (one-line diff + DEPLOYMENT.md note), then `npm run deploy` from main.
- **Verification checklist (post-deploy):** apex landing; `tideswell.villagehub.uk`; magic-link email end-to-end via Brevo; cookie domain-scoping (one sign-in works across subdomains); `/api/health`; branded 404; sitemap fetch; rate limits live (submit-flood probe). Then tag **v1.0.0** + GitHub Release with notes; announce and invite first contributing villages (Phase 7 final items).
- Fresh `SESSION_SECRET` on production (never reuse UAT's); ensure `DISPLAY_MAGIC_LINKS` is **not set**; `SITE_OWNER_EMAILS` set before the first sign-in.

## Decisions needed from the maintainer

| # | Decision | Recommendation |
|---|---|---|
| 1 | Version plan: bump to 0.3.0 in PR 2 → tag at next promotion; v1.0.0 reserved for launch. Retro-tag #31? | **Resolved 2026-12-15** — 0.3.0 already on uat (package.json + `VERSION`); tag at the next uat→main promotion; no retro-tag, gap noted in project.md's Decision Log instead |
| 2 | Tideswell launch content: extend seed.sql vs manual entry on launch day | Seed — testable and reproducible in UAT first |
| 3 | Governance audit trail: table now vs structured console logs only | Table (migration 0008; cheap, additive, supports the ICO item) |
| 4 | Rate-limit thresholds (`/submit` per IP; magic-link per IP + global) | Start: submit 10/hr/IP; link requests 5/hr/IP + ~200/day global — tune from UAT traffic |
| 5 | Image upload (R2, Phase 5 item): pre-launch or post? | Post-launch v1.0.x — placeholder fallback is decent for launch optics |
| 6 | Pull forward `villages.facebook_url` for the Tideswell header? | **Resolved 2026-12-15** — shipped as migration `0010_village_facebook.sql` (PR #37): http(s)-only validation via `lib/validate.js`, rendered in village header/footer + landing directory cards; loose facebook.com domain check deferred until real links exist |
| 7 | Enable GitHub Discussions? | Optional; nice community optics post-launch |