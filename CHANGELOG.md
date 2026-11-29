# Changelog

## 0.9.0 A4: own database schema (not released; release date blank)

- `migrations/0001_core.sql`: users, sessions, otp_codes, rate_hits, mail_outbox, audit_entries, guard_assert, att_lists, att_snapshots, att_people, att_sessions, att_marks in final form (80-letter title trigger, one self mark per e-mail code, `unit_at_mark` NOT NULL, append-only triggers, a `trg_*_no_replace` trigger per guarded table). `0002_memberships.sql`: organizer and co-organizer, one active Organizer per list. No payment table.
- `att_people` holds what snapshot version 3 gives (e-mail ID, name, unit, capacity, canAttend) and what an uploaded sheet gives (unit, name, mobile, e-mail ID), with a `source` column; `att_snapshots` keeps the fingerprints, and a session is tied to one snapshot, so a newer snapshot leaves old sessions as they were.
- Marks, people, snapshots and sessions can be deleted only after the list is erased; an erased list takes no new rows. `src/erase.ts` has the statements of the Organizer erase (marks, sessions, people, snapshots, the list's staff, member sign-ins and mails, and the accounts of staff who work on no other list). The audit trail stays; it holds no e-mail ID (the table refuses an '@' in `entry_json` and in `type`) and no name (names are kept out by the callers, not by the database); rate-limit keys may not hold an e-mail either (insert and update). The erase compares addresses without regard to letter case, and blanks the free text of the list row (name, country, creator code).
- `MIGRATION-MAP.md`: which voter-list migration and trigger each piece came from, and the files not taken.
- `src/db.ts`, `src/db-sqlite.ts`, `src/audit.ts` copied from voter-list (not vendored; differences in their headers), `src/person.ts` (person key), `src/erase.ts`. `src/errors.ts` is unchanged (`HttpError`); `error-messages.ts` comes with A7.
- Fixes after the independent audit: **`INSERT OR REPLACE` and `UPDATE OR REPLACE` defeated every guard** (SQLite does not fire DELETE triggers for a REPLACE when `recursive_triggers` is OFF, which is the default in bun:sqlite and D1). Each guarded table now has a BEFORE INSERT trigger that refuses a row conflicting on any unique constraint; `att_snapshots` has no UPDATE at all; a closed session is final; an erased list row is not edited any more. **The erase left a mail address when the case differed** (`mail_outbox.to_addr` was case-sensitive); fixed. Also: `verifyAudit` and `verifySegment` compare the `ts` and `type` columns with the signed entry (`column_mismatch`); the audit table refuses an '@' in `type`; `rate_hits` refuses an update to an address; the erase also removes a mail without `list_id` addressed to a person of the list (the schema cannot force a member-code mail to carry `list_id`; A6 must still set it).
- Tests: `test/schema.test.ts`, `test/audit-chain.test.ts`, `test/erase.test.ts`, `test/hardening.test.ts` (22 of the new ones are the fixes above; 266 tests in all). Every `trg_*` trigger was removed once, and each OR-branch of the `no_replace` triggers was switched off once, to see a test fail. Two unique indexes (`ux_att_lists_source_list`, `ux_att_marks_one_self_mark`) are now shadowed by their `no_replace` trigger, so removing the index alone fails no test; they stay as the declared rule. Not run against real D1 (no `wrangler` here).

## 0.8.0 A3: sheet reader (not released; release date blank)

- `src/vendor/`: `csv`, `text`, `xlsx`, `importer` and a `model` slice copied from voter-list; differences are listed in `VENDOR.lock` and `src/vendor/VENDORED.md`. The importer no longer reads the Reason, Weight and Dues columns. The `xlsx` template still has those headings, which the importer reports as unknown columns.
- `src/time.ts` (`localToMs`, `msToLocal`, `noContactDetails`) and `src/errors.ts`.
- `check:vendor` now lists `src/vendor/` recursively and every file type; `check:emails` also scans files that hold a NUL byte.
- `test/sheet-reader.test.ts` (28, ported, with the CSV formula safety cases) and `test/time.test.ts` (4). 189 tests in all.

## 0.7.0 A2: skeleton and vendored files (not released; release date blank)

- Package renamed `attendance` (was `attendance-quorum`); version 0.7.0. Public behaviour of `src/*.ts` unchanged; the existing 144 tests still pass.
- `src/vendor/`: `canonical`, `crypto`, `masking`, `log`, `zip` copied from voter-list branch `split-source` (commit in `VENDOR.lock`). `crypto.ts` key label and `log.ts` domain strings now say `attendance/...` (new audit chain); `log.ts` also builds its `scanPublic` options without an undefined `allow` (this repo type-checks with `exactOptionalPropertyTypes`; same behaviour). `canonical`, `masking`, `zip` are byte for byte the source. See `src/vendor/VENDORED.md`.
- `VENDOR.lock` with the source commit and a sha256 per file; `scripts/check-vendor.ts` fails on drift, a missing file or an unlisted file.
- `scripts/check-no-cross-imports.ts` fails on any import that leaves the repo, is a URL or absolute path, names voter-list, or is not a built-in or declared package.
- `scripts/check-emails.ts` with `scripts/email-allowlist.txt` fails on any e-mail address outside the allow-list (decision D10).
- CI runs all three; `bun run check` runs them locally. `SECURITY.md`; `.gitignore` gains `*.snapshot.json` and `.dev.vars`; `bunfig.toml`; `.gitattributes` (LF for vendored files); `tsconfig` also covers `scripts/` and adds the `DOM` lib (the vendored crypto uses Web Crypto types).
- `test/vendor.test.ts`: 13 pure tests that import only vendored files. voter-list had none (its `pure.test.ts` mixes vendored files with importer, csv and xlsx), so these are new, not copied.


## 0.6.1 audit follow-ups of AT-3 (not released; release date blank)

- **Record binds who was counted:** two different confirmed proxies of equal weight used to give the same hash. `working` now has `countedHash` (sha256 of the exact counted people and each counted principal with the holder it was counted for, each e-mail ID hashed; no address in the record; order does not matter), `countedOwn` and `countedProxies`. README says these hashes can be guessed for small lists and are personal data.
- **Proxy row mode:** a proxy row takes the mode of the holder's own recorded row, when appending and when reading stored rows, so a proxy is never counted more favourably than its holder. Nothing is refused for this: an in-person proxy row with a remote holder (which `confirmCheckIn` could produce when a remote holder asked for in person with `self: false`) is read as remote, and a remote proxy row whose holder is later in person is read as in person. A remote holder who asks for in person without confirming themself stays remote, with a plain message; their in-person presence is recorded only when they confirm self.
- README: only the quorum figure is authoritative, not a sum of effective rows (shared units, holder without own row, cap).
- Tests: `test/audit-r2.test.ts` (tests for the mode rule fail without the fix; the holder-binding test fails if `heldBy` is removed from `countedHash`).


## 0.6.0 fix before audit (still not released)

- **Wrong quorum fixed:** `computeQuorum` counted every proxy the snapshot showed for a present holder, so a proxy the holder declined was still counted. A present entry can now carry `proxiesConfirmed` (the principals the holder confirmed). Only principals the snapshot shows for that holder may be named; naming another is refused and never counted. A shown proxy not in the list is not counted and is reported as `proxy_not_confirmed`.
- `presentFromRows` always gives `proxiesConfirmed` (empty when none was confirmed). Superseded rows (principal in person) and ended rows (proxy no longer on the list) never appear in it.
- **Behaviour change for AT-2 callers:** when proxies are counted and a counted holder who holds proxies on the snapshot has no `proxiesConfirmed`, `computeQuorum` returns a question (`present.proxiesConfirmed`). We chose this over keeping the old "count every proxy shown" meaning, because that meaning can give a wrong result without saying so. No question when proxies are ignored, the holder has no proxies, or the holder is not counted.
- The "known difference" noted below no longer exists; `proxy_not_checked_in` stays as an information warning.

## 0.6.0 (not released; release date blank)

- AT-3: proxy-aware check-in, a pure library (no route, storage or screen). `offerCheckIn` (step 1) says what a holder can be checked in for: themself, and each proxy the voter list's proxy register shows for the named meeting (snapshot version 2, `proxiesFor`), each with its own weight; each proxy not offered comes back with a plain reason. `confirmCheckIn` (step 2) takes an explicit confirmed list (nothing preselected; anything not offered refuses the whole check-in and records nothing) and returns the new rows: one for the holder and one per principal flagged `viaProxy` with the holder link and the mode (in person or remote).
- A principal present in person wins: their proxy is not offered. If they check in after their proxy was recorded, the result carries their new own row plus two instructions: the proxy row is superseded (rows are append-only, never deleted or edited), and the proxy should be revoked in the voter list. The library only returns the instructions.
- Idempotent (a repeat adds no second row; remote then in person adds one in-person row), two holders cannot both record one principal, and a holder's own right to attend, a holder with no vote, remote check-in and a version 1 file (no proxies) are handled explicitly. A proxy row whose proxy is no longer on the voter list (expired or revoked) no longer stands.
- `effectiveRows` and `presentFromRows`: the rows that stand, and the `present` list `computeQuorum` takes (people who checked in themselves), so quorum counts according to the caller's own parameters. Tests show the two libraries agree, including a 300-case random property test. One known difference, reported and not hidden: `computeQuorum` counts every proxy the voter list shows for a present holder, so a proxy the holder chose not to check in for is listed in `warnings`.
- Tampered input is refused (rows of another meeting, changed weight or unit, unknown or missing fields, a voter list for another meeting).

## 0.5.0 (not released; release date blank)

- AT-2: quorum service. `computeQuorum` reads an eligibility snapshot (v1 or v2), the people present and the caller's quorum values, and returns `{ present, needed, minimumPresent, total, met, basis, failureAction, asOf }`, a report of people not counted, and a canonical record with a sha256 hash.
- Exact arithmetic only (BigInt and fractions). Strict "more than", cap on one holder, proxies and remote counted or not, least number of persons, first and repeat attempts. The failure action is returned as data.
- Missing values are plain questions; bad or unverified input is refused. The snapshot signature is not checked here: the caller must verify it.
- Tests: ported line A cases, a property test that `met` flips exactly at the threshold, worked examples shaped like Australia, Singapore and Ireland (test inputs, not law).
- Audit round 1 fixes (still 0.5.0): a present person with no vote of their own can hold proxies (reported with a reason when not counted); `expectedProxyEvent` is required when proxies are counted from a version 2 file (question if missing, refused on mismatch); new required `floorProxied` when there is a floor and proxies count, and the floor is documented (two people of one unit are two persons); the result carries `reason` (`share`, `floor`, `share_and_floor`), `personsCounted` and `floorPersons`; huge values no longer throw (`exactShareTimesDen` is a string, an unreportable total is refused); unknown keys in `params` are refused; README lists all differences from line A and warns that `presentListHash` is personal data.
