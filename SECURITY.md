# Security

## Reporting a problem

Please report a suspected vulnerability privately, through GitHub's "Report a vulnerability" (Security tab of this repository). Do not open a public issue for it and do not put personal data in a report. We will say when we have read it and tell you what we decided.

## What this repository must never contain

- Real people's data: e-mail IDs, names, phone numbers, snapshot files. Snapshots are personal data. `*.snapshot.json` is git-ignored; test data uses made-up addresses at `sample.example` or `example.com`. CI fails on any e-mail address that is not on `scripts/email-allowlist.txt`.
- Secrets: signing keys, peppers, API tokens, `.dev.vars` (git-ignored). Secrets live in the host's secret store. Never reuse another product's signing key or pepper here.
- Imports from outside this repository or from voter-list: CI fails on them (`bun run check:imports`).

## Sign-in

Codes are six digits, stored only as an HMAC with the pepper, valid 10 minutes, one use. What is enforced (src/auth.ts, tests in test/signin.test.ts and test/signin-fixes.test.ts): only WRONG tries are counted, each one claimed by one atomic statement before it is judged (parallel requests cannot all slip under a limit), and a right code gives its claims back. A wrong try counts (1) against the code: 20 in all, from anywhere, then the code is dead; 5 from one place per code; (2) against one place and one address: 10 an hour; (3) a place may make 200 verify requests an hour in all (any address). There is NO limit per address that all places share, so a stranger at one place cannot lock a person out of another place (the audit B1 weakness is gone; the source has none either). Bound against guessing spread over many places: each code dies after 20 wrong tries (a 1 in 50,000 chance for that code), at most 4 codes an hour and 8 a day are made per address, and one wrong try is tried against up to the 3 newest live codes, so at most about 160 wrong tries a day per address and a chance of about 0.05 % a day. Not claimed: a stranger who uses 20 wrong tries from at least 4 places can still kill a live code (the person then asks for a new one), and the 4 codes an hour / 8 a day per address are shared by all places, as in the source, so a stranger can use them up by asking (the person is then told to wait). Neither lets the stranger in.

Who may sign in is checked at the start, when the code is used, and on every request of a session: a voter must be on the NEWEST snapshot of the list (a person a newer file left out gets no code, cannot use one, and their member session stops working); staff must be an active member of some list, the host seat or on `ORGANIZERS` (a person removed from every list is unknown again, even if they once signed in, and their staff session stops working). An address must be letters, marks and digits of any script plus `. _ % + ' -` in the part before the @ and letters, marks, digits and `-` in dotted labels after it; `, ; < > ( ) " \ / =` and the like are refused (`addressOf`). `TEST_MODE` is ignored over https and wherever a mail or Turnstile secret is set (`src/mode.ts`). Nothing is logged but one fixed line for an unexpected error. A sign-in code is never stored in the outbox outside test mode.

## Vendored code

`src/vendor/` is copied from another repository and pinned by `VENDOR.lock`. CI fails on drift (`bun run check:vendor`). Do not edit those files in place.

## Status

Research tool, not legal advice. Pre-release; no live data.
