# OPEN-FINDINGS: everything that is still open, in one list (version 0.16.0; A12 changes the first table: see the note below it)

Built in slice A11 from the written audit reports of every slice (A1 to A10, with all their later rounds, and the older AT-2 and AT-3 audits), from the "Not done" lines of `CHANGELOG.md`, `README.md` and `KNOWLEDGE.md`, and from `ASSUMPTIONS.md`. The audit reports themselves are not in this repo; each line below names the audit and the finding it came from (for example "A9 r2 N1" is round 2 of the A9 audit, note 1) and says why it is judged open. **All audits ended in PASS, and no blocker is open in any of them.** Everything below is a non-blocking finding, something an auditor could not verify, or a thing nobody has built yet. Nothing is hidden: if a line is not here, it was either fixed (and the later round or the code shows it) or it was not found.

How this list was made: the last audit round of each slice decides what is still open, plus earlier non-blocking notes that no later round mentions again. A line marked **(not confirmed)** is one where the later state could not be decided by reading the repo.

## 1. Not built yet (named in the notes, owner or a later slice)

| Item | Where it is said | Slice or owner |
|---|---|---|
| ~~Cached public counts, the signed counts file and the present address~~ built in A12 (0.17.0); what A12 did not do is in docs/OUTBOUND.md section 6 | | done |
| The Voter List side of the plan (V1 snapshot version 3 is assumed to exist; V2 switching its readers; V3 removing its Attendance code) | PLAN-AT1 section 5 | not in this repo |
| An erase route and screen, and a retention job (the erase code `src/erase.ts` exists and is tested) | KNOWLEDGE "Open", ASSUMPTIONS D6 | no slice named |
| An audit export route and audit pages | KNOWLEDGE "Open", CHANGELOG 0.12.0 | no slice named |
| A screen for inviting co-organizers (the API exists) | README, KNOWLEDGE | no slice named |
| A hand-over of the Organizer to another person inside Attendance | CHANGELOG 0.10.0, `src/intake.ts` | no slice named |
| A written key-rotation plan for the pinned Voter List key | ASSUMPTIONS D5, `docs/SNAPSHOT-USE.md` | owner decision, before any live use |
| Terms (or a decision where to link); the pages have no terms link | README, ASSUMPTIONS | owner |
| A native Hindi reader for the 97 lines written here (and, ideally, the carried lines) | `docs/HINDI-NEW.md`, CHANGELOG 0.15.0 | owner |
| Hindi for the library messages, the e-mails, the sheet and the template | CHANGELOG 0.15.0 | no slice named |
| A `wrangler.toml`, a deployment, a release date | CHANGELOG 0.14.0 | owner |
| A run of gitleaks (or a similar full-history secret scan) on the filtered history; the audits used their own pattern scans, and the e-mail allow-list check is in CI | PLAN-AT1 D10, A1 N3, A2, A5 | owner / next slice |
| The tag `attendance-pre-split-0.3.12` that the plan asked for exists only in the scratch repo of the split, not here | A1 N1, `docs/split/PATHS.md` | owner |
| The old tests that test Voter List behaviour (rounds 10, 12, 13, 14, 16) sit whole, record-only, under `split/test/` | A1 N7, `TEST-MAP.md` | they stay in Voter List; deleting the copies here is not done |
| A test in a real browser (every page test runs on a fake page) | A9, A10 | no slice named |

## 2. Findings still open after the last round of each audit

### A1 (history split)
- N2: a "dropped" row of `docs/split/commit-map.txt` names the nearest kept ancestor, which after merges may not be the one a person expects; treat dropped rows as approximate (MIGRATION-MAP.md section 7 says what `dropped` and `none` mean).
- N5: about nine base commits carry the owner's real name (not an e-mail) as author with the no-reply address. Nobody has decided whether that is acceptable.
- N6: `docs/split/PATHS.md` still mentions the "scratch repo".

### A2 (skeleton and CI checks)
- N3: the vendor lock attests itself: editing a vendored file and its hash in `VENDOR.lock` together passes `check:vendor`.
- N4: `check-emails` ignores git-ignored files and `bun.lock`, and does not match `x@localhost` or `x@[ip]`.
- A2 N1: `check-vendor` ignores nested directories and files that are not `.ts`, `.js` or `.mjs`.
- A2 N2: `check-emails` skips any file that holds a NUL byte, so a deliberate bypass is possible (only UTF-16 is listed above).
- N5: `bun.lock` still names the workspace `attendance-quorum`.
- N8: `tsconfig.json` loads the DOM library for the whole project.
- N9: `check-no-cross-imports` does not cover `Bun.file` or `readFileSync` with `../`, `bun:*` modules or scripts inside HTML.

