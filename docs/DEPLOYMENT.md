# Deployment & Release Runbook

How code travels from idea to production, and the exact commands for each deploy.
Companion docs: [CONTRIBUTING.md](../CONTRIBUTING.md) (ground rules), [project.md](../project.md) (Decision Log).

## Branching model

```
feat/* , fix/*  ──PR──▶  uat    integration branch — deploys to the existing Cloudflare account (*.workers.dev UAT)
                                │
                                │  merge only after extensive UAT testing passes
                                ▼
                              main   production-ready mirror — deploys to the future production account + villagehub.uk domain
```

- All feature/fix branches are cut from `uat` and PR'd into `uat`. Never branch straight off `main`, never PR against it (except release merges, below).
- `main` is protected on GitHub ("Changes must be made through a pull request" — direct pushes are rejected). GitHub has no native rule enforcing "head branch must be `uat`", so that constraint lives in convention + reviewer discipline.
- A merge from `uat` → `main` **is** the production release — tagged and published as a GitHub Release (see *Versioning & GitHub Releases* below). Only do it when the UAT sign-off criteria below are met and the production account/domain steps are ready.

### Versioning & GitHub Releases

- **One tag stream, no UAT/prod split.** The environments differ by config/secrets/domain, not code — tagged history on `main` *is* the production record ("what shipped / what to roll back to"), while `uat` HEAD is simply the in-flight integration state. Separate version streams would double ceremony for zero information gain.
- Every uat → main release merge gets an annotated tag **`v<package.json version>`** on the resulting `main` commit, published as a GitHub Release whose notes list the merged PRs. Bump `package.json` on `uat` during sign-off prep when the release warrants it; baseline: **v0.1.0** = `f969bcd` (2026-12-11).
- Rollback is then a git operation, not archaeology: `git checkout v<version> && npm run deploy` redeploys exactly that snapshot. Cloudflare's own deployment history (`wrangler deployments status`) complements this with version ids.
- `v1.0.0` is reserved for first public launch (Tideswell live on `villagehub.uk`).
- Per-deploy UAT markers (lightweight `uat-<date>` tags, or a `/api/version` endpoint returning the build SHA) stay backlog — add only if external testers make UAT deploys frequent.

## Environments

| | UAT | Production (future) |
|---|---|---|
| Cloudflare account | existing account | new account + `villagehub.uk` domain |
| URL | `https://village-hub.<account-subdomain>.workers.dev` | `https://villagehub.uk` + wildcard `*.villagehub.uk` |
| Branch deployed from | `uat` | `main` |
| D1 database | `village-hub-db` (UAT account) | `village-hub-db` (production account) |
| Village subdomains | ❌ not routable on workers.dev — see limitations below | ✅ wildcard custom domain |
| Magic-link delivery | On-page display mode (`DISPLAY_MAGIC_LINKS` secret) — link rendered after requesting sign-in; also console-logged for `wrangler tail` | Real emails via Brevo once `villagehub.uk` exists (sender verification needs DNS control of the sender's domain, so a free `@proton.me` address can't be used until then) |

