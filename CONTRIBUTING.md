# Contributing to Village Hub

Thanks for helping build a free, community-owned platform for villages. 🏡

## Testing management changes

Use disposable local fixtures. Run `node scripts/smoke-village-beta.mjs` for date boundaries, then `npm run smoke:organisations` with the local Worker running for listing permissions, previews and pins. Management actions usually redirect to a page with a success or error message. Check the redirect destination and the saved state. A preview or invalid form may render directly without writing.

## Ground rules

- **Cost-first:** prefer solutions that stay within Cloudflare's free tier ($0/month). If something costs money, say so in your PR and explain why.
- **Exit-safe:** keep CF-specific code behind adapters (`src/worker/lib/`). See [EXIT_PLAN.md](./EXIT_PLAN.md) — any new CF-only feature needs a Decision Log entry justifying lock-in before it ships.
- **Keep it simple:** server-rendered HTML from the Worker, minimal dependencies. A village committee volunteer should be able to read this codebase.
- **License:** by contributing you agree your contributions are licensed under AGPL-3.0-only, the project license.

## How to pick work

After v0.10.0, use the [beta guide](docs/BETA.md) to turn feedback into reproducible issues for v0.11.0 and later 0.x releases. Keep personal details out of the public tracker.

Start with the [release checklist](docs/ROADMAP.md) and [phase backlog](docs/PHASES.md).

1. Browse the phases and find something that interests you.
2. Open an issue saying which checkbox you'd like to tackle (so two people don't build the same thing).
3. Work on a branch, open a PR referencing the issue, and tick the box in your PR — include evidence from the [testing guide](docs/TESTING.md).

## Local development

```bash
npm ci
# Create .dev.vars if missing and set a random local SESSION_SECRET.
npm run db:migrate:local
npm run db:seed   # disposable local fixtures only
npm run dev > dev-server.log 2>&1  # wrangler dev — local Worker at http://localhost:8787
```

- Secrets for local dev go in `.dev.vars` (gitignored) — copy `.dev.vars.example` to start. Never commit secrets.
- Database changes go through versioned D1 migrations in `migrations/` (`npm run db:migrate:local`), never manual edits. `schema.sql` is a human-readable summary only.

## Branching & releases

1. Start from the latest UAT branch. Run `git fetch origin`, then `git switch -c feature/my-change origin/uat`. If you use a fork, fetch the upstream repository and use `upstream/uat` instead.
2. Develop, test and commit on your own branch. Push that branch and open a PR with **base `uat`** and **compare your branch**.
3. Anyone can open a PR to `uat`. A Village-hub organisation owner can merge it without another approval. Other contributors with write access need approval from another contributor with write access. New commits dismiss stale approvals. Passing smoke checks are required for everyone.
4. Anyone can propose a promotion from this repository's permanent `uat` to `main`. Only Village-hub organisation owners can merge it, using a merge commit after UAT sign-off and production approval. This triggers production deployment. Never delete either branch or push directly. See the [release runbook](docs/DEPLOYMENT.md).

## Pull requests

- One checkbox / one concern per PR where practical.
- Describe what you changed and how you tested it.
- Update the Progress Dashboard in `project.md` if your PR completes a phase item.