### A3 (sheet reader)
- `check:emails` does not catch an address inside a UTF-16 file.
- Voter List wording remains in the vendored importer (`voter_single`, `autoMarked`, "Authorized to vote", `ruleCode`); harmless, and a later slice must not treat `isVoter` or `autoMarked` as meaningful.
- The CSV export does not defuse a full-width `＝` or some other leading characters; Excel does not read them as a formula, per the auditor.
- `src/errors.ts` and `src/time.ts` are copies outside the lock; their drift is not watched (said openly in `src/vendor/VENDORED.md`).
- `scripts/write-vendor-lock.ts` hard-codes its CHANGED text and needs a clean source checkout to run again.

### A4 (schema, four rounds)
- r4 N1: with `foreign_keys=OFF` an unknown `list_id` is accepted; no route turns foreign keys off, and no later slice may.
- r4 N3: limits that stay and are documented (KNOWLEDGE, MIGRATION-MAP, SECURITY): a late staff session, code or mail with `list_id` NULL cannot be refused; a row moved off a live list before the erase is not found; `audit_entries` still accepts lines for an erased list; non-ASCII case and unusual white space are not checked by the database; `INSERT OR IGNORE` errors on the guarded tables; `memberships` is not guarded against REPLACE; `closed_at` must be set in the UPDATE that closes.
- r4 N5: the header of `0001_core.sql` says "no new row with an address", but the triggers on `att_snapshots` and `att_marks` are stricter; wording only.
- r1 N3 (audit chain): removing the newest entries is not visible unless the caller stores the head outside; names or disguised addresses inside a payload are the caller's duty.
- r1 N5: the database does not check `person_key` against `sha256(unit + "\n" + e-mail ID)`, and does not refuse a mark of a person with `can_attend = 0`; the code does.
- r1 N10: `PRAGMA foreign_keys = ON` at the top of both migrations has not been run through D1's migration runner.
- N9: a comment in `src/db-sqlite.ts` differs from the code.
- r1 N8 **(not confirmed)**: whether the standing host seat should have been a migration column; A6 chose the `PERMANENT_HOST_EMAIL` setting, and no written decision was found beyond that.

### A5 (snapshot intake)
- N1 (residual): the 7-day `issuedAt` limit only narrows the window. Within 7 days after a Voter List hand-over, a former Organizer's genuine file can still claim an unimported list here, and there is no hand-over in Attendance. SNAPSHOT-USE and CHANGELOG say part of this; it was not in this list.
- N4: the fingerprint is not injective for U+FFFD (a lone surrogate and U+FFFD give the same hash); no note in `src/vendor/VENDORED.md` yet.
- N6: a 5,000-person import (625 inserts plus 4 in one batch) has not been run on real D1.
- N7: the person key uses the squeezed unit text, so re-spelling a flat in a newer file gives the same person a new key (stated in KNOWLEDGE and in `docs/SNAPSHOT-USE.md` in A11).
- N8: `UPDATE att_lists SET name` and `UPDATE memberships SET status = 'removed'` are not blocked by a trigger.

### A6 (sign-in, six rounds)
- r6 N1: the `MAIL_*` settings accept 0 and `0x10` (read as 16); README says what each 0 does.
- r6 N2: the place share is a rolling 24 hours while the pools are a UTC day (README says so).
- r6 N3: a refused request (429 or 503) still uses its per-address, ceiling and place hits; a pool-capped request still uses a place slot (CHANGELOG, not README).
- r6 N5: the entry file must set `waitUntil` and `cf-connecting-ip`; `src/router.ts` falls back to the place "local" when the header is missing. Places are cheap to get with IPv6. `rate_hits` grows until purged (about one request in 20 purges). Real Cloudflare behaviour is unverified.
- r6 N6: the README sign-in paragraph is one very long line.
- Earlier A6 notes with no later change: r1 N8 (rate rows and audit lines keep the 12-hex private code after an erase; documented in `src/erase.ts`); r1 N9 (a body with no Content-Length is read fully before its length is checked); r1 N10 (logout deletes the session the token belongs to in either cookie slot); r2 N5 (a person re-added by a later file gets the old member session back, harmless); r2 N6 (`rate_hits` writes use up the D1 quota); r3 N1 (places cost nothing under IPv6); r5 N2 (the sizing sentence "members' pool = MAIL_DAILY_CAP minus 20" is exact only for a cap of 40 or more). r1 N5 (the "36 individually broken checks" claim cannot be reproduced) and r3 N7 and r4 N6 (test coverage of pool abuse) **(not confirmed)**.

