# Village Hub — Project Plan

**villagehub.uk** — an open source community hub where villages get their own page (e.g. `villagehub.uk/derbyshire/tideswell`) linking to Facebook groups, community groups, clubs, pubs and restaurants. Self-serve: businesses and groups manage their own listings through a management section; everyone else just sees the site.

**First village:** Tideswell (`villagehub.uk/derbyshire/tideswell`). New villages self-register. A signed-in request is created straight away unless a similar village exists. A **Site Owner** (see [roles](docs/ROLES.md)) reviews the rest.

## Contributor handover · 2 January 2027

The 0.23 candidate uses schema 0037. Follow the [candidate review](docs/ROADMAP.md#candidate-review) and [release checks](docs/DEPLOYMENT.md#v0230-release-checks). Record sign-off against the final UAT revision. Production remains on 0.22.0.

The maintainer signed off [UAT 2d12759](https://github.com/Village-hub/villagehub/actions/runs/53142844648) and approved [promotion #261](https://github.com/Village-hub/villagehub/pull/261) on 1 January 2027. [Production verification](https://github.com/Village-hub/villagehub/actions/runs/53161594462) passed for 208c7cc on schema 0037. The maintainer will check real email sign-in and logout.

The maintainer signed off [UAT cbc2c50](https://github.com/Village-hub/villagehub/actions/runs/52936687902) and approved [production promotion #252](https://github.com/Village-hub/villagehub/pull/252) on 31 December 2026. [Production verification](https://github.com/Village-hub/villagehub/actions/runs/52939108297) passed for e7e6728 on schema 0037. Compare the full UTC days separately by environment.

The maintainer signed off [UAT revision 4ea8af0](https://github.com/Village-hub/villagehub/actions/runs/52592311306) on 30 December 2026 for v0.20.0 on schema 0037 and approved production promotion. [Production PR #238](https://github.com/Village-hub/villagehub/pull/238) merged the same tree into main at 15cc8a7. [Production verification](https://github.com/Village-hub/villagehub/actions/runs/52719543700) passed on schema 0037.

The maintainer signed off [UAT revision 3ff25be](https://github.com/Village-hub/villagehub/actions/runs/52494621608) on 29 December 2026 for v0.19.0 on schema 0032 and approved production promotion. Follow the [beta checks](docs/BETA.md) for participant feedback.

### Start here

1. Read [CONTRIBUTING.md](./CONTRIBUTING.md). Fetch origin, branch from `origin/uat` and open a focused PR into `uat`. Keep the UAT branch permanent. Only promote to `main` by PR after sign-off. Production deployment needs separate explicit approval.
2. Follow the [local setup](README.md#local-development) and [testing guide](docs/TESTING.md).
3. [Cloudflare UAT](https://uat.villagehub.uk/) serves [Tideswell](https://uat.villagehub.uk/derbyshire/tideswell) at its new county path. UAT displays sign-in links to anyone, so use synthetic data only. No production credentials are needed to contribute.

See the [v0.22.0 checklist](docs/ROADMAP.md#v0220---resident-controls-and-recovery) and [release checks](docs/DEPLOYMENT.md#v0220-release-checks). Live weekly digests remain off.

### Next releases

Follow the [release checklist](docs/ROADMAP.md). The beta includes [read-only beta checks](docs/BETA.md), gated production delivery, review alerts, atomic handover, owner invitations and HTTPS safeguards. The [v0.12.0 workflow](https://github.com/Village-hub/villagehub/actions/runs/50263303029) verified automatic production backup and deployment. The public contact is `contact@villagehub.uk`. Personal replies come from the monitored Proton inbox.

| Milestone | Priorities |
|---|---|
| v0.9.0 | Released. Village search and filters, public profiles, welcome text and resources, social links, owner shortcuts and contributor guides. |
| v0.10.0 | Released with privacy checks, CI reporting, deployment safeguards, monitoring, contact arrangements and documentation. |
| v0.11.0–v0.12.0 | Released during the [Tideswell beta](docs/BETA.md). Includes linked listings, feeds, recurring events, owner tools, pins and village discovery. |
| v0.13.0 | Resident membership, home village, personalised updates, favourites and saved events. Wider directory and one moderated cover per business or group. |
| [v0.14.0](docs/ROADMAP.md#v0140--easier-business-and-group-management) | Clear navigation between villages, public pages and management. Easier page and cover editing, optional facilities and features, business availability options (regular hours, Call anytime or No fixed hours), recurring group meetings and usability testing with older residents. Display names and retrospective village review remain planned. |
| [v0.15.0](docs/ROADMAP.md#v0150--resident-reviews-and-contributions) | Released via #162 on 21 December 2026 on schema 0026. Includes reviews, contributions, saved items, accessible navigation, sign-in returns, form recovery, D1 pagination, bounded calendars and 640 × 360 covers. [UAT CPU tests](docs/PERFORMANCE.md) are paused after #154. First requests and uploads still need headroom. #155 moves moderation navigation to Manage and simplifies sharing. Optional GitHub verification remains open. #156 replaces long dashes with plain hyphens. #157 is the final code change on schema 0026: postcode search, nearer villages first, Find My Village, an account menu with display names, and automatic creation of new villages unless a similar one exists. #158 adds shared guidance for Codex and Claude Code in `AGENTS.md` and `CLAUDE.md`. |
| [v0.16.0](docs/ROADMAP.md#v0160---county-paths-for-villages) | Released via #174 on 23 December at `d46b502`. #163 protects promotions. #164-166 update listings, Manage and announcements. #167 adds a county to villages and requests on schema 0027. #168-169 serve villages at one address, `villagehub.uk/<county>/<village>`, with host-only sessions and no redirect from the retired subdomains. #170 adds the UAT hostname, #171 adds county editing in Village admin and #172 preserves absolute canonical links. County browsing follows in 0.17. A sitemap split remains open. |
| [v0.19.0](docs/ROADMAP.md#v0190---accessibility-and-usability) | Signed off at 3ff25be on schema 0032. #213-225 cover accessibility, recovery, browsing, saved items, GitHub badges, private milestones and published suggestions. My villages offers a dismissible first task. |
| [v0.20.0](docs/ROADMAP.md#v0200---local-discovery-and-participation) | Signed off at 4ea8af0. #228 adds private saved event updates (0033). My weekend combines joined villages, clash warnings and calendar downloads. Saved items includes favourite updates with private mute controls (0034) and saved directory searches across villages (0035). Village Owners can set optional monthly directory goals with progress above the feed (0036). Site Owners may approve their own GitHub badges. Ways to help lists dated volunteer requests from published groups (0037). |
| [v0.21.0](docs/ROADMAP.md#v0210---beta-follow-up) | Released at e7e6728. D1 read reductions and reporting, sharing beside Join village, weekend filters, GitHub counts and clearer resident Help. |
| [v0.22.0](docs/ROADMAP.md#v0220---resident-controls-and-recovery) | Live at 208c7cc. Saved search and village leave confirmations, private sign-in return tests and [D1 comparisons](docs/PERFORMANCE.md#29-and-31-december-2026-usage). |
| [v0.23.0](docs/ROADMAP.md#v0230---easier-browsing-and-accessible-saved-items) | Candidate awaiting UAT checks. Saved items navigation, private search previews, undo, recently viewed pages, event shortcuts, listing cards and a printable village guide. |
| [v0.24.0](docs/ROADMAP.md#v0240---personalisation-and-sharing) | Planned. Accessibility preferences, home screen access, public event plans and personalisation trials based on beta feedback. |
| [v0.18.0](docs/ROADMAP.md#v0180---community-management) | Signed off at `856a5ba` on schema 0031 (#197-209). Dashboard, onboarding, review queues, post previews, edited listings, owner confirmations, closures, logos, meeting gap checks, reversible cancellations, dashboard shortcuts, renewal reminders and optional email previews. Production delivery of digests defaults off. |
| [v0.17.0](docs/ROADMAP.md#v0170---mobile-usability-and-recovery) | Signed off at `f3e272e` on schema 0027 (#175-194). Mobile search, removable filters, registration recovery, event deletion review, sharing and saved items. Adds a county index, compact village cards, facility filters, public directory contacts, date shortcuts, social previews, breadcrumbs, recent listings, correction emails, next opening times, village sharing, a listing checklist and [owner guidance](docs/VILLAGE-OWNERS.md). |
| v1.0.0 | Deferred until beta ends, launch blockers are resolved and the maintainer explicitly approves the formal launch. |

**Later backlog** · [Optional Facebook Page feeds](docs/ROADMAP.md#facebook-page-feeds---backlog-only) need a permissions and privacy review. Consider images for posts and events and a separate village forum only after agreeing moderation responsibilities. Resident posting stays outside the announcement feeds.

**Maintainability** · `routes/village.js` is split into focused modules ([PR #124](https://github.com/Village-hub/villagehub/pull/124)). Follow-up items for consolidating route-level SQL into `lib/db.js` and reviewing cover-read caching during beta are tracked in [Codebase maintainability](docs/ROADMAP.md#codebase-maintainability).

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
| Images | [Beta listing covers](docs/IMAGES.md) on schema 0021. | Private R2 Standard with cumulative app limits. Account overages are billable. | $0 target |
| Email | Local console mail, isolated UAT display links, production Brevo transactional email from `hello@villagehub.uk` | Monitor provider quota | $0 |
| Analytics | Optional, deferred | Review before enabling | $0 |
| Domain | `villagehub.uk` (~£10/year) | The only fixed expense | ~£10/yr |

## Progress Dashboard

| Phase | Status | Last updated |
|---|---|---|
| 0 — Repo & tooling foundation | ✅ Done | 2026-12-07 |
| 1 — Domain & landing page | ✅ Live on the apex with county paths and a www redirect | 2026-12-23 |
| 2 — Data core (D1 schema) | ✅ Done | 2026-12-07 |
| 3 — Auth & identity | ✅ Production email and first Site Owner sign-in verified | 2026-12-16 |
| 4 — Public village pages | Live with inline calendar and listing pages. Carousel deferred. | 2026-12-16 |
| 5 — Self-serve management | Listing review and claims live. Organisation finder in UAT. Uploads deferred. | 2026-12-16 |
| 6 — Onboarding & growth (+ RSS/ICS feeds, privacy) | 🟡 In progress | 2026-12-15 |
| 7 — Polish & launch | v0.10.0 live for Tideswell. Formal v1.0.0 launch and announcement still pending. | 2026-12-16 |
| 8 — Growth | Profiles, hours, event organisers, registry, public listings and claim review live. Village search is live. | 2026-12-16 |

Status legend: ⬜ not started · 🟡 in progress · ✅ done