The only per-environment value in the repo is `database_id` in `wrangler.jsonc`: it must match the D1 database of **whichever account you are deploying to**. The `uat` branch carries the UAT account's id; the production release sets main's. (Later uat→main merges won't clobber main's value unless someone deliberately changes it on `uat` — standard three-way merge keeps main's edit.) Everything else environment-specific is a secret, which lives outside git.

## Magic-link delivery: UAT display mode, production email (Brevo)

**Why the split:** Brevo sender verification requires DNS control of the sender's domain — a free `@proton.me` address can't be verified as a sending identity. Real magic-link emails therefore wait for `villagehub.uk` (production). Until then:

- **UAT (workers.dev): on-page display mode.** Set the `DISPLAY_MAGIC_LINKS` secret on the deployed Worker (`npx wrangler secret put DISPLAY_MAGIC_LINKS`, any value). `/api/auth/request-link` then renders the single-use sign-in link directly on the page instead of emailing it — testers click straight through. The link is still console-logged as a `[mail:dev]` block, so `wrangler tail` works as a backup collection path. ⚠️ **Never enable this in production**: anyone who can reach the page could sign in as any address, including Site Owner emails.
- **Production (future, with `villagehub.uk`): Brevo transactional API v3.** A plain HTTPS POST (`https://api.brevo.com/v3/smtp/email`, `api-key` header) that slots into the existing `mail.js` adapter seam with no new dependency and no Cloudflare lock-in. Once the domain is live:
  1. **Verify the sender:** add the domain (or an individual sender address on it) in the Brevo dashboard → complete DNS verification. Until this is done, API sends fail with a sender-not-verified error.
  2. **Create an API key:** Brevo → SMTP & API → API keys (v3), permission to send transactional emails; looks like `xkeysib-…`. Treat it like a password — never commit it.
  3. **Wire it into the production Worker:** `npx wrangler secret put BREVO_API_KEY`, optionally `npx wrangler secret put MAIL_FROM` (e.g. `Village Hub <hello@villagehub.uk>`; Brevo's built-in default is `Village Hub <villagehub@proton.me>`). Ensure `DISPLAY_MAGIC_LINKS` is **not** set on the production Worker.

Notes:
- The free plan has a daily sending quota (check the dashboard for the current limit) — ample at village scale, and magic links are low-volume by nature. PR-2 adds an app-level backstop on top of it: `RATE_LIMIT_LINK_PER_DAY_GLOBAL` (default 200/day site-wide) caps magic-link requests before they ever reach Brevo; override via a plain var in wrangler.jsonc if the plan's quota differs.
- **Local dev must leave `BREVO_API_KEY`, `RESEND_API_KEY` and `DISPLAY_MAGIC_LINKS` unset** in `.dev.vars`: the smoke suites read single-use tokens out of the `[mail:dev]` console blocks in `dev-server.log`, and some assert on the emailed-mode responses (e.g. the 302 → `/manage?sent=1` redirect).
- Provider priority in `mail.js` is Brevo → Resend → console, switched purely on env-var presence; nothing outside that file knows which provider is active. Display mode lives in `routes/auth.js` and bypasses `sendMail` entirely.

## First-time UAT deploy (existing account, no domain needed)

Prerequisites: Node ≥ 18, `npm install`, a Cloudflare account with the Workers + D1 free tier.

1. **Authenticate** as the UAT account:
   ```bash
   npx wrangler login
   ```
2. **Create the remote D1 and wire its id:**
   ```bash
   npx wrangler d1 create village-hub-db
   ```
   Copy the printed `database_id` into `wrangler.jsonc`. Commit via PR into `uat`. (Done for UAT: id `0019513e-805a-4114-9697-ec0358825094`, region WEUR.)
3. **Apply schema + seed:**
   ```bash
   npm run db:migrate:remote   # applies migrations 0001–0006
   npm run db:seed:remote      # idempotent Tideswell seed — safe to re-run
   ```
4. **Set secrets** (take effect immediately; no redeploy needed):
   ```bash
   npx wrangler secret put SESSION_SECRET         # long random string, e.g. node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   npx wrangler secret put SITE_OWNER_EMAILS      # comma-separated; these emails become Site Owners at first sign-in
   npx wrangler secret put DISPLAY_MAGIC_LINKS    # any value — magic links render on the page instead of being emailed (UAT display mode)
   ```
   Do **not** set `BREVO_API_KEY` yet — sender verification needs DNS control of a domain, which arrives with production (see "Magic-link delivery" above).
5. **Deploy:**
   ```bash
   npm run deploy
   ```
   Wrangler prints the live URL: `https://village-hub.<account-subdomain>.workers.dev`.
6. **Collect magic links while testing.** With `DISPLAY_MAGIC_LINKS` set (step 4), testers get the sign-in link **on the page** immediately after requesting it — click straight through, nothing to collect manually. The Worker also console-logs each link as a `[mail:dev]` block; tail it live if you ever need the raw URLs:
   ```powershell
   npx wrangler tail village-hub            # watch everything, or filter:
   npx wrangler tail village-hub | Select-String "mail:dev" -Context 0,8
   ```
   Tokens are single-use and consumed by POST only (issue #13), so link-scanning prefetchers can't burn them.

## What workers.dev UAT covers — and what it doesn't

Path-routed features work on **any** host (`src/worker/index.js` matches paths before hostname dispatch), so these are fully testable in UAT: the landing page (`/`), magic-link auth + sessions, `/manage` (role-intent card, Site Owner admin queue, co-owner grants, listing approve/reject, moderation-level setting, account-deletion danger zone, "Your listings" succession card) and the public `/request-village` form.

Village-subdomain content is **not** routable on workers.dev: hostname routing (`src/worker/lib/village.js`) only recognises `<slug>.villagehub.uk` and `<slug>.localhost`, so village home pages, `/post` feeds and `/groups/<slug>` stay local-only (via the `*.localhost` convention — see README) until the domain exists. This is by design; when the domain lands there are **no code changes** (`VILLAGE_DOMAIN` already defaults to `villagehub.uk`).

Other UAT notes:
- Session cookies are host-only on workers.dev (`cookieDomainFor()` returns undefined for non-village hosts) — correct behaviour; cross-subdomain single sign-in activates only with the real wildcard domain.
- Cookies get the `Secure` flag automatically over https (protocol-derived in `routes/auth.js`).
- The landing page's canonical/OG tags point at `https://villagehub.uk` — cosmetic until the domain exists.

## Testing local code against real UAT data (`npm run dev:remote`)

Village-subdomain pages aren't routable on workers.dev (see above), but you can still preview them — and exercise any path-routed flow — against the **real remote database** from your machine:

```bash
npm run dev:remote        # = wrangler dev --remote, serves on http://127.0.0.1:8787
```

The Worker runs locally (fast iteration, breakpoints, `*.localhost` village hostnames still work via the in-Worker hostname dispatch), while resource bindings point at the remote D1 of whichever account `wrangler login` is authenticated to — on the `uat` branch that's the UAT database. Verified against wrangler 4.171.1; Cloudflare now deprecates the flag in favour of per-resource `"remote": true` config (see their [remote-bindings docs](https://developers.cloudflare.com/workers/development-testing/#remote-bindings)) — when the flag eventually disappears, move the recipe into a config variant and update this section.

Caveats:
- **Writes are real.** Anything you submit, approve or delete through this server mutates the live UAT database (and production once `main` carries the production `database_id`). Treat it as a staging environment, not a sandbox.
- **Never run the smoke suites against it.** The suites seed and reset state via `wrangler d1 execute --local` — a *different* database than this server reads — so their assertions would fail or pass vacuously. Use plain `npm run dev` (local mode) for suite runs; reserve `dev:remote` for manual/exploratory testing.
- Remote migrations are your responsibility before first use: if a branch adds a migration, run `npm run db:migrate:remote` or the remote-backed server will 500 on the new column (e.g. `no such column: v.facebook_url` until 0010 is applied remotely).

## Backups (weekly, manual)

PREPROD_PLAN Track B item 7 — until a cron→R2 export job exists (backlog), backups are a weekly manual D1 export:

```bash
npm run db:export:remote   # → exports/remote-dump.sql (schema + data, plain SQL)
```

- Run from `uat` for the UAT database on a weekly rhythm; from `main` once the production release exists and its `wrangler.jsonc` carries the production `database_id`. The export resolves the database by id within whichever account you're authenticated to — a mismatched account errors out rather than exporting the wrong data.
- `exports/` is gitignored, so dumps never enter the repo. Copy them off-machine once real user emails exist (UAT testing onward); they are personal-data backups under UK GDPR like everything else in D1.
- Also take a dump immediately **before** each uat → main release merge: it's the rollback reference for "what production looked like before this release".
- Restore rehearsal (never against live data without a plan): replay a dump into a scratch database with `npx wrangler d1 execute <scratch-db> --remote --file=exports/remote-dump.sql`. The dump being plain SQL is itself an EXIT_PLAN portability check — do it once per release cycle so the path stays proven.

## UAT sign-off criteria (before merging uat → main)

**Sign-off completed 2026-12-13** — all nine smoke suites green against local dev server (auth 17, village 21, roles 27, listings 33, onboarding 38, phase5 85, account-delete 38, events 43, directory 19 — 0 failures); warm landing theme verified live on UAT (`/styles.css` + hero art + brand header). Release: **v0.2.0**. Prior sign-off 2026-12-11 (all six criteria met; release merge `uat` → `main` same day).

### v0.4.0 candidate

Record the commit, CI run, UAT deployment ID, migration state, tester and date for this candidate. Earlier sign-offs apply only to their own releases.

- [ ] Run the complete CI workflow on the integrated UAT commit. Check `/api/health` for version 0.4.0 and load a database-backed directory page.
- [ ] In isolated UAT, check sign-in, cooldown, session logout, Site Owner bootstrap, first-owner assignment and request approval. Review existing roles for unintended grants from earlier builds.
- [ ] On local village hosts, verify repeated visits leave an ownerless village unchanged. Test listing moderation, ownership succession, editor restrictions, events, RSS, ICS and account erasure.
- [ ] Confirm privacy and footer contact details, keyboard access, mobile layout and branded errors.
- [ ] Check the production baseline against disposable SQLite. Rehearse restore using a separate scratch database. Keep real identities out of display-mode UAT.
- [ ] Record explicit UAT sign-off before any promotion. Production deployment requires a separate approval.


## Production release (future: new account + villagehub.uk domain)

1. Buy `villagehub.uk` and add the zone to the production Cloudflare account (registrar nameservers → CF).
2. Authenticate as the production account (`npx wrangler login`, or `CLOUDFLARE_API_TOKEN` per command), create its D1 (`npx wrangler d1 create village-hub-db`) and set that `database_id` in `wrangler.jsonc` **on main** as part of the release PR.
3. Attach custom domains to the Worker (dashboard: Worker → Settings → Domains & Routes): apex `villagehub.uk` and wildcard `*.villagehub.uk`, both as custom domains on `village-hub`. Keep route config out of the repo so UAT deploys never try to attach production domains.
4. Email: once `villagehub.uk` exists, verify the domain (or a sender address on it) in Brevo and set `BREVO_API_KEY` + `MAIL_FROM=Village Hub <hello@villagehub.uk>` as production secrets — no code change; the `mail.js` adapter switches on key presence. Ensure `DISPLAY_MAGIC_LINKS` is **not** set on the production Worker (on-page display mode lets anyone sign in as any address).
5. Run the same sequence as UAT steps 3–4 against production: `npm run db:migrate:remote`, `npm run db:seed:remote`, secrets.
6. `npm run deploy` from `main`. Verify: apex landing page, a village subdomain (e.g. `tideswell.villagehub.uk`), magic-link email delivery, and cookie domain-scoping (one sign-in works across subdomains).

## Future improvement (backlog)

- Smoke suites target the local dev server only; a `SMOKE_BASE_URL` mode would let them run against deployed UAT once there's a reliable remote magic-link retrieval story (UAT display mode already shows links on-page; a tail-driven helper or Brevo test inbox once email exists).