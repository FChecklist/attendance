# KNOWLEDGE: attendance (Townhall Records)

Version at the time of writing: 0.10.0 (see version.json; release date blank).

## What it is
A pure TypeScript library (quorum and check-in), with no route or screen, plus the database schema of A4 that nothing calls yet. Nothing here is deployed.

- `computeQuorum`: quorum from an eligibility snapshot (version 1 or 2), the people present and the quorum values the caller gives (and `expectedProxyEvent` when proxies are counted from a version 2 file).
- `offerCheckIn`, `confirmCheckIn`: two-step check-in, including proxies.
- `effectiveRows`, `presentFromRows`: the rows that stand, and the `present` list for `computeQuorum`.

README.md has the full rules and CHANGELOG.md the history.

## Rules that must stay true
- The library knows no law. Every value comes from the caller; a missing value is a question, never a default.
- `readSnapshot` does not check the snapshot's signature or fingerprint: the caller must do that first, with `verifySnapshot(doc, pinnedKey)` (`src/snapshot.ts`, A5).
- Exact arithmetic only (BigInt and fractions).
- Rows are append-only. A principal present in person wins over their proxy.
- The record's hashes can be guessed for small lists and are personal data.

## Sheet reader (A3)
`src/vendor/{csv,text,xlsx,importer,model}.ts` read an uploaded sheet the way Voter List does (see `src/vendor/VENDORED.md` and `VENDOR.lock` for every difference). The importer was cut: no Reason, Weight or Dues columns. `src/time.ts` has `localToMs`, `msToLocal`, `noContactDetails`. Nothing calls them yet (A8 does).

## Schema (A4)
`migrations/0001_core.sql`, `0002_memberships.sql`, `MIGRATION-MAP.md`. Own database: no table, key or cookie is shared with voter-list. Marks, people, snapshots, sessions, lists and the audit trail are WITHOUT ROWID tables (so no `rowid`/`_rowid_`/`oid` can be named in an INSERT OR REPLACE or an UPDATE) and each has a `trg_*_no_replace` trigger on every declared unique constraint (because `recursive_triggers` is OFF); marks, people, snapshots and sessions are append-only. **A5: because that trigger aborts, `INSERT OR IGNORE` and `ON CONFLICT DO NOTHING` on these tables ERROR ("UNIQUE constraint failed") instead of doing nothing; check first, or catch it.** Every address column (`users.email`, `sessions.email`, `otp_codes.email`, `mail_outbox.to_addr`, `memberships.email`, `att_people.email_id`) is CHECKed to have no ASCII upper case and no space, tab or line break at either end; **limit: non-ASCII letters are not checked (SQLite folds ASCII only), so A6 must lower-case with Unicode rules and NFC before writing, or the erase can miss `ÉLISE@` against `élise@`**. A8 must set `closed_at` in the same UPDATE that closes a session; they can be deleted only after `att_lists.erased_at` is set (the Organizer erase, `src/erase.ts`); an erased list takes no new row and no update onto it on every table with a `list_id` except `audit_entries` (no address there); a late mail with `list_id` NULL cannot be guarded by the database. The audit trail is never deleted and holds only private codes, counts and ids (the table refuses an '@'). `src/db.ts`, `src/db-sqlite.ts`, `src/audit.ts` are copies, not vendored (no entry in VENDOR.lock). A5 fills `att_lists`, `att_snapshots`, `att_people` and an organizer `memberships` row from a verified snapshot (`src/intake.ts`); the upload path is A8.

## Open
- No route or screen (README and CHANGELOG).
- The library is a research tool, not legal advice; check the values you pass against your own rules (README).

## Test
`bun run test` (a bare `bun test` also picks up the record-only old tests under `split/`, which cannot run here)
