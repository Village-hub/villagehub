# Local testing

Follow [local setup](../README.md#local-development) first. Run one suite at a time in a second terminal. Suites reset local data and may change village settings. Never point them at a remote Worker. Authentication checks read the private local server log.

| Area | Command |
| --- | --- |
| Homepage and search | `npm run smoke:directory` |
| Village pages and calendar | `npm run smoke:village` |
| Suggestions and moderation | `npm run smoke:listings` |
| Profiles, claims and ownership | `npm run smoke:organisations` |
| Feed, groups and succession | `npm run smoke:phase5` |
| Event management and feeds | `npm run smoke:events` |
| Sign-in and sessions | `npm run smoke:auth` |
| Permissions and village approvals | `npm run smoke:roles` |
| Village requests and preferences | `npm run smoke:onboarding` |
| Account erasure | `npm run smoke:account-delete` |
| Security controls | `npm run smoke:security` |

These checks run without a server.

```sh
node scripts/smoke-helpers.mjs
node scripts/smoke-handover.mjs
node scripts/smoke-beta.mjs
node scripts/smoke-backup.mjs
node scripts/smoke-docs.mjs
node scripts/smoke-images.mjs
node scripts/smoke-location.mjs
node scripts/smoke-reporting.mjs
node scripts/smoke-uat-deploy.mjs
node scripts/smoke-production-config.mjs
node scripts/smoke-claim-notices.mjs
node scripts/smoke-production-seed.mjs
```

The beta smoke suite uses simulated responses. The [live beta checks](BETA.md) are separate. Stage new documentation and linked files before running the docs check. It checks tracked relative paths and npm commands. Review external links and heading anchors manually.

For migrations, test both a fresh install and an upgrade with existing fixtures. Run `npm run db:export` followed by `npm run exit:dry-run` to verify SQLite portability. Keep exports private.

[CI](../.github/workflows/ci.yml) discovers smoke scripts on PRs into `uat` and promotion PRs from this repository's `uat` into `main`. Run `node scripts/run-smoke.mjs` with the local server running to reproduce the sequential checks. A failure or setup skip makes the aggregate result fail. A failed server start still allows standalone checks to run. Register new server-independent suites in the runner's standalone set.

The Actions summary includes suite names, failure counts and available source locations. Run a failing suite individually on local fixtures for detail. Keep raw test output and server logs private. Check village hosts locally because the UAT workers.dev address only covers path routes.
