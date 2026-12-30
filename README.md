# Village Hub

**Beta** · [Latest published release](https://github.com/Village-hub/villagehub/releases/latest) · [Live Worker version](https://villagehub.uk/api/health)

[v0.20.0](docs/ROADMAP.md#v0200---local-discovery-and-participation) was signed off on UAT at 4ea8af0. [0.21 beta follow-up](docs/ROADMAP.md#v0210---beta-follow-up) starts with clearer help and privacy information. Residents can plan a weekend, track saved events, follow favourites and save searches. Village challenges and volunteering give residents ways to help. Use synthetic data only on [UAT](https://uat.villagehub.uk/derbyshire/tideswell). Production weekly emails stay disabled pending operator checks. See the [beta guide](docs/BETA.md), [owner instructions](docs/VILLAGE-OWNERS.md) and [release checks](docs/DEPLOYMENT.md#v0200-release-checks).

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
