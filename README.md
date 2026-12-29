# Cohortline

[![Verify](https://github.com/SirBrianIsBroke/cohortline/actions/workflows/ci.yml/badge.svg)](https://github.com/SirBrianIsBroke/cohortline/actions/workflows/ci.yml)

Cohortline is a progressive delivery and experimentation control plane.

I built it around a problem that gets deceptively messy once real users are involved: how do you release a feature gradually, keep each person in a stable cohort, trust the incoming evidence, and know when the result is safe enough to expand?

The project combines deterministic flag evaluation, sticky experiment assignment, idempotent event ingestion, statistical analysis, operational guardrails, live configuration updates, and an interface that explains every decision instead of hiding it behind one flattering number.

![Cohortline progressive delivery dashboard](docs/cohortline-dashboard.png)

**Project started:** August 2026  
**Current status:** Working MVP

## What it proves

- Deterministic percentage rollouts using stable SHA-256 buckets.
- Ordered attribute targeting before percentage allocation.
- Weighted variants with an independent assignment bucket.
- Sticky experiment assignment stored in SQLite.
- Idempotent metric ingestion through unique event identifiers.
- Wilson confidence intervals and a two-proportion significance test.
- Sample ratio mismatch detection before trusting an experiment result.
- Error rate, latency, and minimum sample guardrails.
- Versioned rollout changes with an audit trail and SSE updates.
- A responsive React control plane with an interactive rule trace.

The included deterministic dataset represents 6,200 assigned subjects and produces the following decision:

| Signal | Control | Guided treatment |
| --- | ---: | ---: |
| Assigned subjects | 3,042 | 3,158 |
| Activation rate | 10.78% | 13.55% |
| Error rate | 1.97% | 1.68% |
| Average latency | 431 ms | 446 ms |

The treatment's relative lift is 25.7% with `p = 0.00086`. The allocation passes the sample ratio check, every operational guardrail remains clear, and the gate recommends advancing from 50% to 100%.

## Run it locally

Requirements:

- Node.js 22.12 or newer
- npm 10 or newer

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5175`.

Run the complete repository gate with:

```bash
npm run verify
```

The production build serves the compiled React console and API from Fastify:

```bash
npm run build
npm start
```

## Try the decision path

1. Open the assignment lab.
2. Evaluate `brian@queens` on the `pro` plan in `eu-central`.
3. Inspect the ordered targeting checks and the identity's rollout bucket.
4. Change the plan to `enterprise` and evaluate again.
5. Confirm that the enterprise rule wins before percentage rollout is considered.
6. Use **Advance to 100%** to apply the recommended rollout.
7. Watch the flag version, rollout stage, audit log, and live console update through SSE.

The same identity and flag version always resolve to the same bucket. Changing a rollout boundary does not reshuffle everybody who was already inside it.

## Architecture

```mermaid
flowchart LR
  Identity[Identity + attributes] --> Eval[Deterministic flag evaluator]
  Eval --> Rules[Ordered targeting rules]
  Rules --> Bucket[Stable rollout + variant buckets]
  Bucket --> Assign[Sticky SQLite assignment]
  Events[Idempotent metric events] --> Stats[Experiment analysis]
  Assign --> Stats
  Stats --> Guard[Statistical + operational guardrails]
  Guard --> Gate[Advance / observe / hold]
  Gate --> API[Versioned rollout API]
  API --> Audit[Audit log]
  API --> SSE[SSE configuration stream]
  SSE --> UI[React control plane]
```

| Area | Responsibility |
| --- | --- |
| `src/core/hash.ts` | Stable allocation into 10,000 basis-point buckets. |
| `src/core/evaluator.ts` | Flag state, targeting order, rollout membership, and weighted variant selection. |
| `src/core/stats.ts` | Variant metrics, confidence intervals, significance, SRM, and release verdict. |
| `src/core/gate.ts` | Controlled movement through 5%, 25%, 50%, and 100% stages. |
| `src/server/store.ts` | SQLite migrations, sticky assignments, event deduplication, audit history, and reports. |
| `src/server/app.ts` | Validated HTTP routes, write protection, static delivery, and SSE updates. |
| `src/client/` | Responsive evidence dashboard and interactive identity trace. |
| `tests/` | Regression coverage for hashing, evaluation, statistics, gates, persistence, and API behavior. |

## Delivery contract

Cohortline treats allocation and experiment evidence as separate contracts:

1. A flag version, identity, salt, and bucket purpose produce a stable SHA-256 bucket.
2. Explicit targeting rules run in priority order before progressive rollout.
3. Rollout membership and variant selection use separate buckets so expanding reach does not bias the treatment split.
4. Once assigned, a subject keeps that stored variant even if the flag changes later.
5. Every metric event has a unique identifier and duplicate ingestion is observable.
6. A positive primary metric cannot advance while sample integrity, errors, latency, or sample size fail.
7. Every rollout mutation increments the flag version and enters the audit log.

## API surface

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service liveness. |
| `GET` | `/api/overview` | Flags, experiment report, gate, traffic, and audit data. |
| `POST` | `/api/evaluate` | Explain a flag decision for one identity. |
| `POST` | `/api/experiments/:id/assign` | Create or return a sticky assignment. |
| `POST` | `/api/events/batch` | Ingest up to 100 idempotent metric events. |
| `POST` | `/api/flags/:key/rollout` | Submit `rolloutBps` and the flag's `expectedVersion`. Stale versions return 409. |
| `GET` | `/api/stream` | Stream flag updates to connected consoles with SSE. |

The overview starts an eight-hour demo session. Send its cookie and an allowed Origin on writes. The stream sends refresh notifications only. Set `COHORTLINE_DEMO_KEY` to restrict mutations to server clients using `x-cohortline-key`. Set `COHORTLINE_ORIGIN` to the exact HTTPS origin behind a proxy.

## Engineering decisions

- **Basis points over floating percentages:** one integer range makes rollout boundaries and weights explicit.
- **Two independent buckets:** audience membership and variant allocation should not influence each other.
- **Assignments persist:** deterministic evaluation prevents random churn; persistence protects an active experiment across later configuration changes.
- **Unique subjects drive rates:** repeated conversion or error events cannot inflate a person's contribution to a binary metric.
- **SRM is a release blocker:** a suspicious allocation means the primary result cannot be trusted, even when its p-value looks impressive.
- **Guardrails stay visible:** activation, reliability, latency, and sample integrity appear together in the release decision.
- **SQLite for the MVP:** it provides real uniqueness constraints, transactions, indexes, WAL mode, and a portable local setup without infrastructure theater.
- **Synthetic data is explicit:** the seeded outcome stream is deterministic fixture data, not a claim about production traffic.

## Tests

The repository currently has 19 automated tests covering:

- Hash stability, distribution, and flag weight validation.
- Targeting precedence, paused flags, and rollout exclusions.
- Confidence intervals, significance, SRM, and rollout gate states.
- Sticky persistence, event deduplication, flag versioning, and audit entries.
- API validation, write authorization, identity evaluation, and rollout mutation.

Desktop and mobile browser QA also covers the rendered evidence dashboard, targeting trace, 430 px responsive layout, horizontal overflow, console errors, and iOS-safe form sizing.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the Fastify API and Vite client together. |
| `npm run demo` | Rebuild the deterministic experiment report. |
| `npm test` | Run all automated regression tests. |
| `npm run typecheck` | Check client, server, and shared TypeScript. |
| `npm run lint` | Run the repository lint rules. |
| `npm run build` | Build the React client and typed Fastify server. |
| `npm start` | Serve the production build. |
| `npm run verify` | Run the same complete quality gate used in CI. |

## Current limits

- Statistical tests use a fixed frequentist contract rather than sequential testing or variance reduction.
- Binary conversions are attributed by unique subject; event windows and late-arriving attribution are not modeled.
- SQLite and in-process SSE fit one service node. A distributed control plane needs a shared database and cross-node fanout.
- The shared fixture session does not establish a real operator identity.
- Flag prerequisites, mutual exclusion groups, holdouts, and experiment namespaces are not included yet.
- The seeded dataset is deterministic and deliberately fictional.

Those limits are part of the design. This version focuses on the mechanics that make a rollout believable before expanding into a full experimentation platform.

## License

[MIT](LICENSE) © 2026 Brian Buitrago