### A7 (core)
- N3: after an erase the Organizer gets 401, not 410.
- N1 **(not confirmed)**: the CHANGELOG counts the redundant guards in the mark batch differently from the code; no count was recounted.
- N2: the database does not refuse a mark on a closed session (SECURITY says so plainly).
- N4: `listSessions` and the public lists run one or two queries per session (up to 200 and 100), which may meet D1's query limits on a free plan.

### A8 (upload, three rounds)
- r3: two co-owners sharing one e-mail in one flat (one Yes, one No) make the whole upload refuse; the Organizer must edit the sheet.
- r3: a repeated `<row r="2">` in a hand-made workbook leaves the first row's "unreadable" mark on the second, so a refusal can name an overwritten cell.
- r3: 400,000 cells include blank styled cells, so a sheet larger than about 6,000 by 66 is refused (documented).
- r3: a formula whose saved result is empty reads as Yes; an unknown heading, or a column after the 61st, is not read (documented).
- r3: CHANGELOG says 69 stress cases and the file has 71 tests.
- r3: the slowest accepted text case takes about 1.5 s of the 2 s limit (the test now retries; see CHANGELOG 0.16.0).
- Earlier: a person marked No still gets a sign-in code (documented); `cleanName` removes a leading "-" and the mutation of a `mobile` length bound was not shown to be killed **(not confirmed)**.

### A9 (pages, two rounds)
- N1: after a "Make the list" answer that arrives late, the list is made but the picker is not reloaded; a new check on the same input can make a second list of the same name.
- N2: after a list switch, the old list's buttons stay until the new list answers; a press goes to the old list shown, and a failed load keeps the old view.
- N3: a late answer for another session leaves `S.detail` stale; writes use the id of the session shown.
- N4: sign-out raises the epoch only after the logout answer, so a late answer in that short window can still draw.
- Round 1 notes unchanged: `dev.ts` sends no security headers and `/dev/code` has no Host check (a local developer machine only); API JSON carries no CSP; `style-src 'unsafe-inline'` stays; there is no HSTS in `public/_headers`.

### A10 (Hindi)
- N1: the Hindi is not read by a native reader; lines the auditor found stiff or unclear: the "no final list yet" line, the frozen-list line (can read as "closed"), the "signed in a way we cannot use" line and "those who cannot attend".
- N2: a text of 100,000 characters or more overflows the stack in `hindiOf` (not reachable: no page node holds that much).
- N3: `VL.busy` restores a button's text in the old language if the person switches language during a request (cosmetic).
- N4: a name or title exactly equal to a key (for example "India", "Cancel") is shown in Hindi (cosmetic).

### AT-2 and AT-3 (the quorum and check-in library)
- AT-2 r2: the first holder of a duplicated proxy is chosen by e-mail sort order, and README says only "first holder" (N1); on the weight basis a proxied principal whose unit was already counted is not a person for the floor and README does not say so (N2); `expectedProxyEvent` is checked on a version 2 file even when proxies are ignored (N3) and a white-space-only value is accepted (N4); `attempt` has no effect on the arithmetic (N5); `presentListHash` is an unsalted hash and personal data, and free text in `source` goes into the record (N6); `result.asOf` is the snapshot's date, not the meeting's (N7); a principal present remotely when remote is ignored still has their proxy counted (N8); action names such as `same_day_next_week` are law-shaped labels (N9). AT-2 r1 N7 (sparse `present` arrays skip holes silently) has no later mention.
- AT-3 N3: `effective` can show a proxy row whose holder has no row. AT-3 N4: `effective` does not collapse shared units, so a caller that sums it overcounts.
- AT-3: `countedHash` is an unsalted hash, guessable for small lists (documented); a proxy row whose holder has no row of their own keeps its stored mode and nothing counts it; earlier notes with no later mention: one stale row blocks the whole quorum when the register changes (fail closed), duplicate `present` entries merge `proxiesConfirmed` by union, rows have no integrity protection (the caller must keep them trustworthy), and `src/checkin.ts` uses a dummy holder address.

