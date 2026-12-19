# Village Hub — Project Plan

**villagehub.uk** — an open source community hub where villages get their own subdomain page (e.g. `tideswell.villagehub.uk`) linking to Facebook groups, community groups, clubs, pubs and restaurants. Self-serve: businesses and groups manage their own listings through a management section; everyone else just sees the site.

**First village:** Tideswell (`tideswell.villagehub.uk`). New villages self-register and are approved by a **Site Owner** (see [roles](docs/ROLES.md)) before a subdomain is created.

## Contributor handover · 17 December 2026

[Production v0.12.0](https://github.com/Village-hub/villagehub/releases/tag/v0.12.0) is live in beta on schema 0019. The [v0.13.0 candidate](docs/ROADMAP.md#v0130--resident-membership-and-village-layout) needs migration 0020 before deployment. It adds voluntary joins, a home village, private saves and a personalised homepage. Pair it with [the wider directory](https://github.com/Village-hub/villagehub/pull/116) for UAT.

### Start here

1. Read [CONTRIBUTING.md](./CONTRIBUTING.md). Fetch origin, branch from `origin/uat` and open a focused PR into `uat`. Keep the UAT branch permanent. Only promote to `main` by PR after sign-off. Production deployment needs separate explicit approval.
2. Follow the [local setup](README.md#local-development) and [testing guide](docs/TESTING.md).
3. [Cloudflare UAT](https://village-hub.askewholdings.workers.dev/) supports [Tideswell previews](https://village-hub.askewholdings.workers.dev/tideswell) after #106. Use local village hosts for subdomain checks. UAT displays sign-in links to anyone, so use synthetic data only. No production credentials are needed to contribute.

### Next releases

Follow the [release checklist](docs/ROADMAP.md). The beta includes [read-only beta checks](docs/BETA.md), gated production delivery, review alerts, atomic handover, owner invitations and HTTPS safeguards. The [v0.12.0 workflow](https://github.com/Village-hub/villagehub/actions/runs/50263303029) verified automatic production backup and deployment. The public contact is `contact@villagehub.uk`. Personal replies come from the monitored Proton inbox.

| Milestone | Priorities |
|---|---|
| v0.9.0 | Released. Village search and filters, public profiles, welcome text and resources, social links, owner shortcuts and contributor guides. |
| v0.10.0 | Released with privacy checks, CI reporting, deployment safeguards, monitoring, contact arrangements and documentation. |
| v0.11.0–v0.12.0 | Released during the [Tideswell beta](docs/BETA.md). Includes linked listings, feeds, recurring events, owner tools, pins and village discovery. |
| v0.13.0 | Resident membership, home village, personalised updates, favourites and saved events. Wider business and group directory below the feed and calendar. |
| [v0.14.0](docs/ROADMAP.md#v0140--listing-covers-and-new-village-review) | Account display names, one business or group cover image and automatic village approval with retrospective Site Owner review. Local editor work during v0.13 testing. |
| v1.0.0 | Deferred until beta ends, launch blockers are resolved and the maintainer explicitly approves the formal launch. |

**Later backlog** · Explore images for posts and events and a separate village forum only after agreeing moderation responsibilities. Resident posting stays outside the announcement feeds.

**Maintainability** · `routes/village.js` is split into focused modules ([PR #124](https://github.com/Village-hub/villagehub/pull/124)). Follow-up items for consolidating route-level SQL into `lib/db.js` and reviewing cover-read caching before production rollout are tracked in [Codebase maintainability](docs/ROADMAP.md#codebase-maintainability).

- **Contributor workflow (v0.9.0)** — use the [PR checklist](.github/pull_request_template.md), [community standards](CODE_OF_CONDUCT.md) and [private security reporting guide](SECURITY.md). Choose a bug or feature template for public issues.

- **First contribution** - Check the [open PRs](https://github.com/Village-hub/villagehub/pulls) before picking a task. Coordinate work through the release checklist.
- **Owner workflows** — `/manage` → Manage listings → select village → Add a business or group publishes an unclaimed listing. A signed-in suggestion through `/submit` assigns the submitter ownership unless they choose to leave it unclaimed. Village owners can publish welcome text, resources and social links. Keep contact emails private.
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
| Images | [UAT-only cover pilot](docs/IMAGES.md) on schema 0021. Production uses static assets. | Private R2 Standard with cumulative app limits. Account overages are billable. | $0 target |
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
| 5 — Self-serve management | Listing review and claims live. Organisation finder in UAT. Uploads deferred. | 2026-12-16 |
| 6 — Onboarding & growth (+ RSS/ICS feeds, privacy) | 🟡 In progress | 2026-12-15 |
| 7 — Polish & launch | v0.10.0 live for Tideswell. Formal v1.0.0 launch and announcement still pending. | 2026-12-16 |
| 8 — Growth | Profiles, hours, event organisers, registry, public listings and claim review live. Village search is live. | 2026-12-16 |

Status legend: ⬜ not started · 🟡 in progress · ✅ done
