# MIGRATION-MAP: where Attendance's schema came from

Source: voter-list branch `split-source` (commit in `VENDOR.lock`), `migrations/0001` to `0020`. Attendance starts a **new** numbering with its own database
(PLAN-AT1 section 5, slice A4): no table, key or cookie is shared with Voter List. Nothing here is applied to any remote database.

Two files: `migrations/0001_core.sql` (everything below except memberships) and `migrations/0002_memberships.sql`. A third, `migrations/0003_self_mark_window.sql` (AT-4), is Attendance's own and has no Voter List source: four nullable columns for the self-mark window on `att_lists` and `att_sessions`.

## 1. Piece by piece

| New (Attendance) | Came from (voter-list) | What changed |
|---|---|---|
| `users` | 0001 `users` | `display_name` dropped (Attendance does not use it; less personal data) |
| `sessions` | 0001 `sessions` | `society_id` -> `list_id`, references `att_lists`; same rule: a member session has a list, a staff session none; index on `list_id` added for the erase |
| `otp_codes` | 0001 `otp_codes` | `society_id` -> `list_id` |
| `rate_hits` | 0001 `rate_hits` and its index, plus `idx_rate_hits_ts` from 0006 | **new triggers** `trg_rate_hits_no_email` and `trg_rate_hits_no_email_upd`: a key must not hold an `@`, on insert or update. Voter List built keys such as `otp-email:<address>`; here a key is a private code |
| `mail_outbox` | 0001 `mail_outbox` | **new column** `list_id` (nullable), so the erase can remove the mails of one list; `to_addr` is now `COLLATE NOCASE`. The schema cannot make a member-code mail carry `list_id` (`kind` is free text); the erase also removes a mail with `list_id` NULL to a person of the list, and A6 sets `list_id` on every member code mail (src/mail.ts, tested) |
| `audit_entries` | 0003 `audit_entries` and its two triggers `trg_audit_no_update`, `trg_audit_no_delete` | `society_id` -> `list_id`; **new triggers** `trg_audit_no_email` (also on the `type` column) and `trg_audit_no_replace` (second line; the first is `src/vendor/log.ts`, which refuses a whole e-mail or phone number) |
| `guard_assert`, `trg_guard_assert` | 0004 | none (the `list_changes` part of 0004 is Voter List's) |
| `att_lists` | 0001 `societies` (only `id`, `name`, `country`, `tz_offset_min`, `verify_slug`, `created_by`, `created_at`) and 0009 `societies.purpose` | `purpose` ('voter_list' / 'attendance_upload') becomes `source` ('snapshot' / 'upload'); **new** `source_list_id` (the Voter List `listId` of a snapshot, unique) and `erased_at` (Voter List kept it on `societies`; 0010 read it); `verify_slug` now has a 16-hex CHECK (the old regex lived in `store.ts`); **new triggers** `trg_att_lists_no_delete` (a list is never deleted, it is erased), `trg_att_lists_fixed` (identity cannot change; an erased row is not edited any more) and `trg_att_lists_no_replace`. Everything else on `societies` (kind, reg_no, rules, weights, dues, draft pointer) is Voter List's and not taken |
| `att_snapshots` | none (new, PLAN-AT1 M7) | one row per snapshot imported or sheet uploaded, with the fingerprints; the Organizer's e-mail ID (`issuedTo`) is checked on import and not stored; **new triggers** `trg_att_snapshots_no_update` (a row is never changed), `trg_att_snapshots_no_replace`, `trg_att_snapshots_no_delete` |
| `att_people` | 0005 `voters` (unit, unit_key, name, mobile, email) | not a copy of `voters`: one frozen row per person per snapshot (see section 3), with a `source` column; `UNIQUE (snapshot_id, unit_key, email_id)` is the old `UNIQUE (society_id, unit_key, email)` of 0005; **new triggers** `trg_att_people_no_update`, `trg_att_people_no_delete` and `trg_att_people_no_replace` |
| `att_sessions` | 0009 `att_sessions` | `society_id` -> `list_id`; **new** `snapshot_id`; title CHECK is `length >= 2` and the upper limit is the trigger below; **new triggers** `trg_att_sessions_fixed` (a session never moves list or snapshot), `trg_att_sessions_closed_final` (a closed session is not reopened or edited), `trg_att_sessions_no_replace` and `trg_att_sessions_no_delete` |
| `trg_att_sessions_title_ins`, `trg_att_sessions_title_upd` (80 letters) | 0011 | same text. The old 0009 CHECK of 2 to 120 is gone because 0001 is written once, in final form |
| `att_marks` | 0009 `att_marks` | PK `(session_id, person_key)` instead of `(session_id, voter_id)`; the foreign key to `voters(society_id, voter_id)` is now two composite foreign keys, to `att_sessions (id, list_id, snapshot_id)` and to `att_people (list_id, snapshot_id, person_key)`, so a mark can never join a session and a person of different lists or snapshots |
| `unit_at_mark TEXT NOT NULL` | 0015 `ALTER TABLE ... ADD COLUMN unit_at_mark TEXT` plus the backfill `UPDATE` | NOT NULL from the start (there is nothing to backfill); **new trigger** `trg_att_marks_unit`: it must equal the person's unit on the snapshot |
| `trg_att_marks_no_update` | 0009 (dropped and made again, unchanged, by 0015) | same |
| `trg_att_marks_no_delete` | 0009, then 0010 (delete when the list is erased), 0013 (and when the voter is `removed`), 0014 (and when the voter is in `att_purge`) | **only 0010's rule is kept**: delete only when `att_lists.erased_at IS NOT NULL`. 0013 and 0014 are gone, see section 2 |
| `ux_att_marks_one_self_mark` | 0012 | same index: `(session_id, marked_by) WHERE method = 'email'` |
| `trg_att_*_erased_ins`, `trg_att_snapshots_no_delete`, `trg_memberships_erased_ins`, `trg_*_erased_upd` (sessions, otp_codes, mail_outbox, memberships) | none (new) | an erased list takes no new row (and no UPDATE moves a row onto it) on every table with a list_id except `audit_entries`, which holds no address; a mail with list_id NULL cannot be guarded; and parents are deleted only on erase, so the erase cannot be defeated by a late insert |
| `memberships` (0002) | 0001 `memberships`, rebuilt by 0005 `memberships_new` | `society_id` -> `list_id`; roles `organizer` and `co-organizer` (was organizer / officer, then organizer / host); `mobile` and `permanent` dropped (the standing host seat, decision D8: PLAN-AT1 section 4 says drop it, the BOSS default says keep it; A6 settled it: it is the SETTING `PERMANENT_HOST_EMAIL` (no default, no column, no `permanent` flag): that address may sign in (12-hour session) and holds no role on any list (A7: it reads nothing, and the upload is refused with 403). A column would be a `0003` migration, or only the `PERMANENT_HOST_EMAIL` setting); `invited_by` is a private code, not an e-mail ID; **new** unique index: one active Organizer per list; no "voter" row (a voter is matched through `att_people.email_id`) |

## 2. Voter List files not taken, and why

| Old file | Not taken because |
|---|---|
| 0001 `societies` (rest), `memberships` | Voter List's. Taken in the reduced form above |
| 0002 `list_versions`, `list_rows`, `imports`, `list_changes` | the list itself and its editing history stay in Voter List; Attendance reads the signed snapshot instead |
| 0003 `claims`, `claim_docs`, `freezes`, `freeze_rows`, `orders` | Voter List's workflow; `orders` is payment (no payment table here). `audit_entries` taken |
| 0004 (rest: `list_changes` columns, indexes, one-copy-per-event) | Voter List's. `guard_assert` taken |
| 0005 `voters`, `voter_docs`, `voter_events`, `publications`, `publication_rows` | Voter List's enrolment and publication; replaced by `att_snapshots` and `att_people` |
| 0006 indexes | `idx_voters_removed` is for Voter List's `voters`; `idx_rate_hits_ts` is taken into 0001 |
| 0007 reasons | why a person may not vote: not used by Attendance |
| 0008 central pay | payment; no payment table |
| 0010 attendance erase | its rule is kept (see `trg_att_marks_no_delete`), as part of 0001 |
| 0011, 0012, 0015 | folded into 0001, see the table above |
| **0013 attendance purge, 0014 purge marker, `att_purge`** | **dropped on purpose** (PLAN-AT1 2a): a snapshot is frozen, so a person can no longer be withdrawn from under a mark, so the "delete the marks of a removed or purged voter" exceptions have no reason to exist. The only way to delete a mark is the Organizer erase |
| 0016 results, 0017 meetings, 0018 elections | other products; they read Attendance through the contract of slice A12, not through tables |
| 0019 snapshot dues, 0020 proxies | Voter List's. Attendance does not read dues or proxies (`weightMilli`, arrears and `proxiesFor` are ignored) |
| 0009 `societies.purpose` | replaced by `att_lists.source` |

## 3. What `att_people` holds

From **snapshot version 3** (`docs/snapshot-v3.json` and `docs/SNAPSHOT.md` of voter-list; made-up example `docs/snapshot-v3.example.json` of voter-list (here: `test/fixtures/snapshot-v3.example.json`)):

| Snapshot field | Column |
|---|---|
| `people[].emailId` | `email_id` (trimmed, lower case; the table refuses upper case) |
| `people[].name` | `name` (versions 1 and 2 have none: `''`) |
| `people[].unit` | `unit`, and `unit_key` (normalised by `unitKey`, `src/vendor/text.ts`) |
| `people[].capacity` | `capacity` (Owner, Co-owner, Tenant, Member, or NULL) |
| `people[].canAttend` | `can_attend` |
| not carried: `canVote`, `weightMilli`, `weightBasis`, `arrears`, `proxyFor`, `proxiesFor` | PLAN-AT1 section 3 "Not needed by Attendance" |
| `listId` | `att_lists.source_list_id` |
| `list.name`, `list.country`, `list.tzOffsetMin` | `att_lists.name`, `country`, `tz_offset_min` |
| `snapshotVersion`, `asOf`, `snapshotFingerprint`, `frozenList.fingerprint`, `frozenList.cutoffAt` | `att_snapshots.snapshot_version`, `as_of`, `snapshot_fingerprint`, `frozen_fingerprint`, `frozen_cutoff_at` |
| `issuedTo` | not stored (checked against the signed-in Organizer when the file is imported) |
| (derived) | `person_key = sha256(unit + "\n" + email_id)`, `src/person.ts`; a person who moves flat gets a new key |

From an **uploaded sheet** (`src/vendor/importer.ts`, as `uploadRoster` reads it in voter-list): `unit`, `name`, `mobile`, `email` become `unit`/`unit_key`, `name`, `mobile`, `email_id`; `source = 'upload'`; the snapshot row has no fingerprint. A snapshot person must have `mobile = ''` (a snapshot has none), which the table checks. `att_people.source` must equal the `source` of its `att_snapshots` row (composite foreign key), and an `att_snapshots` row's source must equal its list's.

## 4. The Organizer erase (decision D6), and what the audit chain keeps

**How the erase works despite the append-only triggers.** The triggers do not say "never delete"; they say "never delete unless the list is erased". `att_lists.erased_at` is the switch: `trg_att_marks_no_delete`, `trg_att_people_no_delete`, `trg_att_sessions_no_delete` and `trg_att_snapshots_no_delete` all have `WHEN (SELECT erased_at FROM att_lists WHERE id = OLD.list_id) IS NULL`. `src/erase.ts` builds one batch: first `UPDATE att_lists SET erased_at = ?, created_by = '', name = 'Erased list', country = ''` (the free text of the tombstone; id, source, source_list_id, verify_slug, tz_offset_min and created_at stay, and an erased list row accepts no further UPDATE), then a guard (a second erase fails with a 409 and changes nothing), then the deletes. The batch is atomic and is committed together with its signed audit line. `UPDATE` of marks and people stays refused even after the erase, and an erased list refuses any new row or update onto it (`trg_*_erased_ins`, `trg_*_erased_upd`). The list row stays as a tombstone (`trg_att_lists_no_delete`), so its link can answer "erased".

**Removed by the erase:** every mark, session, person (e-mail ID, name, mobile), snapshot row, membership (the staff e-mail IDs), member sign-in and sign-in code of the list, the mails recorded for it (and any mail without `list_id` addressed to one of its people), and the sign-in account (users, staff sessions, staff codes, staff mails) of each staff member who works on no other list. A person who also works on another list keeps their account. `test/erase.test.ts` dumps every table to text and searches it for each seeded address, name and free-text title, before and after.

**What the audit chain keeps, and why that is not personal data in the plain sense.** `audit_entries` is never changed or deleted, not even by the erase. Its entries hold: the list id, a sequence number, a time, a type, hashes and signatures, a private code in the `actor` (an HMAC of the e-mail ID with Attendance's own `PEPPER`, 12 hex characters), counts, fingerprints and ids. **No e-mail ID, no phone number and no name.** Three things make that so: `src/vendor/log.ts` refuses a payload that contains a whole e-mail or phone number; the table trigger `trg_audit_no_email` refuses any entry whose `entry_json` or `type` contains `@`; `verifyAudit` also compares the `ts` and `type` columns with the signed entry; and the callers write ids and counts, not names (the test `the chain keeps no e-mail address and no name` seeds names and addresses and searches the chain). Honest limit: a private code is **pseudonymous, not anonymous**: someone who holds the pepper and can guess an e-mail ID can test the guess. Names cannot be detected by a trigger; keeping them out is the callers' duty and is tested in `test/audit-chain.test.ts` and `test/erase.test.ts`, and will need a test per new log line type when the routes arrive (A5 to A8).

**INSERT OR REPLACE and UPDATE OR REPLACE.** SQLite fires the DELETE triggers of a row removed by REPLACE only when `recursive_triggers` is ON; it is OFF in bun:sqlite and in D1, and nothing here turns it on. So every guarded table (`att_lists`, `att_snapshots`, `att_people`, `att_sessions`, `att_marks`, `audit_entries`) is `WITHOUT ROWID` (no rowid exists to replace on or to move, and a statement that names `rowid`, `_rowid_` or `oid` fails; a rowid check in a trigger was rejected because `NEW.rowid` is -1 in a BEFORE INSERT trigger when none is given) and has a BEFORE INSERT trigger `trg_*_no_replace` that refuses a row conflicting on any declared unique constraint (primary key, UNIQUE, partial unique index), and the BEFORE UPDATE triggers refuse the conflicting UPDATEs. The triggers abort, so `INSERT OR IGNORE` and `ON CONFLICT DO NOTHING` also error on these tables (A5 must check first or catch it). **Addresses:** `users.email`, `sessions.email`, `otp_codes.email`, `mail_outbox.to_addr`, `memberships.email` and `att_people.email_id` have a CHECK (no ASCII upper case, no space/tab/newline at either end); non-ASCII letters are not checked (SQLite folds ASCII only), so A6 must lower-case with Unicode rules and NFC on write. Not guarded: `users`, `sessions`, `otp_codes`, `memberships` (no append-only rule; `sessions`, `otp_codes`, `mail_outbox` and `memberships` refuse an insert or update onto an erased list). Known limits: the audit chain does not show a removed tail unless the caller keeps an earlier head; names and obfuscated addresses in a payload are not detected by the database; `person_key` is not checked against sha256(unit, e-mail) and a `can_attend = 0` person can be marked at database level (the code must refuse both); the standing host seat is the `PERMANENT_HOST_EMAIL` setting (no column; A6).

## 5. Not done in this slice

Snapshot intake is A5 and sign-in with the routes of this slice is A6 (see CHANGELOG); the session and mark routes and `error-messages.ts` came in A7, and the upload list (a list with `source = 'upload'`, one `att_snapshots` row of `seq` 1 and no fingerprint) in A8 (src/roster.ts). `HttpError` is the existing `src/errors.ts`. Nothing is applied to any remote database; `bun:sqlite` stands in for D1 in the tests.

## 6. Local patches to vendored files (A8 fix rounds 1 and 2)

**Round 2 (audit B3, B4) adds, to `xlsx.ts` and `importer.ts`:** work limits (16 MB unpacked for all parts together instead of 30 MB for each part; 400,000 cells; 100,000 rows; 400,000 shared strings; 65,000 cell styles; 1,000 number formats), the date test once per number format, `unreadableCells` (cells that are an error, a formula with no saved value or a missing shared string), `attendHeadings` and `attendUnreadable`. **Differences in what is read, against the source:** a `<numFmt>` with `formatCode` before `numFmtId` is now found (the source's pattern needed the other order) so its date cells are dates; a number format code is cut to 200 characters before the date test; every cell is cut to 200 characters (the source kept all of it; in the attend column a cut value is refused); a file over a limit is refused where the source read it. A well formed sheet inside the limits gives the same rows (test/sheet-equivalence.test.ts).


Four vendored files are NOT byte for byte the source any more. The reason is the audit's B1 and B2: the source's patterns and cleaners took time that grows with the square of the input, so a 2 KB sheet or a 3 MB paste could hold a Worker for minutes to hours. Patching the files (not wrapping them) was the only way: the slow patterns are inside them. `VENDOR.lock` holds the new hash of each and its reason (`changed`), still beside the source's own hash (`sourceSha256`, unchanged); `check:vendor` still fails on any other edit; every changed place is marked `LOCAL PATCH` in the file; and a re-vendor must re-apply them (`scripts/write-vendor-lock.ts` carries the same notes). The patches go back to Voter List too (its reader has the same fault); until then this repo differs from it in these places only.

| File | What is different from the source | Behaviour for a normal sheet |
|---|---|---|
| `csv.ts` | `MAX_CELL = 200`; `parseDelimited` keeps at most 200 characters of a cell, dropping the rest while it reads it | same; only a cell longer than 200 characters is shorter |
| `text.ts` | `cleanName` and `cleanEmail`: leading and trailing runs taken off by loops (the patterns `^[...]+\|[...]+$` and `[.,;:]+$` were quadratic); `cleanEmail` checks the length before the e-mail pattern | same result (compared with the source's patterns on 4,000 random strings) |
| `xlsx.ts` | tags found by forward `indexOf` scans (`tags`, `openTags`, `region`, `textOf`, `valueOf`); number-format codes cleaned by `bareFormat`; the sheet id compared as text, not as a `RegExp`; each cell cut to `MAX_CELL`; the template writer is untouched | same rows, or the same message (compared with the source's reader, `test/stress/xlsx-reference.ts`, on 900 sheets) |
| `importer.ts` | heading brackets dropped in one pass; per-flat grouping without copying the group for every row; `normalizeRows` and `parseUpload` also return `badAttend` (every sheet row whose "Allowed to attend" cannot be read), which `uploadRoster` uses to refuse the upload | same rows and problems; one more field |

## 7. Old Voter List commits named in this repo, and the commit that exists here (A11)

**Why this table is here.** The history of the Attendance paths of Voter List (branch `split-source`, tip `de7723a`) is part of this branch: slice A1 merged it (merge `53227f5`, 28 of 82 commits kept, all with new hashes because personal author e-mails were rewritten). The full old-to-new list is `docs/split/commit-map.txt`. Commit messages, tests under `split/test/` and notes name old short hashes; commit messages cannot be edited, so this table is the way to find the commit each one means **in this repo**.

**How to read it.** `kept` means the old commit touched an Attendance path, so it exists here under the new hash. `dropped` means it touched none, so it has no commit of its own here; the value is its **nearest kept ancestor** (the last Attendance commit before it). `none` means no ancestor of it was kept: **there is no commit in this repo that stands for it, and none is invented.** A short old hash is the first 7 or 8 characters as written; the full old hash is in `docs/split/commit-map.txt`. A test (`test/version.test.ts`, "every old commit hash named ...") finds every old hash named in a commit message or a tracked file, and fails if one is missing from this table or maps differently from `docs/split/commit-map.txt`; it needs the full history (CI fetches it all).

| Old (as written) | Named in | New commit in this repo | Kind |
|---|---|---|---|
| `17bc7d1` | commit 9bcc025 | `f45d819bc97fada38dd878d5594fc4132222d155` | kept |
| `1d80cf49` | commit 2189bbb | `5bd77ca3b36b76f48a0e979bdf6a78b610b8d1fb` | kept |
| `1ec24618` | commit 76794c1, TEST-MAP.md, split/test | `2189bbb64ca7bf5152580c64eb0abc8a3ade6a81` | kept |
| `2bd234f` | commits 1c7fe26 and ae7ebfa, split/test | `b1a92a6e1903e6bee297461333fe8a1185cac96d` | kept |
| `2bd234f2` | commit 1c7fe26 | `b1a92a6e1903e6bee297461333fe8a1185cac96d` | kept |
| `2fd57cf` | split/test (0.3.11 and 0.3.12 notes) | `9ecd5485cd84c2a6b859d2fb37e0d7fef21e323a` | kept |
| `2fd57cf1` | split/test (0.3.11 and 0.3.12 notes) | `9ecd5485cd84c2a6b859d2fb37e0d7fef21e323a` | kept |
| `3906bcf` | commit 9bcc025 | `12582b4cd067f5d166432cad98e190f34e66b900` | kept |
| `7468a567` | commit 5909753 | `1c7fe260eb42dc68b63854290b642b8482eb998d` | kept |
| `7bad80f9` | commit 9ecd548 | `ec34b1d1e14e8cb96cac30581386d7014c902ada` | kept |
| `7d9abe3c` | commit 5bd77ca | `5909753d0dcf415f0a8142274440ec5447ee2901` | kept |
| `86394a1` | commit ae7ebfa | none (no kept ancestor) | dropped |
| `9a8f91a8` | commit ec34b1d, TEST-MAP.md, split/test | `6156f02c21c775ef92c3f04ab2a68f0dc7ef8664` | kept |
| `b69ea3da` | commit 6156f02, TEST-MAP.md, split/test | `76794c14eaa8aa751fc3466ad87c267e5203242c` | kept |
| `bdf06a7` | commit 1c7fe26 | `ae7ebfad2e97dbafcb01e3b5f62ed0ab19d346e8` | kept |
| `c93930d` | commit ae7ebfa | `9bcc025de688aeec11ac0e9c84b915c96e75d2af` | kept |
| `de7723a` | commit 53227f5, CHANGELOG.md, VENDOR.lock, docs/split/PATHS.md | `ab71252ea32ba1ebde46f39af328b54543f01e44` | dropped |
