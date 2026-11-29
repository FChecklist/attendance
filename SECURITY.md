# Security

## Reporting a problem

Please report a suspected vulnerability privately, through GitHub's "Report a vulnerability" (Security tab of this repository). Do not open a public issue for it and do not put personal data in a report. We will say when we have read it and tell you what we decided.

## What this repository must never contain

- Real people's data: e-mail IDs, names, phone numbers, snapshot files. Snapshots are personal data. `*.snapshot.json` is git-ignored; test data uses made-up addresses at `sample.example` or `example.com`. CI fails on any e-mail address that is not on `scripts/email-allowlist.txt`.
- Secrets: signing keys, peppers, API tokens, `.dev.vars` (git-ignored). Secrets live in the host's secret store. Never reuse another product's signing key or pepper here.
- Imports from outside this repository or from voter-list: CI fails on them (`bun run check:imports`).

## Vendored code

`src/vendor/` is copied from another repository and pinned by `VENDOR.lock`. CI fails on drift (`bun run check:vendor`). Do not edit those files in place.

## Status

Research tool, not legal advice. Pre-release; no live data.
