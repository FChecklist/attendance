# KNOWLEDGE: attendance (Townhall Records)

Version at the time of writing: 0.13.0 (see version.json; release date blank).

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
`src/vendor/{csv,text,xlsx,importer,model}.ts` read an uploaded sheet the way Voter List does (see `src/vendor/VENDORED.md` and `VENDOR.lock` for every difference). The importer was cut: no Reason, Weight or Dues columns. `src/time.ts` has `localToMs`, `msToLocal`, `noContactDetails`. `uploadRoster` (A8, below) is the one caller of the reader; the vendored template in `xlsx.ts` is no longer served (`src/template.ts` is).

## Schema (A4)
`migrations/0001_core.sql`, `0002_memberships.sql`, `MIGRATION-MAP.md`. Own database: no table, key or cookie is shared with voter-list. Marks, people, snapshots, sessions, lists and the audit trail are WITHOUT ROWID tables (so no `rowid`/`_rowid_`/`oid` can be named in an INSERT OR REPLACE or an UPDATE) and each has a `trg_*_no_replace` trigger on every declared unique constraint (because `recursive_triggers` is OFF); marks, people, snapshots and sessions are append-only. **A5: because that trigger aborts, `INSERT OR IGNORE` and `ON CONFLICT DO NOTHING` on these tables ERROR ("UNIQUE constraint failed") instead of doing nothing; check first, or catch it.** Every address column (`users.email`, `sessions.email`, `otp_codes.email`, `mail_outbox.to_addr`, `memberships.email`, `att_people.email_id`) is CHECKed to have no ASCII upper case and no space, tab or line break at either end; **limit: non-ASCII letters are not checked (SQLite folds ASCII only), so A6 must lower-case with Unicode rules and NFC before writing, or the erase can miss `ÉLISE@` against `élise@`**. A8 must set `closed_at` in the same UPDATE that closes a session; they can be deleted only after `att_lists.erased_at` is set (the Organizer erase, `src/erase.ts`); an erased list takes no new row and no update onto it on every table with a `list_id` except `audit_entries` (no address there); a late mail with `list_id` NULL cannot be guarded by the database. The audit trail is never deleted and holds only private codes, counts and ids (the table refuses an '@'). `src/db.ts`, `src/db-sqlite.ts`, `src/audit.ts` are copies, not vendored (no entry in VENDOR.lock). A5 fills `att_lists`, `att_snapshots`, `att_people` and an organizer `memberships` row from a verified snapshot (`src/intake.ts`); the upload path is A8.

## Sign-in and roles (A6)
`src/router.ts` is the one router (`handle(request, env, now)`); `src/auth.ts` (codes, sessions, rate limits), `src/mail.ts` (outbox and the only place that calls a mail provider), `src/mode.ts` (the only reader of `TEST_MODE`), `src/team.ts` (co-organizers). Cookies: `att` (staff) and `attm` (member). A write needs the header `x-att: 1` (Voter List's `x-vl` is not accepted) and the same Origin host. Every address goes through `addressOf` before it is compared, hashed, stored or mailed; the code goes to that form only. Staff sign-in is for known people only (a user, an active member, the `PERMANENT_HOST_EMAIL` seat, `ORGANIZERS`, or anyone when `OPEN_SIGNUP` / test mode opens signup); a voter gets a code only if the address is on that list; everyone gets the same answer. TEST_MODE counts only on http with no mail or Turnstile secret set. Sending is off unless a provider secret AND `MAIL_FROM` are set. First import of a list refuses a file issued more than 7 days ago or more than 5 minutes ahead of the server clock (`MAX_FIRST_IMPORT_AGE_MS`, `CLOCK_ALLOWANCE_MS` in `src/intake.ts`): after a hand-over in Voter List the former Organizer's old file cannot claim a list nobody holds here yet. There is still no hand-over in Attendance.

## Sessions and marks (A7)
`src/attendance.ts`, `src/error-messages.ts`, routes in `src/router.ts`. A session has `snapshot_id` (the newest snapshot when it was made) and never changes it. Rules that must stay true: marks are only INSERTed, never OR REPLACE or OR IGNORE; a person can be marked only if they are on the session's snapshot AND on the newest snapshot (both may attend), and the batch that writes the mark checks that again; `closed_at` is set in the same UPDATE that closes; an open session's `eligible` count drops people a newer snapshot left out (unless marked), a closed session's does not; every address goes through `addressOf`; the audit payloads hold private codes and ids only (no flat, no name, no address); every exported CSV cell goes through `safeCell`; an erased list is 410 before any role check. `voterId` in the API is the person key (64 hex). The test harness stands in for the Voter List (TEST-MAP.md); its SEED person (may not attend) exists only because a snapshot needs one person. A person who is on the file but may not attend can sign in (A6) and sees no title or place. A person key is `sha256(unit + "\n" + e-mail ID)`: a pure re-spelling of a flat in a newer file (`A-101` to `A101`) is a new person, so their old marks stay on the old session and they are a different person in the new one (A5 audit N7).

## Upload lists (A8)
`src/roster.ts` (`uploadRoster`, `myRosters`), `src/template.ts`, four routes in `src/router.ts`. An upload makes a NEW list (`att_lists.source = 'upload'`, `source_list_id` NULL), one `att_snapshots` row (`seq` 1, no fingerprint), the `att_people` rows (`source = 'upload'`), the Organizer's membership and one audit line, in one batch. Rules that must stay true: the route takes no list id, so an upload can never touch an existing list; only a listed Organizer (`ORGANIZERS`) or, where sign-up is open, any signed-in staff person may upload (the check is the first thing `uploadRoster` does, before a preview); size (body 12 MB on this route only, 8 MB of Excel as base64, 3 MB of text) is checked before anything is decoded, and before the rate limit (20 an hour per person, previews count) is used; every address is stored in the `addressOf` form; the audit line holds counts and the format only; no mail is sent; the 10-lists rule is checked twice, the second time inside the batch; `Allowed to attend: No` becomes `can_attend = 0`. The template has the five headings the upload reads, and a test fails if one is added that nothing reads. Everything in the sheet is kept as text; only the export defuses formulas. Not done: the pages that say "uploaded by the Organizer, not verified by a Voter List" (A9), the Hindi lines for the two size messages (A10).

## Open
- Routes exist for sign-in, the team, the snapshot import (A6), sessions, marks, the sheet and the public counts (A7), and the template and the sheet upload (A8) (`src/router.ts`); no screen, no Hindi, no cached public count, no erase route and no audit export route yet (A9 to A12).
- The library is a research tool, not legal advice; check the values you pass against your own rules (README).

## Test
`bun run test` (a bare `bun test` also picks up the record-only old tests under `split/`, which cannot run here)
