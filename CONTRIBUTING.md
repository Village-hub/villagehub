# Contributing to Village Hub

Thanks for helping build a free, community-owned platform for villages. 🏡

## Ground rules

- **Cost-first:** prefer solutions that stay within Cloudflare's free tier ($0/month). If something costs money, say so in your PR and explain why.
- **Exit-safe:** keep CF-specific code behind adapters (`src/worker/lib/`). See [EXIT_PLAN.md](./EXIT_PLAN.md) — any new CF-only feature needs a Decision Log entry justifying lock-in before it ships.
- **Keep it simple:** server-rendered HTML from the Worker, minimal dependencies. A village committee volunteer should be able to read this codebase.
- **License:** by contributing you agree your contributions are licensed under AGPL-3.0-only, the project license.

## How to pick work

The roadmap lives in [project.md](./project.md). Every phase is a list of checkboxes:

1. Browse the phases and find something that interests you.
2. Open an issue saying which checkbox you'd like to tackle (so two people don't build the same thing).
3. Work on a branch, open a PR referencing the issue, and tick the box in your PR — the maintainer merges it into `project.md` along with the code.

## Local development

```bash
npm install
npm run dev      # wrangler dev — local Worker at http://localhost:8787
```

- Secrets for local dev go in `.dev.vars` (gitignored) — copy `.dev.vars.example` to start. Never commit secrets.
- Database changes go through versioned D1 migrations in `migrations/` (`npm run db:migrate:local`), never manual edits. `schema.sql` is a human-readable summary only.

## Branching & releases

- **`uat` is the integration branch.** Cut every feature/fix branch from `uat` and open PRs against it. It deploys to the existing Cloudflare account as a `*.workers.dev` UAT build for extensive testing.
- **`main` stays production-ready.** The only way code reaches `main` is a merge from `uat`, after the UAT sign-off criteria are met — see [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for the full runbook (UAT deploy, magic-link collection via `wrangler tail`, and the future production account/domain steps).
- Never open PRs directly against `main` and never branch feature work from it.

## Pull requests

- One checkbox / one concern per PR where practical.
- Describe what you changed and how you tested it.
- Update the Progress Dashboard in `project.md` if your PR completes a phase item.