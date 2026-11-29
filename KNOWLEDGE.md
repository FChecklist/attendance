# KNOWLEDGE: attendance (Townhall Records)

Version at the time of writing: 0.8.0 (see version.json; release date blank).

## What it is
A pure TypeScript library, with no route, storage or screen. Nothing here is deployed.

- `computeQuorum`: quorum from an eligibility snapshot (version 1 or 2), the people present and the quorum values the caller gives (and `expectedProxyEvent` when proxies are counted from a version 2 file).
- `offerCheckIn`, `confirmCheckIn`: two-step check-in, including proxies.
- `effectiveRows`, `presentFromRows`: the rows that stand, and the `present` list for `computeQuorum`.

README.md has the full rules and CHANGELOG.md the history.

## Rules that must stay true
- The library knows no law. Every value comes from the caller; a missing value is a question, never a default.
- It does not check the snapshot's signature or fingerprint. The caller must do that first.
- Exact arithmetic only (BigInt and fractions).
- Rows are append-only. A principal present in person wins over their proxy.
- The record's hashes can be guessed for small lists and are personal data.

## Sheet reader (A3)
`src/vendor/{csv,text,xlsx,importer,model}.ts` read an uploaded sheet the way Voter List does (see `src/vendor/VENDORED.md` and `VENDOR.lock` for every difference). The importer was cut: no Reason, Weight or Dues columns. `src/time.ts` has `localToMs`, `msToLocal`, `noContactDetails`. Nothing calls them yet (A8 does).

## Open
- No route, storage or screen (README and CHANGELOG).
- The library is a research tool, not legal advice; check the values you pass against your own rules (README).

## Test
`bun run test` (a bare `bun test` also picks up the record-only old tests under `split/`, which cannot run here)
