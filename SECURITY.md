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

This repository uses a visible demo write key, deterministic fixture data, and no user authentication. Do not deploy it as a production feature-flag or experimentation service without authenticated identities, tenant authorization, scoped and rotated service credentials, TLS, abuse protection, audit retention controls, encrypted sensitive attributes, and a security review of event ingestion and configuration distribution.
