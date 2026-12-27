# Village Hub

**Beta** · [Latest published release](https://github.com/Village-hub/villagehub/releases/latest) · [Live Worker version](https://villagehub.uk/api/health)

[v0.17.0](https://github.com/Village-hub/villagehub/releases/tag/v0.17.0) brings county browsing, facility filters, event shortcuts, simpler sharing and a help centre to [Tideswell](https://villagehub.uk/derbyshire/tideswell). See the [release checklist](docs/ROADMAP.md#v0170---mobile-usability-and-recovery). See the [first steps for village owners](docs/VILLAGE-OWNERS.md). Use synthetic data only on [UAT](https://uat.villagehub.uk/derbyshire/tideswell). See the [beta guide](docs/BETA.md).

[0.18.0 on UAT](docs/ROADMAP.md#v0180---community-management) adds village dashboards, listing reminders, directory logos and closure badges, reviewed meeting schedules, reversible cancellations and weekly email previews. See [owner instructions](docs/VILLAGE-OWNERS.md) and [deployment limits](docs/DEPLOYMENT.md#v0180-release-checks).

Village Hub is an open-source community directory. Anyone can browse [the villages](https://villagehub.uk/), read local news and events, and find businesses and groups. [Tideswell](https://villagehub.uk/?q=Tideswell) is the first village.

A Cloudflare Worker serves HTML from [routes](src/worker/routes/) and uses D1 for storage. Shared [libraries](src/worker/lib/) handle permissions, email and data access. Styles and optional browser behaviour live in [public](public/).

## Local development

Use Node 24 and a disposable local database. Fetch the latest UAT branch and create your own branch.

```sh
git fetch origin uat
git switch -c feature/my-change origin/uat
npm ci
```

If missing, create `.dev.vars` from [the example](.dev.vars.example). Set a random local `SESSION_SECRET` and use the test identities from [CI](.github/workflows/ci.yml) for `SITE_OWNER_EMAILS`. Leave `DISPLAY_MAGIC_LINKS`, `BREVO_API_KEY` and `RESEND_API_KEY` unset.

```sh
npm run db:migrate:local
npm run db:seed
npm run dev > dev-server.log 2>&1
```

Open [the directory](http://localhost:8787/) and [Tideswell](http://localhost:8787/derbyshire/tideswell). Local sign-in links appear in `dev-server.log`. Keep the log private.

## Contribute

Pick a [roadmap task](docs/ROADMAP.md), read [CONTRIBUTING](CONTRIBUTING.md) and run the [relevant checks](docs/TESTING.md). Develop on your branch and open a PR into `uat`. Only the permanent `uat` branch may merge into `main` after sign-off.

- [Project status](project.md) and [roles and permissions](docs/ROLES.md)
- [Deployment](docs/DEPLOYMENT.md), [decisions](docs/DECISIONS.md) and [portability](EXIT_PLAN.md)
- [Security reporting](SECURITY.md), [code of conduct](CODE_OF_CONDUCT.md) and [AGPL licence](LICENSE)
