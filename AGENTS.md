# Village Hub guidance for Codex and Claude Code

This is the single source of guidance for coding agents. `CLAUDE.md` imports it, so update this file and leave that one alone.

## Keep costs low

- Read only the files and documentation sections relevant to the task. Filter logs to the useful lines.
- Keep responses concise. Report what changed, what you verified and any remaining risks.
- Keep each PR focused. Avoid unrelated refactors and documentation edits.
- Preserve the £0/month infrastructure target. Flag potential recurring costs before introducing them.
- Follow existing Worker, server-rendered HTML and D1 patterns. Keep SQL in src/worker/lib/db.js and justify any new dependency.

## Changes and releases

- Branch from the latest uat and submit changes by PR to uat. Never push directly to uat or main.
- GitHub's default branch is uat, so new PRs target it. Check the base still reads uat before creating one. Only a signed-off promotion targets main.
- uat moves several times a day. Fetch and rebase onto `origin/uat` before pushing or asking for review. Rebuild a conflicted branch locally and rerun the checks. Avoid resolving conflicts in the GitHub web editor.
- Keep mechanical changes that touch many files, such as wording sweeps, in their own PR and merge them quickly. Regenerate them from the latest uat instead of resolving conflicts by hand.
- Use plain hyphens in new code, tests, seed data and docs, never em or en dashes (#156).
- Commit with the contributor's personal GitHub identity and private noreply address. Check the author email before pushing to this public repo.
- Run targeted local checks for the affected behaviour. Use the PR smoke suites for broader coverage and report any checks skipped. Run a full `node scripts/run-smoke.mjs` against a disposable copy, database and port, never against a server someone is using.
- Anyone can propose a PR into uat or a promotion from uat to main. All require passing smoke checks. Organisation owners can merge to uat independently. Other writers need an independent approval. Only Village-hub organisation owners can merge to main, after UAT sign-off and explicit production approval.
- Keep UAT and production Cloudflare accounts, D1 databases and secrets separate. Verify the target account and database before remote changes.

## Handover · 2 January 2027

- v0.23.0 is pending UAT sign-off on schema 0037. Check docs/ROADMAP.md and docs/DEPLOYMENT.md. Keep Recently viewed optional and private to the tab. Production remains on 0.22.0 and requires separate approval for promotion.

- v0.22.0 was signed off at 2d12759 and deployed at 208c7cc on schema 0037 on 1 January 2027. The maintainer will check real email sign-in. Keep UAT email disabled. Preserve the original search and match history. See docs/ROADMAP.md.
- v0.21.0 was signed off at cbc2c50 and deployed at e7e6728 on schema 0037 on 31 December 2026. Both 31 December and 1 January had multiple production revisions.

- v0.20.0 was signed off at 4ea8af0 on schema 0037 and approved for production on 30 December 2026. Keep saved plans, searches, mute choices and contributor thanks private. Future production releases require separate approval.
- v0.19.0 was signed off at 3ff25be on schema 0032. Follow docs/ROADMAP.md and docs/DEPLOYMENT.md. Keep GitHub badge requests private. Only Site Owners can approve badges, including their own. Record approvals and leave badges hidden until opted in. Badges grant no permissions. Keep contribution milestones private and first tasks optional. Production promotion was approved on 29 December 2026.
- Village Hub is an AGPL community directory. After v0.10.0, follow `docs/BETA.md` for Tideswell testing with friends and real business listings. Continue 0.x development during beta from v0.11.0. Defer v1.0.0 until after beta and explicit launch approval.
- v0.18.0 was signed off at 856a5ba on schema 0031. Use the annotated release tag on main for the production revision. Follow docs/DEPLOYMENT.md. Preserve both permanent branches, host-only sessions and the exact UAT route and custom domain. Production www redirects to the apex. Keep wildcard DNS and routing off. Use `/counties`, `/<county>` and `/<county>/<place>`. Cards show the linked village name, assigned county and published count. Keep descriptions on village pages. Share uses native sharing, then clipboard or manual copy. Never copy private claim contacts to the directory. See docs/VILLAGE-OWNERS.md for owner onboarding. Keep resident joins separate from management roles. Verify the migration ledger before deployment.
- v0.18.0 adds migrations 0028-0031. Event cancellation uses events.cancelled and calendar_sequence. Restore a detached date without changing its calendar UID. Use synthetic accounts. Never enable email delivery on UAT. Owner-confirmed details expire and do not verify identity. Logos and covers share storage guards. Review docs/DEPLOYMENT.md before promotion. Keep production digest delivery disabled until the operator checks pass.
- Read the dashboard in `project.md`, relevant phase in `docs/PHASES.md` and latest decisions in `docs/DECISIONS.md`, Tracks B/C in `docs/PREPROD_PLAN.md` and the matching section of `docs/DEPLOYMENT.md`. Some checkboxes, migration numbers and suite counts predate #41. Check current code, tags, migrations and CI before planning. Update the dashboard when completing a phase item.
- Already implemented through migration `0010` are directory search, village pages, listings and moderation, onboarding, roles, account deletion, group pages, posts, events, RSS/ICS, abuse controls, governance audit, privacy and discovery routes. Facebook settings and host validation already shipped.

## Next steps for Tideswell

1. **Prepare real content and ownership.** Keep `seed.sql` for local and isolated UAT fixtures. The production baseline in `seed-production.sql` uses `approve_all` and adds no sample content or owner. Review existing roles and settings separately. Visits grant no roles. A Site Owner can assign a signed-in account from the vacancies section of `/manage`. Confirm the intended owner before opening access.
2. **Confirm launch prerequisites.** Check the production account, D1 binding, apex routing, verified Brevo sender and DNS, ICO fee decision, monitoring and backup arrangements. The public enquiry address is `contact@villagehub.uk`. Verify the inbox and confirm controller details, lawful basis, retention and provider arrangements before launch.
3. **Rehearse the release.** Verify the exact commit on UAT and applied migrations. Check `/derbyshire/tideswell` on UAT. Exercise county paths locally and verify real email separately, host-only sign-in and logout, content, moderation, feeds, sitemap, robots, 404 and rate limits on the configured domain. `/api/health` reports Worker version only. Check a DB-backed page too.
4. **After launch**, revisit image uploads (client resize, server validation, storage adapter). Remaining Phase 8 work includes recurring meetings and badges. Include privacy and permission tests as each lands. Keep linked village profiles independently moderated. Refresh only when the actor owns both listings.

## Code map and invariants

- `src/worker/index.js` handles shared routes, origin checks, headers and errors and resolves village addresses (`/<county>/<place>`, or `/v/<slug>` until a village has a county) before dispatch. Routes inside a village see the rest of the path, and `lib/navigation.js` puts the prefix back on links. Keep `wrangler.jsonc` running the Worker first for `/`. `routes/directory.js` uses `public/styles.css` for the apex. App pages use `lib/html.js`. Preserve accessible HTML without JS, escape dynamic values and put optional behaviour in `public/app.js` under the script CSP.
- Village routes are split into `routes/village.js` (dispatcher via `handleVillageHost`, village home and listing pages), `routes/village-events.js` (calendar, events, ICS feeds and event management), `routes/village-content.js` (feed, RSS, `/submit`, group pages and feed posting) and `routes/village-shared.js` (session, publisher access and shared HTML/redirect helpers). Keep imports acyclic.
- v0.7.0 targets launch hardening from `uat` at `80913be`. No migration beyond `0012`. The production seed smoke test also exercises the Worker against disposable SQLite. See `docs/DEPLOYMENT.md` for launch and rollback checks.
- v0.6.0 requires `0012_profiles_and_registry.sql` before deployment. See `lib/profile.js` and `routes/registry.js`. Keep suspended villages out of discovery and check both village-host and management writes. Only Site Owners can restore them. Run `smoke:organisations` for profiles, calendars and suspension.
- v0.5.0 requires migration `0011_listing_management.sql` before deploying the Worker. See `routes/listings.js`. Keep claim contacts private. Displayed magic links cannot prove inbox access, so always queue those claims for review. Listing ownership grants no village role. Preserve the primary owner and co-owner set together.
- Under `src/worker/`, pair `routes/manage.js` (forms) with `routes/admin.js` (POST and redirect). Check permissions server-side via `lib/roles.js` and scope writes by village. Editors manage content. Village or Site Owners govern claims. Keep `lib/governance.js` audit events consistent with mutations.
- Maintain `listings.owner_user_id` as a member of `listing_owners` or NULL only for an empty set. Preserve last-owner guards and explicit atomic account erasure. Keep magic-link GET preview and POST consumption separate, and validate signed sessions against the live user ID.
- Use `lib/validate.js` for HTTP(S) and Facebook URLs at write and render time. Reuse the shared email and village slug checks there. Keep village address rules in `lib/village.js` and the county list in `lib/counties.js`. Session cookies are host-only. Keep UTC storage and Europe/London display in `lib/dates.js`. Keep both ICS outputs within 75 UTF-8 bytes per line.
- Use bound parameters through `lib/db.js`. Existing routes also contain SQL strings. Keep new SQL in the adapter. Use additive, numbered SQLite migrations (check the latest files before numbering, 0014 added village content). `schema.sql` is a summary. Follow `EXIT_PLAN.md` for portability, including `lib/mail.js`, and record any Cloudflare lock-in there and in the Decision Log.

## Local verification

- Use Node 24 and `npm ci` for a fresh checkout. Create `.dev.vars` from the example only if absent. Set a local `SESSION_SECRET` and use the smoke identities in `.github/workflows/ci.yml` for `SITE_OWNER_EMAILS`. Leave `DISPLAY_MAGIC_LINKS`, `BREVO_API_KEY` and `RESEND_API_KEY` unset for console mail.
- Use disposable local state. Suites can reset rows and edit local settings. Run `npm run db:migrate:local`, then `npm run db:seed`. Start `npm run dev > dev-server.log 2>&1` on port 8787. Check `http://localhost:8787/` and `http://localhost:8787/derbyshire/tideswell`. Auth tests read tokens from that log. Keep logs, secrets and dumps private.
- In another terminal run `npm run smoke:<name>` sequentially. Choose `directory`, `village`, `events`, `listings`, `phase5` (posts, groups, succession), `auth`, `roles`, `organisations` (listing management and claims), `onboarding`, `account-delete` or `security`. CI discovers `scripts/smoke-*.mjs` on Linux for PRs into `uat`. Run `node scripts/smoke-helpers.mjs`, `node scripts/smoke-production-config.mjs` and `node scripts/smoke-production-seed.mjs` without a server. For Windows D1 contention, rerun the affected suite alone and check CI.
- For schema work test fresh and upgraded databases, then run `npm run db:export` and `npm run exit:dry-run` on local data. Never point smoke tests at `dev:remote`. It uses real remote state while resets target local D1.

## Release checks

- Fetch before branching from `origin/uat`. Check the latest file in `migrations/` there before numbering a new one, and renumber after a rebase if the number was taken. Review CI and record sign-off for the candidate. Keep `package.json`, the lockfile root version and the internal `VERSION` in `src/worker/index.js` aligned at the next bump. Tag the approved main release and publish release notes per runbook.
- When a release is complete on UAT, update the status line in `README.md`, the handover and milestone table in `project.md`, the release checklist in `docs/ROADMAP.md`, the release checks in `docs/DEPLOYMENT.md`, the handover above and `docs/DECISIONS.md`. Add the user checks needed for sign-off to the roadmap.
- Both branches keep the UAT configuration. Production uses `node scripts/production.mjs` with explicit account and database IDs as documented in `docs/DEPLOYMENT.md`. A dry run checks bundling only. Verify targets independently and never deploy without explicit approval.
- UAT display mode lets anyone with access sign in as any address. Use isolated test data. Production needs a fresh `SESSION_SECRET`, `SITE_OWNER_EMAILS`, `BREVO_API_KEY` and verified `MAIL_FROM`. Remove `DISPLAY_MAGIC_LINKS` entirely. The production Worker refuses requests if it is present.
- Follow the weekly manual backup procedure. UAT `npm run db:export:remote` reuses `exports/remote-dump.sql`. Preserve dated, environment-specific copies securely and rehearse restores in scratch storage.
