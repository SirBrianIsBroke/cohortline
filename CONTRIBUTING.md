# Contributing

Cohortline is a focused portfolio project, but clear bug reports and well-scoped improvements are welcome.

## Local workflow

1. Use Node.js 22.12 or newer.
2. Run `npm install`.
3. Create a focused branch.
4. Keep allocation and statistics behavior in `src/core` rather than duplicating it in the interface.
5. Add coverage whenever hashing, assignment, ingestion, guardrails, or rollout behavior changes.
6. Run `npm run verify` before opening a pull request.

Use fictional identities and metrics. Do not commit secrets, customer records, production experiment data, local SQLite files, or generated dependency directories.
