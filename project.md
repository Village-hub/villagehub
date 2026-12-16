# Village Hub — Project Plan

**villagehub.uk** — an open source community hub where villages get their own subdomain page (e.g. `tideswell.villagehub.uk`) linking to Facebook groups, community groups, clubs, pubs and restaurants. Self-serve: businesses and groups manage their own listings through a management section; everyone else just sees the site.

**First village:** Tideswell (`tideswell.villagehub.uk`). New villages self-register and are approved by a **Site Owner** (see [roles](docs/ROLES.md)) before a subdomain is created.

## Contributor handover · 16 December 2026

[Production v0.8.0](https://github.com/Village-hub/villagehub/releases/tag/v0.8.0) is live at [Village Hub](https://villagehub.uk/) and [Tideswell](https://tideswell.villagehub.uk/). PR #61 promoted UAT `fd24d58` to main `283d9c6`. Both trees use D1 through migration `0012`. The release required no data changes.

### Start here

1. Read [CONTRIBUTING.md](./CONTRIBUTING.md). Fetch origin, branch from `origin/uat` and open a focused PR into `uat`. Keep the UAT branch permanent. Only promote to `main` by PR after sign-off. Production deployment needs separate explicit approval.
2. Follow the [local setup](README.md#local-development) and [testing guide](docs/TESTING.md).
3. [Cloudflare UAT](https://village-hub.askewholdings.workers.dev/) supports path routes only. Use local village hosts for subdomain checks. UAT displays sign-in links to anyone, so use synthetic data only. No production credentials are needed to contribute.

### Next releases

Track delivery in the [v0.9.0 and v0.10.0 checklist](./docs/ROADMAP.md). v0.9.0 is in development. PRs #64–#67 merged into `uat` at `29b633b` with contributor templates, listing form feedback, sign-in destinations and homepage search and artwork improvements. The next directory changes move schedules and websites onto public profiles and add search and filters to village pages. Production remains on v0.8.0.

| Milestone | Priorities |
|---|---|
| v0.9.0 | Fix listing edits and claim status first. Improve sign-in, browsing, profiles, social links and homepage performance. Shorten contributor docs and add community files. |
| v0.10.0 | Complete the documentation audit, domain email switch, monitoring, CI reporting, automated deployments and launch rehearsal. |
| v1.0.0 | Obtain final sign-off, announce Tideswell and invite more villages. |

- **Contributor workflow (v0.9.0)** — use the [PR checklist](.github/pull_request_template.md), [community standards](CODE_OF_CONDUCT.md) and [private security reporting guide](SECURITY.md). Choose a bug or feature template for public issues.

- **First contribution** - Check the [open PRs](https://github.com/Village-hub/villagehub/pulls) before picking a task. Directory filters (#68) and social links (#69) are under review.
- **Owner workflows** — `/manage` → Manage listings → select village → Add a business or group publishes an unclaimed listing. A signed-in suggestion through `/submit` assigns the submitter ownership unless they choose to leave it unclaimed. The village settings accept a Facebook group or page URL. Keep contact emails private.
- **Before formal launch** — verify shared sign-in and logout across both live hosts, review real content, confirm privacy and ICO decisions, and record monitoring and backup ownership. Follow [the release runbook](./docs/DEPLOYMENT.md) and [preproduction plan](./docs/PREPROD_PLAN.md). Never seed production with local fixtures.
- Update this handover, release checklist, affected phase checkboxes and Decision Log with each milestone. Keep UAT-only work distinct from released features.

---

## Guiding Principles

1. **Cost-first — $0/month target until the project earns.** Every phase notes its cost impact. Anything that breaks $0 requires an explicit entry in the Decision Log justifying it.
2. **Open source (AGPL-3.0).** The repo is public on GitHub so community members can contribute. Phases below are written as tickable checkboxes — claim one by opening a PR that ticks it. See [CONTRIBUTING.md](./CONTRIBUTING.md).
3. **Community-owned.** AGPL means no one can take the platform proprietary by hosting a modified copy without open-sourcing it. Villages own their content; the platform stays free at the point of use.
4. **No framework bloat.** Server-rendered HTML from a single Worker keeps CPU, cost and contributor onboarding minimal.

## Reference

[Roles & permissions](docs/ROLES.md) | [Detailed phase checklist](docs/PHASES.md) | [Decision Log](docs/DECISIONS.md) | [Testing guide](docs/TESTING.md)

## Stack (all Cloudflare free tier)

| Concern | Choice | Free-tier headroom | Cost impact |
|---|---|---|---|
| Hosting/compute | Cloudflare Workers | 100k requests/day | $0 |
| Database | D1 (SQLite) | 5 GB storage, 5M reads/day | $0 |
| Images | Static assets today. Uploads and R2 storage are deferred. | No upload service required | $0 |
| Email | Local console mail, isolated UAT display links, production Brevo transactional email from `hello@villagehub.uk` | Monitor provider quota | $0 |
| Analytics | Optional, deferred | Review before enabling | $0 |
| Domain | `villagehub.uk` (~£10/year) | The only fixed expense | ~£10/yr |

## Progress Dashboard

| Phase | Status | Last updated |
|---|---|---|
| 0 — Repo & tooling foundation | ✅ Done | 2026-12-07 |
| 1 — Domain & landing page | ✅ Live on the apex and wildcard village hosts | 2026-12-16 |
| 2 — Data core (D1 schema) | ✅ Done | 2026-12-07 |
| 3 — Auth & identity | ✅ Production email and first Site Owner sign-in verified | 2026-12-16 |
| 4 — Public village pages | Live with inline calendar and listing pages. Carousel deferred. | 2026-12-16 |
| 5 — Self-serve management | Listing review and claims live. Uploads and dedicated onboarding remain open. | 2026-12-16 |
| 6 — Onboarding & growth (+ RSS/ICS feeds, privacy) | 🟡 In progress | 2026-12-15 |
| 7 — Polish & launch | v0.8.0 live for Tideswell. Formal v1.0.0 launch and announcement still pending. | 2026-12-16 |
| 8 — Growth | Profiles, hours, event organisers, registry, public listings and claim review live. Search within villages remains open. | 2026-12-16 |

Status legend: ⬜ not started · 🟡 in progress · ✅ done
