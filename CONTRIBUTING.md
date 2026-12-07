# Contributing to Village Hub

Thanks for helping build a free, community-owned platform for villages. 🏡

## Ground rules

- **Cost-first:** prefer solutions that stay within Cloudflare's free tier ($0/month). If something costs money, say so in your PR and explain why.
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

- Secrets for local dev go in `.dev.vars` (gitignored). Never commit secrets.
- Database changes go through `schema.sql` + D1 migrations, not manual edits.

## Pull requests

- One checkbox / one concern per PR where practical.
- Describe what you changed and how you tested it.
- Update the Progress Dashboard in `project.md` if your PR completes a phase item.