## 3. What the audits could not verify

Each of these was said by one or more audits; none has been done.
- **Real Cloudflare D1:** atomicity, batch size and statement limits, trigger and UNIQUE error wording, `PRAGMA foreign_keys` in the runner, `wrangler d1 migrations apply`, query limits (A4 to A8).
- **Real Workers and Pages:** CPU and the 128 MB limit, `waitUntil` and `cf-connecting-ip` being set, the https redirect, headers as Pages really sends them (the `_headers` file was only read), real Turnstile (A6, A8, A9, A10).
- **A real browser:** real `change` events on file and select inputs, FileReader timing, Turnstile, the Hindi switch (A9, A10).
- **Real mail:** how a provider treats an odd address, its daily allowance (A6 to A10). No mail was sent in any audit.
- **Native Hindi** meaning and tone (A10).
- **Real spreadsheets** from Excel, LibreOffice and Google Sheets; only hand-built files were used (A3, A8).
- **gitleaks and GitHub CI on ubuntu-latest:** the audits ran on Windows with bun 1.4.4 (A1, A2, A3, A5, AT-2). The CI file now fetches the whole history for the version tests; that has not run on GitHub either.
- **True parallel requests** across Worker isolates; only single-process concurrency was tested (A4 to A8).
- **Claims that were not checked:** "36 individually broken checks" (A6), "tests written first" (A6), several mutation runs (A4, A6) and the 22 older page tests, checked only by count (A9).
- **The signature of a Voter List file against the real Voter List service**, and what that service really issues; the library leaves the check to the caller (AT-2, AT-3).
- **The library values:** no real jurisdiction's quorum rules were tried against the parameters (AT-2, AT-3).

## 4. Found in A11 itself

- The notes had no `ASSUMPTIONS.md`, no `docs/SNAPSHOT-USE.md` and no version tests; they are added (see CHANGELOG 0.16.0).
- README and KNOWLEDGE used a possessive word about the library's caller (nine lines); reworded.
- Some factual sentences in README, SECURITY, KNOWLEDGE and MIGRATION-MAP were false or stale; each was corrected (CHANGELOG 0.16.0 lists them).
- Three tests used wall-clock time or a fixed wrong sign-in code and could fail by chance; changed (CHANGELOG 0.16.0).

## A12 (0.17.0), open
- A key rotation plan for the signing key that signs the counts file (it also signs the audit chain); readers pin one key.
- Small counts are exact for anyone with the voter link (as in the source); nothing hides "1 of 1".
- The public counts and the file have no per-place limit; the present route has one. Not run on real Cloudflare (cache and `Vary` behaviour there is not observed).
- V2 (switching Meetings, Elections and Results) is not done; the Voter List side was not re-read.
- A shared `SERVICE_KEY` for all callers; no rotation or per-caller key.

## AT-4, first slice (0.18.0), open
- The quorum is only a count of marks ("present of eligible"). A threshold from a meeting's rules is not set or checked here; it stays the caller's (the library, README).
- The screen keys a person on flat plus e-mail ID (the server's `person_key`), because one e-mail ID can be on several flats; it shows the e-mail ID and the flat but does not mark by e-mail ID alone.
- The 46 new Hindi lines (`docs/HINDI-NEW.md`, section 0.18.0) are not read by a native reader. A refusal that names a typed length is built from a pattern.
- The page was run only on the fake document of the tests (real scripts, real router, no real browser): focus, the held-key behaviour, the live region and the 44 px boxes are not observed in a real browser or with a screen reader. The held-key guard cancels a repeated key on "Yes" and puts focus on "No"; a browser that fires a click for a held Space on a focused button is not observed.
- The live count (0.19.0) rests in a hidden tab and polls counts only, but each poll still scans the list once (about one read per person). Needs a stored count (a migration) to go lower; not measured on the real database or for a list near the 6000-person limit.
- Whether a window can be changed for an online session that has already started is allowed (the Organizer may widen it after the start); it is logged but there is no "who changed it" screen.
- The window bounds (0 to 1440 and 15 to 2880 minutes) are this slice's choice; the owner has not confirmed them.
