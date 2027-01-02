# Deployment & Release Runbook

How code travels from idea to production, and the exact commands for each deploy.
Companion docs: [CONTRIBUTING.md](../CONTRIBUTING.md) (ground rules), [Decision Log](DECISIONS.md).

## v0.23.0 release checks

1. After merging the candidate into UAT, verify the exact SHA, passing smoke and deploy jobs, Worker version ID and migration ledger through 0037. Check `/api/health` for 0.23.0 and load `/derbyshire/tideswell` on the UAT custom domain.
2. Use synthetic accounts for the [0.23 walkthrough](ROADMAP.md#v0230---easier-browsing-and-accessible-saved-items). Check private search history, Undo and Recently viewed. Keep UAT email disabled. Record accessibility checks and any gaps against that SHA.
3. Obtain sign-off and separate production approval before promotion. Verify the encrypted snapshot and deployment target. After deployment run `node scripts/check-beta.mjs 0.23.0`. Keep production weekly digests disabled. Roll back with the v0.22.0 Worker and matching assets on schema 0037 if necessary.

## v0.22.0 release checks

On 1 January 2027 the maintainer signed off UAT 2d12759 and approved [promotion #261](https://github.com/Village-hub/villagehub/pull/261). [Production verification](https://github.com/Village-hub/villagehub/actions/runs/53161594462) passed for [v0.22.0](https://github.com/Village-hub/villagehub/releases/tag/v0.22.0) at 208c7cc. The workflow verified the encrypted snapshot and schema 0037. Public beta checks passed. The maintainer will verify real email sign-in and logout separately.

1. Check the merged UAT SHA, successful smoke and deployment jobs, migration ledger through 0037 and Worker version ID. Confirm `/api/health` reports 0.22.0 and open `/derbyshire/tideswell` on the UAT custom domain.
2. Run the [resident checklist](ROADMAP.md#v0220---resident-controls-and-recovery) with synthetic accounts. Repeat both confirmations by keyboard with JavaScript disabled. Keep UAT email disabled and GitHub linking unavailable in display mode.
3. Record the tested SHA and sign-off before proposing promotion. Production requires separate approval. After an approved deployment run `node scripts/check-beta.mjs 0.22.0`. For rollback restore the v0.21.0 Worker and matching assets on schema 0037.

## v0.21.0 release checks

The maintainer signed off UAT cbc2c50 and approved production on 31 December 2026. [Promotion #252](https://github.com/Village-hub/villagehub/pull/252) merged the identical tree at e7e6728. The [production backup and deployment workflow](https://github.com/Village-hub/villagehub/actions/runs/52939108297) and public beta checks passed on schema 0037. Use the [annotated release](https://github.com/Village-hub/villagehub/releases/tag/v0.21.0) for the production revision. Keep UAT email disabled and use synthetic accounts.

1. Check Share this village beside Join village on desktop and mobile. Share a filtered page and confirm the link omits filters. Repeat after joining.
2. Find My weekend through Help. Filter by village and day, check cancellations separately and clear the filters. Delete a saved search and verify favourites and saved events remain. Mute a favourite and verify its updates disappear.
3. Verify unlinked GitHub counts show Unavailable in display-link mode. Check linked counts with a test identity only in an OAuth-enabled environment. Keep badge approval separate.
4. Run the [daily comparison](PERFORMANCE.md#read-the-daily-usage-report) for UAT and production separately against 29 December. The first complete UTC day after the calendar fix was 31 December on UAT and 1 January on production. Both included later changes. Review reads per request and remaining read and write allowances.

Repeat public checks with `node scripts/check-beta.mjs 0.21.0`. For rollback restore the v0.20.0 Worker and matching assets on schema 0037.

## v0.20.0 release checks

The maintainer signed off [UAT revision 4ea8af0](https://github.com/Village-hub/villagehub/actions/runs/52592311306) on 30 December 2026 for v0.20.0 on schema 0037 and approved production promotion. [Production PR #238](https://github.com/Village-hub/villagehub/pull/238) merged the same tree into main at 15cc8a7. [Production verification](https://github.com/Village-hub/villagehub/actions/runs/52719543700) passed on schema 0037. Confirm the UAT workflow ran for the latest merge into uat, passed smoke checks, verified the UAT target and applied the migration ledger through 0037_volunteering.sql. Confirm the verified revision in the deployment log, [health version](https://uat.villagehub.uk/api/health) 0.20.0 and [Tideswell](https://uat.villagehub.uk/derbyshire/tideswell) including [Ways to help](https://uat.villagehub.uk/derbyshire/tideswell/volunteer). Use synthetic accounts for the [sign-off checklist](ROADMAP.md#v0200---local-discovery-and-participation). Keep UAT email disabled.

After sign-off and separate production approval, check the production account and D1 binding, back up the database and confirm the existing ledger through 0032. Apply 0033 to 0037 in order before the Worker. If already applied, verify the ledger and do not replay migrations. Keep weekly delivery off pending operator checks. Verify the exact production revision and run `node scripts/check-beta.mjs 0.20.0`. If rollback is needed, restore the v0.19.0 Worker and matching assets, keep the additive schema and verify erasure of saved searches for any accounts deleted during rollback.

## v0.19.0 release checks

The maintainer signed off [UAT revision 3ff25be](https://github.com/Village-hub/villagehub/actions/runs/52494621608) on 29 December 2026 for v0.19.0 on schema 0032 and approved production promotion. The sign-off PR changes documentation only. Verify the runtime matches 3ff25be. Verify the UAT account, D1 database and migration ledger through `0032_contributor_badges.sql`. Check the workflow revision, passing smoke suite and successful UAT deployment. Confirm `/api/health` reports 0.19.0 and open [Tideswell](https://uat.villagehub.uk/derbyshire/tideswell) and My contributions to exercise D1. Use synthetic accounts for the [sign-off checklist](ROADMAP.md#v0190---accessibility-and-usability). Keep UAT email disabled.

Only after sign-off and separate production approval, verify the production target, take a backup and confirm schema 0031 before applying 0032. Keep weekly digests disabled pending the [operator checks](#v0180-release-checks). After deployment run `node scripts/check-beta.mjs 0.19.0`. For rollback restore the v0.18.0 Worker and matching assets, retain the additive table and check badge records for any accounts erased during rollback.

## v0.18.0 release checks

The maintainer signed off [UAT revision 856a5ba](https://github.com/Village-hub/villagehub/actions/runs/52129676889) on 27 December 2026 for v0.18.0 on schema 0031. The [release record](https://github.com/Village-hub/villagehub/releases/tag/v0.18.0) identifies the production commit. The sign-off PR changes documentation only. Confirm the runtime tree matches 856a5ba.

Start with production v0.17.0 at e337bda. Back up before promotion and verify D1 migration history. Apply 0028 (confirmation and recent changes), 0029 (logo references), 0030 (digest choices and slots) and 0031 (event status) in order. Before 0031 review any event titles beginning with the exact prefix `Cancelled: `. Migration converts these legacy notices to detached cancelled dates and removes the prefix from the editable title. Older Workers cannot display the new status, so reconcile cancelled dates before rollback. Keep the existing isolated buckets, Images bindings and credentials. Recheck the exact candidate on UAT using [the checklist](ROADMAP.md#v0180---community-management).

Weekly emails are opt-in. The production deployment helper reads the GitHub environment variable `ENABLE_WEEKLY_DIGESTS`. Leave it unset until the operator checks Brevo headroom, privacy, opt-out and sender delivery. Only the exact value `1` adds a [Worker cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/) on the next approved production deployment. UAT has no cron and cannot deliver. Check the trigger list after deployment. To pause, unset the variable and redeploy through the release process. Users can still stop an existing subscription.

Ten shared slots run at five-minute intervals on Monday from 08:00 to 08:45 UTC. Each sends at most once per week. Delivery requires an active village, current resident and opted-in address. Empty weeks are skipped. A failed send after reservation is not retried. Check failures without logging recipients or content. Sign in to unsubscribe through My villages.

After approval, run `node scripts/check-beta.mjs 0.18.0`, check both hosts, the www redirect, account settings and the public calendar. Confirm that an unauthorised account cannot publish a logo or confirm details. For rollback stop the digest schedule, restore the v0.17.0 Worker and matching assets, and retain the additive schema. A D1 restore contains object references only. Check R2 separately.

## v0.17.0 release checks

The maintainer signed off [UAT revision f3e272e](https://github.com/Village-hub/villagehub/actions/runs/52090110634) on 27 December 2026. The release documentation follows that revision. Confirm the promoted source and assets match it. Keep schema 0027. No new secrets, DNS changes or migrations. Verify the deployment commit and version on UAT, the DB-backed Tideswell directory and the [0.17 tasks](ROADMAP.md#v0170---mobile-usability-and-recovery). UAT shows the link directly. Verify real email separately with the account holder after an approved production deployment.

Check `/help`, `/counties`, `/derbyshire` and `/derbyshire/tideswell` on the target host. Verify that the county index and sitemap omit suspended villages. Check a public listing, post and event. Canonical and Open Graph URLs must use the serving origin, exclude query strings and point to the same public item. Confirm the preview image returns an image and UAT still sends noindex.

After promotion run `node scripts/check-beta.mjs 0.17.0`. Check that HTTP and HTTPS on `www.villagehub.uk/derbyshire/tideswell?q=shop` return 301 to the same path and query on `https://villagehub.uk`. Check UAT separately. Rollback can restore the v0.16.0 Worker and assets together without changing D1.

## v0.16.0 release checks

Released through #174 at `d46b502` with `0027_village_county.sql` applied. It adds `county` and `place` to `villages` and `requested_county` to `village_requests`, sets Tideswell to Derbyshire and adds a unique index on county and place. It is additive. For rollback, restore the previous Worker and leave the columns in place.

After applying 0027, a Site Owner sets the county of any other existing village in Manage > Village admin > Village locations and listings > County, postcode and location, or in the Site admin registry. Requests made before 0027 have no county and their villages need one set after approval. Until then such a village is served at `/v/<slug>`.

Villages move to `/<county>/<village>` on the main host, for example `/derbyshire/tideswell`. Wildcard DNS and Worker routing have been removed. Old village subdomains normally do not resolve. Only the explicit www hostname redirects to the apex. Preserve the apex, mail records and the exact UAT route and custom domain. Recheck both sites. Sessions are host-only from this release. A session from before it still works on the main host and signing out clears it. The deployment probes in `scripts/check-beta.mjs` and `scripts/deploy-uat.mjs` expect Tideswell at `/derbyshire/tideswell`.

## v0.15.0 release checks

Signed off on UAT on 21 December 2026. Production moved from v0.14.0 to v0.15.0 through #162 at ac5149d. The workflow verified the encrypted backup and applied migrations 0023 to 0026. All four only add tables, columns, indexes and triggers.

Check the migration ledger, then apply through `0026_village_location.sql` before deploying the candidate. 0026 adds three columns to `villages` and is additive. For rollback, restore the previous Worker and leave the columns in place.

After applying 0026, a Site Owner or Village Owner sets each village's postcode districts and centre point in Manage. Until then, postcode search finds nothing for that village and it keeps its alphabetical place in the list. Nearer-first ordering relies on the rough location Cloudflare reports and needs no setup.

New villages requested by a signed-in account are now created without review unless a similar name exists. Check Site administration for the requests that still wait. Follow the user checks under [Finding a village and signing in](ROADMAP.md#finding-a-village-and-signing-in) before sign-off. `package.json`, the lockfile and `VERSION` already read 0.15.0, so the release tag is `v0.15.0`.

## v0.12.0 beta checks

Apply 0018 (village pins) then 0019 (pin order) before deploying the candidate. Check the migration ledger first. Both changes are additive. Existing pins start in listing ID order. For rollback, restore the previous Worker and preserve both columns.

On isolated UAT, open /tideswell and test the village shortcuts and open business filter. Preview an edited listing and verify the published page stays unchanged. As an owner, move two pins, check their public order and confirm a second village stays unchanged. Check notice expiry at UK midnight and verify that an ordinary account cannot read management history. Check the management forms on a narrow screen with JavaScript on and off.

## Branching model

```
feat/* , fix/*  ──PR──▶  uat    integration branch — deploys to the existing Cloudflare account (*.workers.dev UAT)
                                │
                                │  merge only after extensive UAT testing passes
                                ▼
                              main   production release branch for villagehub.uk
```

- All feature/fix branches are cut from `uat` and PR'd into `uat`. Never branch straight off `main`, never PR against it (except release merges, below).
- `main` is protected on GitHub ("Changes must be made through a pull request" — direct pushes are rejected). GitHub has no native rule enforcing "head branch must be `uat`", so that constraint lives in convention + reviewer discipline.
- A merge from `uat` → `main` **is** the production release — tagged and published as a GitHub Release (see *Versioning & GitHub Releases* below). Only do it when the UAT sign-off criteria below are met and the production account/domain steps are ready.

### Versioning & GitHub Releases

- **One tag stream, no UAT/prod split.** The environments differ by config/secrets/domain, not code — tagged history on `main` *is* the production record ("what shipped / what to roll back to"), while `uat` HEAD is simply the in-flight integration state. Separate version streams would double ceremony for zero information gain.
- Every uat → main release merge gets an annotated tag **`v<package.json version>`** on the resulting `main` commit, published as a GitHub Release whose notes list the merged PRs. Bump `package.json` on `uat` during sign-off prep when the release warrants it; baseline: **v0.1.0** = `f969bcd` (2026-12-11).
- For rollback, verify the target tag and D1 compatibility, then redeploy with the approved production configuration. Older tags can lack the production helper. Never use the default UAT deploy command for rollback.
- After v0.10.0 ships, follow the [beta guide](BETA.md). Use the same UAT, sign-off, production approval and tagging process for v0.11.0 and later beta releases. Public pages remain accessible throughout. Reserve `v1.0.0` for a separate formal launch decision after beta.
- Per-deploy UAT markers (lightweight `uat-<date>` tags, or a `/api/version` endpoint returning the build SHA) stay backlog — add only if external testers make UAT deploys frequent.

## Environments

| | UAT | Production (future) |
|---|---|---|
| Cloudflare account | existing account | new account + `villagehub.uk` domain |
| URL | `https://village-hub.<account-subdomain>.workers.dev` | `https://villagehub.uk` |
| Branch deployed from | `uat` | `main` |
| D1 database | `village-hub-db` (UAT account) | `village-hub-production-db` (production account) |
| Village addresses | `/<county>/<village>`, such as /derbyshire/tideswell | The same paths |
| Magic-link delivery | On-page display mode (`DISPLAY_MAGIC_LINKS` secret) — link rendered after requesting sign-in | Verified Brevo sender |

The checked-in `wrangler.jsonc` and default npm commands always target local development or UAT, including on main. Use `node scripts/production.mjs` for production. It writes a temporary config with separate Worker, account and D1 identifiers, disables workers.dev and preview URLs, and removes the file after Wrangler exits.

## Optional GitHub contribution counts

Apply through 0026 before deploying the v0.15 Worker. 0025 supports account-based review names and 0026 adds village postcode districts and centre points. Village statistics and display names require no external service. GitHub linking stays off without both optional secrets and is unavailable in display-link mode.

If enabled, use a dedicated GitHub OAuth app per environment with the HTTPS apex callback `/manage?github_callback=1`. Set `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` using the target's secret procedure. Never reuse production credentials for testing. The [GitHub web flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) uses a single-use, session-bound state and PKCE. Only public access is accepted. No token is persisted. Test consent, cancellation, refresh, unlink and provider-side revocation with a test identity before enabling real accounts.

Each manual refresh uses token exchange, an identity check and three [search requests](https://docs.github.com/en/rest/search/search). GitHub documents 30 authenticated searches per minute. Starts are limited to one per linked account per minute. No background polling or paid service. Failed or incomplete searches keep the previous snapshot. Unlink removes the local record. Users can revoke the OAuth grant separately in GitHub settings.

## Magic-link delivery: UAT display mode, production email (Brevo)

### Incoming mail and public contact

Use `contact@villagehub.uk` for enquiries and privacy requests. Cloudflare forwards unmatched addresses to `villagehub@proton.me`. On 17 December 2026 the contact test reached Proton and a Brevo test reply reached Gmail in the original thread. The Site Owner chose to reply manually from Proton, so recipients will see the Proton address. Keep automated sign-in mail on `hello@villagehub.uk`.

After deployment, verify the footer and privacy notice on both hosts. Test a fresh unmatched alias from an independent inbox and check spam. If forwarding fails, set `PRODUCTION_CONTACT_ROLLBACK=proton` for an approved redeploy to publish the direct inbox. Remove the setting once forwarding is restored.

### Sign-in delivery

- **UAT (workers.dev): on-page display mode.** Set the `DISPLAY_MAGIC_LINKS` secret on the deployed Worker (`npx wrangler secret put DISPLAY_MAGIC_LINKS`, any value). `/api/auth/request-link` then renders the single-use sign-in link directly on the page instead of emailing it — testers click straight through. Treat displayed links as private. ⚠️ **Never enable this in production**: anyone who can reach the page could sign in as any address, including Site Owner emails.
- **Production (`villagehub.uk`): Brevo transactional API v3.** A plain HTTPS POST (`https://api.brevo.com/v3/smtp/email`, `api-key` header) that slots into the existing `mail.js` adapter seam with no new dependency and no Cloudflare lock-in. For recovery or rotation follow these steps.
  1. **Verify the sender:** add the domain (or an individual sender address on it) in the Brevo dashboard → complete DNS verification. Until this is done, API sends fail with a sender-not-verified error.
  2. **Create an API key:** Brevo → SMTP & API → API keys (v3), permission to send transactional emails; looks like `xkeysib-…`. Treat it like a password — never commit it.
  3. Use the production secret commands below to set `BREVO_API_KEY` and the verified `MAIL_FROM`. Never set `DISPLAY_MAGIC_LINKS` in production.

Notes:
- The free plan has a daily sending quota (check the dashboard for the current limit) — ample at village scale, and magic links are low-volume by nature. PR-2 adds an app-level backstop on top of it: `RATE_LIMIT_LINK_PER_DAY_GLOBAL` (default 200/day site-wide) caps magic-link requests before they ever reach Brevo; override via a plain var in wrangler.jsonc if the plan's quota differs.
- **Local dev must leave `BREVO_API_KEY`, `RESEND_API_KEY` and `DISPLAY_MAGIC_LINKS` unset** in `.dev.vars`: the smoke suites read single-use tokens out of the `[mail:dev]` console blocks in `dev-server.log`, and some assert on the emailed-mode responses (e.g. the 302 → `/manage?sent=1` redirect).
- Provider priority in `mail.js` is Brevo → Resend → console, switched purely on env-var presence; nothing outside that file knows which provider is active. Display mode lives in `routes/auth.js` and bypasses `sendMail` entirely.

## Post-deployment verification

UAT and production run read-only checks immediately after upload. If a check fails, the workflow waits 5, 10, 15, 20, 30 and 40 seconds between attempts, stopping at the first successful round. This allows two minutes of waiting plus request time. Only the checks repeat. The seventh failure fails the job and leaves the uploaded Worker in place.

For a production failure, check the deployed revision and run `node scripts/check-beta.mjs <version>` again before deciding on rollback. A failed workflow alone does not tell you which version is live.

## Automated UAT delivery

The CI workflow tests the merged commit on every push to `uat`. Only a successful push run can reach the deployment job. Manual test runs and pull requests never receive deployment credentials. The job is disabled until configured.

1. Create a GitHub environment named `uat` with a deployment branch rule allowing only the permanent `uat` branch. Set its `UAT_ACCOUNT_ID` variable to the verified UAT account ID.
2. Store a dedicated UAT-only Cloudflare token as the environment secret `UAT_CLOUDFLARE_API_TOKEN`. Grant D1 and Workers Scripts read/edit on that account only. Never reuse production credentials.
3. Set the repository variable `UAT_DEPLOY_ENABLED` to `true` last. Use a reviewed change to exercise the next merge. Check the SHA, D1 migration list, Worker version ID and both probes in Actions. Disable the variable to pause deployment.

If the Worker or database identity differs, fix the target before retrying. A post-deploy probe failure leaves the revision deployed. Inspect the deployment and roll back the Worker if required. Review migrations independently. Never rerun an older push over a newer deployment.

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
   npm run db:migrate:remote   # applies all pending migrations
   npm run db:seed:uat         # demo fixtures for isolated UAT only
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
6. **Test with synthetic identities.** Open the link displayed in UAT directly. Keep links out of logs and screenshots. Tokens are single-use and consumed by POST only (issue #13), so link-scanning prefetchers can't burn them.

## What workers.dev UAT covers — and what it doesn't

Path-routed features work on **any** host (`src/worker/index.js` matches paths before hostname dispatch), so these are fully testable in UAT: the landing page (`/`), magic-link auth + sessions, `/manage` (role-intent card, Site Owner admin queue, co-owner grants, listing approve/reject, moderation-level setting, account-deletion danger zone, "Your listings" succession card) and the public `/request-village` form.

Use [Tideswell on UAT](https://village-hub.askewholdings.workers.dev/derbyshire/tideswell) to test the directory, listings, calendar, posts and sign-in with isolated data. UAT and production use the same village paths. A village with no county yet is served at `/v/<slug>`. Always use synthetic data because anyone can use the displayed links.

Other UAT notes:
- Session cookies are host-only on every host. Villages share the main host, so one sign-in covers them all.
- Cookies get the `Secure` flag automatically over https (protocol-derived in `routes/auth.js`).
- The landing page's canonical/OG tags point at `https://villagehub.uk`. UAT responses request no indexing.

## Testing local code against real UAT data (`npm run dev:remote`)

For local debugging only, use the real UAT database with the local Worker. Never run destructive smoke suites against it.

```bash
npm run dev:remote        # = wrangler dev --remote, serves on http://127.0.0.1:8787
```

The Worker runs locally (fast iteration, breakpoints, village paths such as `/derbyshire/tideswell` work as usual), while resource bindings point at the remote D1 of whichever account `wrangler login` is authenticated to — on the `uat` branch that's the UAT database. Verified against wrangler 4.171.1; Cloudflare now deprecates the flag in favour of per-resource `"remote": true` config (see their [remote-bindings docs](https://developers.cloudflare.com/workers/development-testing/#remote-bindings)) — when the flag eventually disappears, move the recipe into a config variant and update this section.

Caveats:
- **Writes are real.** Anything you submit, approve or delete through this server mutates the live UAT database. Treat it as a staging environment, not a sandbox.
- **Never run the smoke suites against it.** The suites seed and reset state via `wrangler d1 execute --local` — a *different* database than this server reads — so their assertions would fail or pass vacuously. Use plain `npm run dev` (local mode) for suite runs; reserve `dev:remote` for manual/exploratory testing.
- Remote migrations are your responsibility before first use: if a branch adds a migration, run `npm run db:migrate:remote` or the remote-backed server will 500 on the new column (e.g. `no such column: v.facebook_url` until 0010 is applied remotely).

## Backups (weekly, manual)

### Automated production snapshots

The scheduled job runs from main at 03:23 UTC daily when `PRODUCTION_BACKUPS_ENABLED=true`. A production release always takes an additional snapshot before migration or deployment. Scheduled runs cannot migrate or deploy. Check Actions for failures, token expiry or a missing daily snapshot. A schedule starts only after this workflow reaches main.

The runner checks the production binding, exports D1, tests an in-memory restore, compresses and encrypts with AES-256-GCM and wraps the random key with RSA-OAEP SHA-256. It checks the pinned public key and private repository identity, then reads the committed ciphertext back and compares bytes. Failure blocks release. The encrypted file limit is 50 MiB. Review storage growth and retention monthly. Deleting files does not purge Git history. No SQL or keys belong in Actions artifacts.

Download a trusted .vhenc file from the private Village-hub/villagehub-backups repository into ignored exports/. On the original Windows user profile run:

```powershell
Add-Type -AssemblyName System.Security
$key = Join-Path $env:LOCALAPPDATA 'VillageHub\\backup-recovery.dpapi'
[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($key), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)) | node scripts/snapshot.mjs exports/snapshot.vhenc exports/restored.sql
```

The command validates the digest and schema in memory before creating a new SQL file. Rehearse using disposable storage. Never import into live D1 without a reviewed recovery plan. Organisation owners can access the encrypted files. Escrow the recovery PEM separately in a restricted offline vault and test another custodian's recovery before retiring this Windows account. A copy of the DPAPI file alone is insufficient. Never upload the private key to GitHub.

### Manual fallback and UAT exports

```bash
npm run db:export:remote   # → exports/remote-dump.sql (schema + data, plain SQL)
```

- The command above is UAT only. For production create the ignored `exports/` directory and run `node scripts/production.mjs backup` with the production environment below. It writes a timestamped production dump.
- `exports/` is gitignored, so dumps never enter the repo. Copy them off-machine once real user emails exist (UAT testing onward); they are personal-data backups under UK GDPR like everything else in D1.
- For manual releases take a dump immediately **before** each uat → main release merge: it's the rollback reference for "what production looked like before this release".
- Verify each trusted export locally with `node scripts/verify-backup.mjs exports/production-<timestamp>.sql` using the actual file name and current Node 24. The check restores into memory, checks SQLite integrity, foreign keys, core tables, Tideswell and listing ownership, then prints a SHA-256 digest. It does not establish freshness or prove that every row was exported. Check the source account, database and export time separately.
- Keep the file and digest private. Store an encrypted copy off the development machine, then verify that copy against the original digest. Never attach a dump to a PR or Actions run. UAT exports reuse the same filename, so preserve a dated copy before the next export. Only encrypted production snapshots are uploaded automatically.

## UAT sign-off criteria (before merging uat → main)

**Sign-off completed 2026-12-13** — all nine smoke suites green against local dev server (auth 17, village 21, roles 27, listings 33, onboarding 38, phase5 85, account-delete 38, events 43, directory 19 — 0 failures); warm landing theme verified live on UAT (`/styles.css` + hero art + brand header). Release: **v0.2.0**. Prior sign-off 2026-12-11 (all six criteria met; release merge `uat` → `main` same day).

### v0.7.0 launch hardening candidate

For candidates with village Instagram links, apply `0013_village_instagram.sql` to the target database before deploying the Worker. Verify existing villages still load with the field blank. In UAT, save and clear a test profile URL as a village owner and check the signed-out page after each change. A Worker rollback can leave this additive column in place.

Record the commit, CI run, UAT deployment ID, migration state, tester and date for this candidate. Earlier sign-offs apply only to their own releases.

- [ ] Run the complete CI workflow on the integrated UAT commit. Check `/api/health` for version 0.7.0 and load a database-backed directory page.
- [ ] In isolated UAT, check sign-in, cooldown, session logout, Site Owner bootstrap, first-owner assignment and request approval. Review existing roles for unintended grants from earlier builds.
- [ ] On local village hosts, verify repeated visits leave an ownerless village unchanged. Test listing moderation, ownership succession, editor restrictions, events, RSS, ICS and account erasure.
- [ ] Confirm privacy and footer contact details, keyboard access and mobile layout. Test the monthly agenda at phone width and the grid on desktop with an organiser selected.
- [ ] On local village hosts, check missing village, group, event, calendar download and unknown paths return 404. Check a missing village links to the directory. Confirm malformed forms return 400, disallowed methods return 405 and an invalid UK event time is rejected.
- [ ] Check the production baseline against disposable SQLite. Rehearse restore using a separate scratch database. Keep real identities out of display-mode UAT.
- [ ] Record explicit UAT sign-off before any promotion. Production deployment requires a separate approval.


## Production account handover

- Confirm the production Cloudflare account ID and zone for `villagehub.uk`. Record the intended Site Owner and Tideswell owner privately. Use the production account for the new database. Verify its name and UUID in that account.
- Keep account tokens, recovery codes, passwords and mail keys out of chat, issues and Git. Supply the scoped deployment token in the dedicated local shell. Enter Worker secrets through the interactive prompts below.
- Confirm the controller and privacy decisions in Track B of `PREPROD_PLAN.md`. Check the contact inbox, approved content, backups and monitoring before opening traffic.

## Production delivery from main

Leave the repository variable `PRODUCTION_DEPLOY_ENABLED` unset until the following controls have been reviewed. The manual procedure remains available. Use one deployment path per release.

1. Protect `main` against direct pushes. Require the CI smoke check and a promotion from this repository's permanent `uat` branch. Use a merge commit to preserve the candidate revision.
2. Restrict the GitHub production environment to the main branch. Store PRODUCTION_CLOUDFLARE_API_TOKEN there with the verified PRODUCTION_DATABASE_ID, PRODUCTION_ACCOUNT_ID and UAT_ACCOUNT_ID variables. Store BACKUP_PUBLIC_KEY as an environment variable. Set the BACKUP_REPO_TOKEN environment secret to a fine-grained token with Contents read/write on the private backup repository alone.
3. Anyone may open the same-repository uat to main promotion. After UAT sign-off and explicit production approval, a Village-hub organisation owner merges it using a merge commit. That merge triggers deployment. The GitHub owner override applies only to the update restriction. It cannot skip PRs or required smoke checks.
   - From v0.16, GitHub enforces owner membership at merge time. Ruleset 30123060 restricts main updates and only OrganisationAdmin can bypass it via PR. Rule 30123046 requires a PR and merge commit. Rule 30123069 requires the GitHub Actions smoke check on both branches. Rule 30123062 requires an independent approval on uat with an owner-only PR exception. Writers still need repository write access.
   - The read-only workflow token cannot inspect private membership or the bypass list. The guard verifies the effective main update rule and its audited revision, the merger's numeric ID against the push actor and the triggering account on retries. If the ruleset changes, review its full bypass list and revision with owner access before updating the pin and tests. Never broaden the bypass to all repository admins. For a retry use the original merging account.
4. Set PRODUCTION_DEPLOY_ENABLED=true at repository level after setup. Push CI reruns the smoke suites. Production requires the current main SHA, matching merged PR, release owner, identical UAT tree and verified production binding. Manual and PR runs cannot deploy.
5. The job checks migration history, verifies the encrypted backup, applies outstanding migrations, verifies the ledger, deploys and probes the public site. Investigate failures before retrying. For retries verify the current main revision and backup evidence. If the release-owner check failed, rerunning the job cannot change who merged the PR. Review the next UAT change, verify its exact tree and renew sign-off. An organisation owner must merge a fresh promotion PR. Keep the failed merge in history and leave the guard enabled.
6. Record the Worker version and commit, verify real sign-in and publish the tag and release notes. Disable the deployment switch to pause future deployments. The separate schedule switch controls daily backups.

## Initial production setup and recovery

1. Buy `villagehub.uk` and add the zone to the production Cloudflare account (registrar nameservers → CF).
2. Verify both account IDs and create `village-hub-production-db` in the production account. Use a dedicated shell with `UAT_ACCOUNT_ID`, `CLOUDFLARE_ACCOUNT_ID` (production), `PRODUCTION_DATABASE_ID` and a production-only `CLOUDFLARE_API_TOKEN`. Compare the IDs with the dashboard. Run `node scripts/production.mjs check` for a local bundle check. It cannot verify remote ownership.
3. Plan apex routing to `village-hub-production` in the production dashboard. Keep public traffic disabled until the database, secrets and release have been checked. Villages need no wildcard route or DNS since v0.16.0.
4. Verify the Brevo domain. Use `node scripts/production.mjs secret NAME` for each of `SESSION_SECRET` (fresh random value), `SITE_OWNER_EMAILS`, `BREVO_API_KEY` and `MAIL_FROM` (verified sender). Wrangler prompts for values. Never supply a display-mode flag. Missing requirements return 503.
5. Run `node scripts/production.mjs migrate` and `node scripts/production.mjs seed` with the verified production configuration. The latter uses only `seed-production.sql`. Never run demo fixtures here. Check Tideswell, four categories and `approve_all` on a fresh database. Existing settings and data are preserved. Verify the intended owner and approved content before opening access.
6. Only with explicit production approval, run `node scripts/production.mjs deploy` from the signed-off main release. Verify both hosts, D1 content, real email, shared session and logout before announcement.

## Future improvement (backlog)

- Smoke suites target the local dev server only; a `SMOKE_BASE_URL` mode would let them run against deployed UAT once there's a reliable remote magic-link retrieval story (UAT display mode already shows links on-page; a tail-driven helper or Brevo test inbox once email exists).

### Launch verification and rollback

1. Record the approved commit, Worker version ID, route configuration, migration state and backup location privately. For the first launch, plan how to take the site offline if there is no previous production version.
2. Test DNS and TLS for the apex and Tideswell. Verify the health version and real directory content, feeds, calendar, sitemap, contact address and missing pages. Sign in by real email, check the session on both hosts and sign out across both. Keep destructive smoke fixtures off production.
3. If verification fails, pause public traffic and capture the failure. For later releases, restore the last approved compatible production Worker with production bindings after explicit approval. Preserve D1 and repeat the checks. Rehearse any data recovery on a separate scratch database before considering a live restore.
4. Enable monitoring for health and a database-backed page. Record a weekly backup owner and test the first export in scratch storage. Announce only after sign-off.

The v0.7.0 local rehearsal switched to v0.6.0 (80913be) and back on schema 0012. No migration is needed between those versions. This exercise covers Worker compatibility only. Live routing, secrets and provider recovery still need verification.

## Worker monitoring

### Transport and security contact

Before promotion, confirm valid certificates on the apex and village hosts. After approved deployment, check HTTP and HTTPS for both homepages and a static asset. Worker-handled production GET and HEAD requests redirect to HTTPS except for sign-in verification. The Worker refuses insecure verification requests and writes. Static assets can bypass the Worker. Review Cloudflare edge redirect coverage separately, including the effect of redirects on HTTP POST requests.

The initial HSTS lifetime is one day per host. Do not extend it to subdomains or preload while separate email service hosts need TLS review. To clear the policy, serve `max-age=0` over valid HTTPS. Check `/.well-known/security.txt` against SECURITY.md and renew before 30 November 2027.

Review Brevo branded image and tracking host certificates in Brevo before changing DNS proxy settings. Verify real mail links and images separately from website checks.

### Diagnostics

UAT enables live diagnostics with log persistence, automatic invocation logs and traces disabled. Production defaults to disabled. Set `PRODUCTION_OBSERVABILITY=live` only for an approved production deploy after the UAT privacy check. Omit it on a subsequent approved deploy to disable again.

1. Select the correct account and Worker. Compare request volume, errors and duration against the previous release in Metrics. Check D1 query latency separately. Time both `/api/health` and a directory search from the same client to distinguish network delays from database problems.
2. Use synthetic UAT traffic to check live output. Inspect metadata as well as messages for URL queries, cookies, addresses and bodies. If sensitive data appears, stop the session and keep production diagnostics disabled. Never export raw events or capture real sign-in traffic.
3. For `database_error` check the binding, migrations and D1 status. For `mail_delivery_failed` check Brevo delivery status and sender verification. For `worker_error` compare the deployment time and reproduce in UAT. Hand repeated failures to the Site Owner for rollback review.
4. Before beta, record the operator, UTC check time, environment and result. Test a notification to the monitored inbox and confirm receipt separately. Until then the Site Owner should check metrics manually after releases and daily during beta. No paid alerts or external log storage are configured. Check free usage before enabling additional features.

## UAT hostname

https://uat.villagehub.uk forwards to https://village-hub.askewholdings.workers.dev. The separate
`wrangler.uat-host.json` config is manual only. Merging does not create a DNS record.

The custom domain and exact route `uat.villagehub.uk/*` are live in the zone account. No wildcard route is needed. The manual dashboard deployment inlines the two UAT constants and omits the Node-only duplex option. The forwarding Worker rejects its own workers.dev address. Before redeploying, check for route changes against the manual config.

1. First verify the isolated UAT deployment and its county paths. Use only synthetic data.
   Anyone with access can sign in as any address in display mode. Keep the workers.dev
   endpoint in mind when setting access controls. The custom hostname alone cannot restrict it.
2. Obtain explicit approval for a DNS-zone change. Confirm the zone account, a free
   uat.villagehub.uk hostname, TLS, exact routing and the available Worker quota.
   Each request through this hostname adds a Worker invocation. Cross-account forwarding
   can share an upstream IP rate limit and affect nearest-first location results.
3. From the approved zone account, dry-run then deploy only the binding-free
   village-hub-uat-host Worker using npx wrangler deploy --config wrangler.uat-host.json
   (add --dry-run for rehearsal). Never add UAT bindings to the production Worker.
4. Check HTTPS, noindex, /api/health, /derbyshire/tideswell, feeds, a test sign-in and logout.
   Check the __Host-vh_uat cookie, no workers.dev jump, and unchanged apex behaviour.
   To roll back, remove the exact UAT route, detach the custom domain and remove only the dedicated forwarding Worker.
   Continue using the original workers.dev URL.
