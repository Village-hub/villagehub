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
node scripts/smoke-production-config.mjs
node scripts/smoke-production-seed.mjs
```

For migrations, test both a fresh install and an upgrade with existing fixtures. Run `npm run db:export` followed by `npm run exit:dry-run` to verify SQLite portability. Keep exports private.

[CI](../.github/workflows/ci.yml) discovers smoke scripts on PRs into `uat`. Report failures and skipped checks in the PR. Check village hosts locally because the UAT workers.dev address only covers path routes.
