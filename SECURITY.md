# Security

## Reporting a problem

Please report a suspected vulnerability privately, through GitHub's "Report a vulnerability" (Security tab of this repository). Do not open a public issue for it and do not put personal data in a report. We will say when we have read it and tell you what we decided.

## What this repository must never contain

- Real people's data: e-mail IDs, names, phone numbers, snapshot files. Snapshots are personal data. `*.snapshot.json` is git-ignored; test data uses made-up addresses at `sample.example` or `example.com`. CI fails on any e-mail address that is not on `scripts/email-allowlist.txt`.
- Secrets: signing keys, peppers, API tokens, `.dev.vars` (git-ignored). Secrets live in the host's secret store. Never reuse another product's signing key or pepper here.
- Imports from outside this repository or from voter-list: CI fails on them (`bun run check:imports`).

## Sign-in

Codes are six digits, stored only as an HMAC with the pepper, valid 10 minutes, one use. What is enforced (src/auth.ts, tests in test/signin.test.ts, test/signin-fixes.test.ts and test/signin-b3.test.ts): only WRONG tries are counted, each one claimed by one atomic statement before it is judged (parallel requests cannot all slip under a limit), and a right code gives its claims back. A wrong try counts (1) against every live code of the address: 10 in all per code, from anywhere, then that code is dead; 4 from one place per code; (2) against one place and one address: 8 an hour; (3) a place may make 200 verify requests an hour in all (any address). **Asking for codes** is counted per address AND place: 4 an hour and 8 a day from one place; one stranger at one place can therefore neither use up the person's requests at another place nor push their live code out (all live codes of the address are checked, not the newest few). The only limit shared by all places is a CEILING against mail bombing: 15 codes an hour and 30 a day per address. **What a determined attacker can still do:** (a) from 4 or more places (about 16 requests an hour, 32 a day, e-mail ID known) reach that ceiling, so the person is told to wait until the hour or the day is over, and the person's mailbox gets up to 15 mails an hour; (b) from 3 places use up the 10 wrong tries of one live code (the person asks for a new one); (c) people behind one shared address (a hall's wifi, a mobile network) share their place's limits, so a stranger in the same hall can use up a neighbour's 4 requests an hour and 8 wrong tries an hour for one address. None of these lets the stranger in. **Guessing numbers:** one code has a 10 in 1,000,000 (1 in 100,000) chance; one wrong try is compared with every live code and costs each one try, so guesses are at most the sum of the tries on all codes made: at most 15 codes an hour and 30 a day x 10 = 150 an hour, 300 a day per address, at most 0.015 % an hour and 0.03 % a day; codes are made only for people who may sign in. (Measured on `bun:sqlite`; real D1 not run.)

Who may sign in is checked at the start, when the code is used, and on every request of a session: a voter must be on the NEWEST snapshot of the list (a person a newer file left out gets no code, cannot use one, and their member session stops working); staff must be an active member of some list, the host seat or on `ORGANIZERS` (a person removed from every list is unknown again, even if they once signed in, and their staff session stops working). An address must be letters, marks and digits of any script plus `. _ % + ' -` in the part before the @ and letters, marks, digits and `-` in dotted labels after it; `, ; < > ( ) " \ / =` and the like are refused (`addressOf`). It is stricter than the source in two rare cases: a dot at the end of the part before the @ (a dot just before the @) and a domain label that starts or ends with `-` (a label such as `-b` in `x.-b.com`) are refused, so a signed snapshot file holding such an address is refused as a whole (422, nothing written); correct that address in the source list and sign the file again. `TEST_MODE` is ignored over https and wherever a mail or Turnstile secret is set (`src/mode.ts`). Nothing is logged but one fixed line for an unexpected error. A sign-in code is never stored in the outbox outside test mode.

## Vendored code

`src/vendor/` is copied from another repository and pinned by `VENDOR.lock`. CI fails on drift (`bun run check:vendor`). Do not edit those files in place.

## Status

Research tool, not legal advice. Pre-release; no live data.
