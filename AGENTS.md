# Village Hub guidance for Codex

## Keep costs low

- Read only the files and documentation sections relevant to the task. Filter logs to the useful lines.
- Keep responses concise. Report what changed, what you verified and any remaining risks.
- Keep each PR focused. Avoid unrelated refactors and documentation edits.
- Preserve the £0/month infrastructure target. Flag potential recurring costs before introducing them.
- Follow existing Worker, server-rendered HTML and D1 patterns. Keep SQL in src/worker/lib/db.js and justify any new dependency.

## Changes and releases

- Branch from the latest uat and submit changes by PR to uat. Never push directly to uat or main.
- Run targeted local checks for the affected behaviour. Use the PR smoke suites for broader coverage and report any checks skipped.
- Promote uat to main by PR only after UAT sign-off. Production deployment requires explicit approval.
- Keep UAT and production Cloudflare accounts, D1 databases and secrets separate. Verify the target account and database before remote changes.

## Handover · 15 December 2026

- Village Hub is an AGPL community directory. Tideswell is the first village. Prioritise a safe public launch before expanding Phase 8.
- PR #41 promoted `uat` (b963afc) to `main` (c5944f9, tagged `v0.3.0`). Both trees matched at review. The tag records a code release. Live deployment, remote migrations and launch sign-off need separate verification. Reserve `v1.0.0` for public launch.
- Read the relevant phase and latest decisions in `project.md`, Tracks B/C in `docs/PREPROD_PLAN.md` and the matching section of `docs/DEPLOYMENT.md`. Some checkboxes, migration numbers and suite counts predate #41. Check current code, tags, migrations and CI before planning. Update the dashboard when completing a phase item.
- Already implemented through migration `0010` are directory search, village pages, listings and moderation, onboarding, roles, account deletion, group pages, posts, events, RSS/ICS, abuse controls, governance audit, privacy and discovery routes. Facebook settings and host validation already shipped.

## Next steps for Tideswell

1. **Prepare real content and ownership first.** `seed.sql` contains invented public listings, events, posts and group contacts. Keep demo data out of production. Rehearse approved content in UAT, check existing rows explicitly (guarded inserts skip matches) and preserve smoke fixtures separately if titles change. The seed leaves Tideswell in `auto` with no owner. The first signed-in visitor to that village can become owner via `ensureAutoOwner`. Establish and verify the intended Village Owner and moderation level before public access. Site Owner bootstrap is separate.
2. **Confirm launch prerequisites.** Check the production account, D1 binding, apex and wildcard routing, verified Brevo sender and DNS, ICO fee decision, monitoring and backup arrangements. Supply a working contact route for `/privacy` (it points to missing start-page details). Check the notice against retained attribution, governance and rate-limit data.
3. **Rehearse the release.** Verify the exact commit on UAT and applied migrations. `workers.dev` covers path routes only. Exercise village hosts locally and verify real email, shared sign-in/logout across hosts, content, moderation, feeds, sitemap, robots, 404 and rate limits on the configured domain. `/api/health` reports Worker version only. Check a DB-backed page too.
4. **After launch**, revisit image uploads (client resize, server validation, storage adapter). Phase 8 proposes unclaimed organisations, verified contact claims and approval fallback, hours, links, event organisers, village suspension and badges. Include privacy and permission tests as each lands. Keep cross-village normalisation deferred until duplication warrants it.

## Code map and invariants

- `src/worker/index.js` handles shared routes, origin checks, headers and errors before hostname dispatch. Keep `wrangler.jsonc` running the Worker first for `/`. `routes/directory.js` uses `public/styles.css` for the apex. App pages use `lib/html.js`. Preserve accessible HTML without JS, escape dynamic values and put optional behaviour in `public/app.js` under the script CSP.
- Under `src/worker/`, pair `routes/manage.js` (forms) with `routes/admin.js` (POST and redirect). Check permissions server-side via `lib/roles.js` and scope writes by village. Editors manage content. Village or Site Owners govern claims. Keep `lib/governance.js` audit events consistent with mutations.
- Maintain `listings.owner_user_id` as a member of `listing_owners` or NULL only for an empty set. Preserve last-owner guards and explicit atomic account erasure. Keep magic-link GET preview and POST consumption separate, and validate signed sessions against the live user ID.
- Use `lib/validate.js` for HTTP(S) and Facebook URLs at write and render time. Email and slug checks remain duplicated across routes. Keep hostname and cookie rules in `lib/village.js`, UTC storage and Europe/London display in `lib/dates.js`. Known follow-up in `lib/ics.js` involves folding by UTF-8 octets, with tests for multibyte titles.
- Use bound parameters through `lib/db.js`. Existing routes also contain SQL strings. Keep new SQL in the adapter. Use additive, numbered SQLite migrations (next available at review was `0011`). `schema.sql` is a summary. Follow `EXIT_PLAN.md` for portability, including `lib/mail.js`, and record any Cloudflare lock-in there and in the Decision Log.

## Local verification

- Use Node 24 and `npm ci` for a fresh checkout. Create `.dev.vars` from the example only if absent. Set a local `SESSION_SECRET` and use the smoke identities in `.github/workflows/ci.yml` for `SITE_OWNER_EMAILS`. Leave `DISPLAY_MAGIC_LINKS`, `BREVO_API_KEY` and `RESEND_API_KEY` unset for console mail.
- Use disposable local state. Suites can reset rows and edit local settings. Run `npm run db:migrate:local`, then `npm run db:seed`. Start `npm run dev > dev-server.log 2>&1` on port 8787. Check `http://localhost:8787/` and `http://tideswell.localhost:8787/`. Auth tests read tokens from that log. Keep logs, secrets and dumps private.
- In another terminal run `npm run smoke:<name>` sequentially. Choose `directory`, `village`, `events`, `listings`, `phase5` (posts, groups, succession), `auth`, `roles`, `onboarding`, `account-delete` or `security`. CI discovers `scripts/smoke-*.mjs` on Linux for PRs into `uat`. For Windows D1 contention, rerun the affected suite alone and check CI.
- For schema work test fresh and upgraded databases, then run `npm run db:export` and `npm run exit:dry-run` on local data. Never point smoke tests at `dev:remote`. It uses real remote state while resets target local D1.

## Release checks

- Fetch before branching from `origin/uat`. Review CI and record sign-off for the candidate. Keep `package.json`, the lockfile root version (still 0.1.0 at review) and the internal `VERSION` in `src/worker/index.js` aligned at the next bump. Tag the approved main release and publish release notes per runbook.
- Both reviewed branches carry the UAT database ID. Resolve the production binding through the approved release process before deploying. Do not follow the old main-only config PR suggestion without resolving the conflict with the UAT-only promotion rule.
- UAT display mode lets anyone with access sign in as any address. Use isolated test data. Production needs a fresh `SESSION_SECRET`, `SITE_OWNER_EMAILS`, `BREVO_API_KEY` and verified `MAIL_FROM`. Remove `DISPLAY_MAGIC_LINKS` entirely (even the string `false` enables it).
- Follow the weekly manual backup procedure. `npm run db:export:remote` reuses `exports/remote-dump.sql`. Preserve dated, environment-specific copies securely and rehearse restores in scratch storage.
