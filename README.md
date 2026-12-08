# villagehub

Village hub for community pages and sharing — every village gets its own subdomain page (e.g. `tideswell.villagehub.uk`) with listings, an events calendar and a community feed. See [project.md](./project.md) for the phase plan and [EXIT_PLAN.md](./EXIT_PLAN.md) for the Cloudflare-exit constraints.

Host: https://dash.cloudflare.com/

## Local development

Requires Node ≥ 18 (global Web Crypto) — develop on wrangler 4.x (`npm install`).

1. **Secrets:** copy `.dev.vars.example` → `.dev.vars` and set `SESSION_SECRET` to any random string.
2. **Database:** `npm run db:migrate:local`, then `npm run db:seed` (seeds Tideswell + sample events/posts/group page; idempotent, safe to re-run).
3. **Run:** `npx wrangler dev --ip 127.0.0.1 --port 8787 > dev-server.log 2>&1`

   Redirecting output to `dev-server.log` is required for the smoke tests — the console mail provider prints magic links there and the scripts read tokens back out of it.

### Village subdomains in local dev

Village pages are routed by hostname (`src/worker/lib/village.js`, pure string logic). Locally we use the `*.localhost` convention: browsers resolve **every** `<slug>.localhost` to loopback, so just open <http://tideswell.localhost:8787/> in a browser — no hosts-file edits. Node does *not* resolve those names on Windows, so `scripts/smoke-village.mjs` overrides DNS lookup per request instead (see its `vfetch()` helper).

Note: `wrangler.jsonc` sets `assets.run_worker_first: ["/"]` so requests to `/` reach the Worker for hostname dispatch — without it, Wrangler's asset-first routing serves `public/index.html` directly and village subdomains never render. Apex hosts still fall through to `ASSETS.fetch()` and get the static landing page.

### Smoke tests

With the dev server running (output redirected as above):

- `npm run smoke:auth` — magic-link auth flow (Phase 3).
- `npm run smoke:village` — village subdomain routing, events calendar + ICS export, listing submission, auto-owner identity wiring (Phase 4). Runs ~70 s longer than the others because it waits out the app's 60-second per-email rate limit to prove repeat sign-ins don't duplicate ownership rows; set `SMOKE_COOLDOWN_WAIT=0` to skip that check during fast iteration. Because "first signer becomes owner" is stateful, the script first wipes membership rows for smoke-pattern users (`scripts/reset-smoke-members.sql`) so every run is deterministic; set `SMOKE_RESET_MEMBERS=0` to keep previous runs' memberships instead.
