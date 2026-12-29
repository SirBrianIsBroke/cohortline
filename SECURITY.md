# Security policy

## Supported versions

Cohortline is a portfolio MVP. Security fixes are applied to the current `main` branch rather than maintained across release lines.

## Reporting a vulnerability

Please do not open a public issue with an exploitable finding or private experiment data. Send a private report through the contact information on [brianbuitrago.com](https://www.brianbuitrago.com/) with:

- The affected route, component, or commit.
- Reproduction steps using fictional data.
- The impact you observed.
- A suggested remediation if you have one.

I will acknowledge a complete report as soon as practical and coordinate disclosure after a fix is available.

## Demo boundary

The overview starts an eight-hour demo session. Send its cookie and an allowed Origin on writes. The stream sends refresh notifications only. Set `COHORTLINE_DEMO_KEY` to restrict mutations to server clients using `x-cohortline-key`. Set `COHORTLINE_ORIGIN` to the exact HTTPS origin behind a proxy. The demo uses one shared fictional workspace. Before using private data, enforce verified per-user roles, tenant isolation, TLS and audit retention.
