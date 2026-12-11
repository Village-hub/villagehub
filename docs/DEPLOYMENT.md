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
- A merge from `uat` → `main` **is** the production release. Only do it when the UAT sign-off criteria below are met and the production account/domain steps are ready.

## Environments

| | UAT | Production (future) |
|---|---|---|
| Cloudflare account | existing account | new account + `villagehub.uk` domain |
| URL | `https://village-hub.<account-subdomain>.workers.dev` | `https://villagehub.uk` + wildcard `*.villagehub.uk` |
| Branch deployed from | `uat` | `main` |
| D1 database | `village-hub-db` (UAT account) | `village-hub-db` (production account) |
| Village subdomains | ❌ not routable on workers.dev — see limitations below | ✅ wildcard custom domain |
| Magic-link email | Brevo (`BREVO_API_KEY`) → real emails to testers; console provider → `wrangler tail` if the key is unset | Same Brevo setup (or move to a domain-verified sender once `villagehub.uk` exists) |

The only per-environment value in the repo is `database_id` in `wrangler.jsonc`: it must match the D1 database of **whichever account you are deploying to**. The `uat` branch carries the UAT account's id; the production release sets main's. (Later uat→main merges won't clobber main's value unless someone deliberately changes it on `uat` — standard three-way merge keeps main's edit.) Everything else environment-specific is a secret, which lives outside git.

## Email provider: Brevo (magic links)

Chosen 2026-12-11 (Decision Log in project.md): Brevo's transactional API v3 is a plain HTTPS POST (`https://api.brevo.com/v3/smtp/email`, `api-key` header) — it slots into the existing `mail.js` adapter seam with no new dependency and no Cloudflare lock-in. Crucially, Brevo supports verifying a **single sender address** without owning a domain, so real magic-link emails work even during workers.dev UAT.

One-time setup (in the Brevo dashboard for `villagehub@proton.me`):

1. **Verify the sender:** Brevo → Senders/Domains → add `villagehub@proton.me` as an individual sender → open the confirmation email Brevo sends to that Proton inbox and click the verification link. Until this is done, API sends fail with a sender-not-verified error.
2. **Create an API key:** Brevo → SMTP & API → API keys (v3). Generate a key with permission to send transactional emails; it looks like `xkeysib-…`. Treat it like a password — never commit it.
3. **Wire it into the deployed Worker:** `npx wrangler secret put BREVO_API_KEY` (paste the key), and optionally `npx wrangler secret put MAIL_FROM` if you ever want a different From identity (`Village Hub <villagehub@proton.me>` is the built-in default).

Notes:
- The free plan has a daily sending quota (check the dashboard for the current limit) — ample at village scale, and magic links are low-volume by nature.
- **Local dev must leave `BREVO_API_KEY` unset** in `.dev.vars`: the smoke suites read single-use tokens out of the `[mail:dev]` console blocks in `dev-server.log`. A live Brevo key locally would deliver real email and starve the tests.
- Provider priority in `mail.js` is Brevo → Resend → console, switched purely on env-var presence; nothing outside that file knows which provider is active.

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
   Copy the printed `database_id` into `wrangler.jsonc` (currently `"database_id": ""`). Commit via PR into `uat`.
3. **Apply schema + seed:**
   ```bash
   npm run db:migrate:remote   # applies migrations 0001–0006
   npm run db:seed:remote      # idempotent Tideswell seed — safe to re-run
   ```
4. **Set secrets** (take effect immediately; no redeploy needed):
   ```bash
   npx wrangler secret put SESSION_SECRET     # long random string, e.g. node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   npx wrangler secret put SITE_OWNER_EMAILS  # comma-separated; these emails become Site Owners at first sign-in
   npx wrangler secret put BREVO_API_KEY      # Brevo transactional key — magic links become real email (see "Email provider: Brevo" above)
   ```
   Leave `BREVO_API_KEY` unset and mail falls back to the console provider (magic links print to the Worker logs, step 6).
5. **Deploy:**
   ```bash
   npm run deploy
   ```
   Wrangler prints the live URL: `https://village-hub.<account-subdomain>.workers.dev`.
6. **Collect magic links while testing.** With `BREVO_API_KEY` set, testers receive the sign-in link as a real email (from the verified `villagehub@proton.me` sender) — nothing to collect manually. If the key is unset, mail is console-logged by the Worker as `[mail:dev]` blocks (To / Subject / body with the sign-in URL). Tail it live and paste URLs into a browser:
   ```powershell
   npx wrangler tail village-hub            # watch everything, or filter:
   npx wrangler tail village-hub | Select-String "mail:dev" -Context 0,8
   ```
   Tokens are single-use and consumed by POST only (issue #13), so link-scanning prefetchers can't burn them.

## What workers.dev UAT covers — and what it doesn't

Path-routed features work on **any** host (`src/worker/index.js` matches paths before hostname dispatch), so these are fully testable in UAT: the landing page (`/`), magic-link auth + sessions, `/manage` (role-intent card, Site Owner admin queue, co-owner grants, listing approve/reject, moderation-level setting, "Your listings" succession card) and the public `/request-village` form.

Village-subdomain content is **not** routable on workers.dev: hostname routing (`src/worker/lib/village.js`) only recognises `<slug>.villagehub.uk` and `<slug>.localhost`, so village home pages, `/post` feeds and `/groups/<slug>` stay local-only (via the `*.localhost` convention — see README) until the domain exists. This is by design; when the domain lands there are **no code changes** (`VILLAGE_DOMAIN` already defaults to `villagehub.uk`).

Other UAT notes:
- Session cookies are host-only on workers.dev (`cookieDomainFor()` returns undefined for non-village hosts) — correct behaviour; cross-subdomain single sign-in activates only with the real wildcard domain.
- Cookies get the `Secure` flag automatically over https (protocol-derived in `routes/auth.js`).
- The landing page's canonical/OG tags point at `https://villagehub.uk` — cosmetic until the domain exists.

## UAT sign-off criteria (before merging uat → main)

- [ ] All six smoke suites green against a local dev server (`npm run smoke:auth`, `smoke:village`, `smoke:roles`, `smoke:listings`, `npm run smoke:onboarding`, `npm run smoke:phase5`)
- [ ] Magic-link sign-in works on the deployed UAT URL (real email via Brevo, or tokens collected via `wrangler tail` in console mode)
- [ ] Site Owner bootstrap + admin queue behave against remote D1
- [ ] A village request approved in UAT creates its village row remotely (`npx wrangler d1 execute village-hub-db --remote --command "SELECT slug, name FROM villages"`)
- [ ] Listing submit/moderation and ownership succession verified on the deployed build
- [ ] The 60-second per-email rate-limit cooldown behaves correctly over real network latency

## Production release (future: new account + villagehub.uk domain)

1. Buy `villagehub.uk` and add the zone to the production Cloudflare account (registrar nameservers → CF).
2. Authenticate as the production account (`npx wrangler login`, or `CLOUDFLARE_API_TOKEN` per command), create its D1 (`npx wrangler d1 create village-hub-db`) and set that `database_id` in `wrangler.jsonc` **on main** as part of the release PR.
3. Attach custom domains to the Worker (dashboard: Worker → Settings → Domains & Routes): apex `villagehub.uk` and wildcard `*.villagehub.uk`, both as custom domains on `village-hub`. Keep route config out of the repo so UAT deploys never try to attach production domains.
4. Email is already wired for deployed environments via Brevo (see "Email provider: Brevo" above): once `villagehub.uk` exists, add the domain as a verified sender in Brevo and set `MAIL_FROM=Village Hub <hello@villagehub.uk>` (or similar) — no code change; the `mail.js` adapter switches on key presence.
5. Run the same sequence as UAT steps 3–4 against production: `npm run db:migrate:remote`, `npm run db:seed:remote`, secrets.
6. `npm run deploy` from `main`. Verify: apex landing page, a village subdomain (e.g. `tideswell.villagehub.uk`), magic-link email delivery, and cookie domain-scoping (one sign-in works across subdomains).

## Future improvement (backlog)

- Smoke suites target the local dev server only; a `SMOKE_BASE_URL` mode would let them run against deployed UAT once there's a reliable remote magic-link retrieval story (a Brevo-verified test inbox, or a tail-driven helper).