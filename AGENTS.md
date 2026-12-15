# Village Hub guidance for Codex

## Keep costs low

- Read only the files and documentation sections relevant to the task. Filter logs to the useful lines.
- Keep responses concise. Report what changed, what you verified and any remaining risks.
- Keep each PR focused. Avoid unrelated refactors and documentation edits.
- Preserve the £0/month infrastructure target. Flag potential recurring costs before introducing them.
- Follow existing Worker, server-rendered HTML and D1 patterns. Keep SQL in src/worker/lib/db.js and justify any new dependency.

## Changes and releases

- Branch from the latest uat and submit changes by PR to uat. Never push directly to uat or main.
- Run targeted local checks for the affected behaviour. Use the PR smoke suites for broader coverage and report any checks skipped.
- Promote uat to main by PR only after UAT sign-off. Production deployment requires explicit approval.
- Keep UAT and production Cloudflare accounts, D1 databases and secrets separate. Verify the target account and database before remote changes.
