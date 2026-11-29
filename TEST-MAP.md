# TEST-MAP: what became of the source attendance tests (slices A7 and A8)

Source: voter-list branch `split-source` (commit in `VENDOR.lock`), the five attendance test files that A7's and A8's scope touches: `attendance.test.ts`, `attendance-round7.test.ts`, `attendance-round8.test.ts`, `attendance-round13.test.ts`, `attendance-round15.test.ts`.
Every test of those files is listed with its line in the source. PLAN-AT1 section 5 asked for "every assertion about Attendance behaviour kept"; a table, not "unchanged".

Words: **kept** = same text, same assertions. **changed** = the behaviour asserted is the same, but the set-up or a database column differs (the reason is written), or the old input is no longer possible (said). **deferred** = belongs to a later slice, which has the code the test needs. **dropped** = the thing it tested no longer exists (said why, and what replaces it). **stays in Voter List** = tests Voter List behaviour.

How the ported files get their lists: `test/harness.ts` has the exports of the Voter List harness (`makeHarness`, `newList`, `enrolVoter`, `waiting`, `Jar`) built on the A5 intake and A6 sign-in. It stands in for the Voter List: `newList` imports a first made-up signed snapshot (it needs one person, so it holds one SEED person who may not attend: `list.seed@sample.example`, never counted or shown); `enrolVoter` stages a person; a call to `/api/lists/<id>/records/decide` (a Voter List route, answered by the harness, not by the router: a test pins that the router has no such route) approves the staged people and imports a newer signed snapshot through the real intake. Attendance sees only snapshots.

Counts of these 100 source tests: 15 kept, 50 changed, 28 deferred, 4 dropped, 3 stay in Voter List. (After A7: 3 kept, 38 changed, 52 deferred. A8 took 11 of the deferred: 4 kept, 7 changed. A9 took 13 of the 41 that were left, the page tests of round 7: 8 kept, 5 changed. Each row below says which.) The page tests of four more source files, which are not among the 100, are in the section "A9" at the end.
Ported files in this repo: `test/attendance.test.ts` (19 tests: 13 from A7, 6 from A8), `test/attendance-round7.test.ts` (39: 16 + 1 + 22 page tests of A9), `test/attendance-round8.test.ts` (13: 8 + 5, one of the 5 is new), `test/attendance-round13.test.ts` (3), `test/attendance-round15.test.ts` (5), plus the new `test/attendance-attacks.test.ts` (23, A7) and `test/roster.test.ts` (40: 36 from A8, the upload lists, no source test, and 4 from the A8 fix round 1; this line said 34 before, which was wrong), plus `test/sheet-stress.test.ts` (71: 61 in round 1, +10 worst accepted files in round 2) and `test/sheet-equivalence.test.ts` (5), both new in the A8 fix round 1, plus `test/attend-failclosed.test.ts` (37) and `test/sheet-limits.test.ts` (11), both new in the A8 fix round 2 (no source test; whole suite after round 2: 694 tests, 50160 expects, 32 files). `test/scan.ts` is copied from the source (used by the round 7 test; A9 made `filesUnder` return `/` paths on Windows). A9 adds `test/attendance-pages.test.ts` (19), `test/attendance-round5.test.ts` (5), `test/attendance-round6.test.ts` (4), `test/attendance-round14.test.ts` (7), the new `test/pages-flow.test.ts` (14) and `test/pages-attacks.test.ts` (19), one test in `test/attendance-attacks.test.ts` (now 24), and the helpers `test/page-dom.ts`, `test/page-run.ts`, `test/audit-text.ts`. Whole suite after A9: 785 tests, 52145 expects, 38 files; after A9 fix round 1 (`test/pages-races.test.ts`, 21): 806 tests, 52220 expects, 39 files.

Rules that CHANGED on purpose (each is in CHANGELOG 0.12.0 and the README):
1. **A session keeps the list it was made on** (M7). A person a newer file adds is not in an older session; a person a newer file leaves out (or who moves flat: a new person key, M2) cannot be marked and cannot mark in a session still open. A closed session shows everyone of its snapshot.
2. **One address normal form** (`addressOf`): a typed `mailto:...` or a trailing comma is no address here (the source's `cleanEmail` tidied it). Spaces and capitals are still tidied.
3. **No stranger sign-in** (A6): "signed in but not on the list" can only be someone on the file who may not attend.
4. **The audit line of a mark no longer carries the flat** (the source masked a phone-like or e-mail-like flat but kept others; a flat can hold a name, and the plan asks for audit lines without names).
5. **Every exported sheet cell that could start a formula gets a leading apostrophe**, also after white space or an invisible character (the source only did the plain case, in the CSV writer, which still runs second).
6. **An erased list is 410 on every route, before the role check**, for any signed-in staff person who still has a session (the source answered 410 only after a role was found). The erase deletes the sign-in of the list's own staff, so they get 401, not 410 (SECURITY.md, corrected in A8).
7. **A8: the upload list.** It is a new `att_lists` row (source `upload`) with its own `att_snapshots` row (seq 1) and `att_people` rows, never an addition to another list; `Allowed to attend: No` is kept (the source ignored that column); the e-mail ID is stored in the `addressOf` form; the template has five headings; the size of a file is checked before it is decoded; an upload list has a team like any other list.

### attendance.test.ts

| Source test (line) | What became of it |
|---|---|
| [attendance sessions] only the Organizer creates a session; bad input is refused (20) | changed: set-up through the harness (the harness stands in for the Voter List); assertions unchanged |
| [attendance sessions] a co-organizer marks present; a second mark for the same voter is refused, in the API and in the database (31) | changed: set-up; the raw INSERT uses the new mark columns (list_id, snapshot_id, person_key); assertions unchanged |
| [attendance sessions] a voter marks themselves only in an online session, with a verified e-mail ID (42) | changed: a stranger cannot sign in at all since A6 (no code is sent to an address that is not on the list), so "signed in but not on the list" is the seed person, who is on the file but may not attend; same code `not_on_list`; column names |
| [attendance sessions] a closed session takes no more marks; closing is written to the trail (60) | changed: set-up through the harness (the harness stands in for the Voter List); assertions unchanged |
| [attendance sessions] masking for a co-organizer; the public count carries no personal data; the audit trail has codes only and still verifies (69) | changed: the audit export route is a later slice, so the chain is read with `auditAll` and `verifyAudit`; the same words are searched for |
| [attendance sessions] only people on the list who may attend can be marked (84) | changed: `UPDATE voters SET can_attend = 0` becomes a newer snapshot that says it (`setCanAttend`); same two assertions |
| [Excel path for an organizer with no Vote] the template downloads as .xlsx and .csv with the voter list columns including the e-mail ID (94) | changed: the harness reads an answer as text, so the .xlsx is fetched straight from the router for its bytes; the template has five headings (ID, Name, Mobile, E-mail, Allowed to attend), not the source's eleven, and a test shows each is read (CHANGELOG 0.13.0); the .csv assertion is the source's |
| [Excel path for an organizer with no Vote] preview refuses rows with no e-mail ID and says why; upload makes a list that works for sessions and marks (100) | changed: the tables are att_lists, att_snapshots and att_people (the source's `societies` and `voters`); `/api/me` now lists the upload list (with `source: upload`), where the source kept it apart from the Voter Lists; the audit export route is a later slice, so the chain is verified with `verifyAudit`. Every other assertion is the source's |
| [Excel path for an organizer with no Vote] a sheet where no row has an e-mail ID is refused; a stranger cannot upload; a bad file is a clear error (120) | kept: same text and same assertions (409, 401, 400) |
| [attendance audit fixes (0.2.1)] erasing a list with sessions and marks works; a plain delete or update of a mark is still refused (129) | changed: the erase route is a later slice: the erase runs as `eraseListStatements` in one `commit` (as test/erase.test.ts does); mark columns; same assertions |
| [attendance audit fixes (0.2.1)] public attendance routes answer 410 for an erased list (148) | changed: `UPDATE societies` becomes `UPDATE att_lists`; same assertions |
| [attendance audit fixes (0.2.1)] title and place are capped and lose control characters (155) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [attendance audit fixes (0.2.2)] sign-in and self-mark answer 410 for an erased list (164) | changed: `UPDATE att_lists`; same assertions |
| [attendance audit fixes (0.2.2)] a title of 81 letters is refused by the code, and by the database (173) | changed: the raw INSERT into att_sessions has the new columns (list_id, snapshot_id); same assertions |
| [attendance audit fixes (0.2.2)] a voter cannot mark themselves more than 12 hours after the start; the team still can (180) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [attendance audit fixes (0.2.2)] a voter can still mark themselves exactly 12 hours after the start (189) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [attendance audit fixes (0.2.2)] an unknown country is refused, not given India time (196) | changed: the table is att_lists, not societies; same four assertions |
| [attendance audit fixes (0.2.2)] the roster preview needs a listed Organizer, like the upload (206) | changed: with sign-up closed, a person who is not listed and works on no list cannot keep a staff session at all (A6), so the 403 is shown with a co-organizer (known staff, not a listed Organizer); same assertions, and the real refusal of an unlisted person (401) is a new test in roster.test.ts |
| [attendance audit fixes (0.2.2)] a roster upload list: Voter List staff routes refuse it, attendance routes work; the name is cleaned and capped at 80 (217) | changed: the Voter List has no routes here, so its paths answer 404 because they do not exist (not because the list is an upload list); `/team` is left out of that list because Attendance has its own team routes and an upload list has a team like any other list (said in CHANGELOG 0.13.0); the name assertions are the source's |
| [attendance audit fixes (0.2.2)] migration 0011 can run twice (232) | dropped: migration 0011 is folded into migrations/0001_core.sql (MIGRATION-MAP.md); the 80-letter trigger is tested two tests above, and by test/schema.test.ts |

### attendance-round7.test.ts

| Source test (line) | What became of it |
|---|---|
| [1. the public session list of a Voter Li] a visitor who is not signed in sees the time, how, state and counts, but no title and no place (31) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [1. the public session list of a Voter Li] signed in with a code but not on the list: still no title and no place (43) | changed: the stranger of the source cannot sign in (A6); the seed person, signed in but not allowed to attend, is used; same assertions |
| [1. the public session list of a Voter Li] a voter who is on the list and signed in for this link sees the title and place; that answer is never cached (50) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [1. the public session list of a Voter Li] being verified for another list does not unlock this one (62) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [1. the public session list of a Voter Li] the staff pages still see every title and place (74) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [2. one e-mail ID marks one person in a s] the second flat of the same e-mail ID is refused with a plain message, and nothing is written (84) | changed: set-up through the harness (the harness stands in for the Voter List); the stored mark is read by `person_key` |
| [2. one e-mail ID marks one person in a s] the message explains the rule and the way out, in plain words (98) | kept |
| [2. one e-mail ID marks one person in a s] the database refuses it too, whatever the code does (106) | changed: the raw INSERT has the new mark columns; same three assertions |
| [2. one e-mail ID marks one person in a s] two requests at the same moment still give one mark (117) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [2. one e-mail ID marks one person in a s] two requests for the same flat at the same moment keep the old answer, already marked present, for an e-mail ID on one flat and for one on two flats (127) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [2. one e-mail ID marks one person in a s] the team is not held to the e-mail rule: an Organizer who is also on the list and marked themselves by e-mail code can still mark other people (138) | changed: the Organizer is put on the list BEFORE the session is made: a session keeps the list it was made on (PLAN-AT1 M7), a newer file does not add anyone to it. Same assertions. A new test in attendance-attacks.test.ts pins that rule |
| [2. one e-mail ID marks one person in a s] the team can still mark the other flat; another session allows one mark again; other e-mail IDs are not affected (151) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [2. one e-mail ID marks one person in a s] the same-moment close and the already-closed answers come from the one message list (163) | kept |
| [2. one e-mail ID marks one person in a s] migration 0012 can run twice (170) | dropped: migration 0012 is folded into migrations/0001_core.sql; the one-self-mark index and trigger are tested by test/schema.test.ts and by the mark tests of this slice |
| [3. the co-organizer's view: CSV, find bo] the session says which view it is: full for the Organizer, limited for a co-organizer (181) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [3. the co-organizer's view: CSV, find bo] the co-organizer's sheet is the limited view and says so in its column names and file name; the Organizer's sheet is as before (187) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [3. the co-organizer's view: CSV, find bo] a co-organizer finds a person by flat or member ID only, not by name; the Organizer can use both (202) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [3. the co-organizer's view: CSV, find bo] the page shows the limited view to a co-organizer, and the find box asks for a flat or member ID only (224) | changed: A9. The page runs on the fake page of `test/page-run.ts`; the list the page is given has this repo's shape (`source`, `verifySlug`) instead of `kind`, `link`; assertions unchanged (`test/attendance-round7.test.ts`, block "3. ... the page") |
| [3. the co-organizer's view: CSV, find bo] the page shows the full view to the Organizer, and the find box also takes a name (229) | changed: A9. The page runs on the fake page of `test/page-run.ts`; the list the page is given has this repo's shape (`source`, `verifySlug`) instead of `kind`, `link`; assertions unchanged (`test/attendance-round7.test.ts`, block "3. ... the page") |
| [3. the co-organizer's view: CSV, find bo] the page follows the view the server names, not the role: when they differ, the server's view is the one shown (234) | changed: A9. The page runs on the fake page of `test/page-run.ts`; the list the page is given has this repo's shape (`source`, `verifySlug`) instead of `kind`, `link`; assertions unchanged (`test/attendance-round7.test.ts`, block "3. ... the page") |
| [3. the co-organizer's view: CSV, find bo] when the answer has no view, the page follows the role (a co-organizer is shown the limited view) (238) | changed: A9. The page runs on the fake page of `test/page-run.ts`; the list the page is given has this repo's shape (`source`, `verifySlug`) instead of `kind`, `link`; assertions unchanged (`test/attendance-round7.test.ts`, block "3. ... the page") |
| [4. Hindi for the texts the server builds] the one list of server-built texts holds the modes, the upload reasons, the country names and every message, and each has Hindi (307) | deferred to A10: Hindi: the one list of server texts (src/error-messages.ts is here now; the Hindi file is not) |
| [4. Hindi for the texts the server builds] the mode texts the session views carry (modeText) are the ones in the list, each with its own Hindi (315) | deferred to A10: Hindi |
| [4. Hindi for the texts the server builds] a server message that is built in another file cannot slip in without Hindi: upload errors, code limits, conflicts, guards (323) | deferred to A10: Hindi |
| [4. Hindi for the texts the server builds] the messages a person meets when a title, place or list name holds a phone number have Hindi (335) | deferred to A10: Hindi |
| [4. Hindi for the texts the server builds] the count in the sessions table (3 of 10) and the country names show in Hindi (344) | deferred to A10: Hindi |
| [4. Hindi for the texts the server builds] the Hindi is real Hindi, not the English again (349) | deferred to A10: Hindi |
| [4. Hindi for the texts the server builds] no Hindi on a consent line: none of the added lines is about the Terms, agreeing, accepting, rules or permission, and the notice still has none (354) | deferred to A10: consent-line scan of hi.js |
| [4. Hindi for the texts the server builds] the Hindi consent scan catches each of its words: a Hindi line with any one of them fails the scan (360) | deferred to A10: consent-line scan |
| [4. Hindi for the texts the server builds] no Hindi key or value anywhere in hi.js is about the Terms, agreeing, accepting, rules or permission, so a Hindi consent line for any page cannot slip in (389) | deferred to A10: consent-line scan |
| [4. Hindi for the texts the server builds] a Hindi line changed after review is no longer exempt, and the English keys of hi.js have no my / mine / your / yours apart from the one allowed sentence (397) | deferred to A10: possessive words in hi.js |
| [4. Hindi for the texts the server builds] a fault inside the sheet reader or the decoder shows That file could not be read, never its own words; the reader's own messages still show, each with Hindi (404) | changed: every English assertion is kept (a fault inside the reader or the decoder gives "That file could not be read.", the reader's own message still shows). The source's crafted workbook (sheet id `((`, which the source's reader put into a regular expression, so the ENGINE answered) no longer makes a fault, because the reader now compares the id as text (A8 fix round 1, audit B1): it gets the reader's own plain message "The first sheet of the Excel file could not be found." and the "fault inside the reader" case is now a character reference that is no character (`&#x110000;`). The two `hasHindi` assertions need hi.js and are deferred to A10; this test also checks that the two size messages A8 adds are in UPLOAD_ERRORS |
| [4. Hindi for the texts the server builds] the list of lines for a native Hindi reader is exactly the lines added, in number and in words, so dropping one fails (417) | deferred to A10: Hindi |
| [4. Hindi for the texts the server builds] the pages use exactly the added page texts, and every one of them is in the page script (435) | deferred to A10: page texts |
| [5. my / mine / your / yours in text the ] the scanner finds each word, ignores other words, and allows only the one exact sentence (443) | deferred to A10: wording scan |
| [5. my / mine / your / yours in text the ] the literal scanner reads template literals properly, so a word inside ${ } cannot hide (449) | deferred to A10: wording scan |
| [5. my / mine / your / yours in text the ] no source file or page that builds text for people has one: src, functions, dev server, scripts, scripts of the pages and the pages (454) | deferred to A10: wording scan of every source file and page |
| [5. my / mine / your / yours in text the ] the notes the team reads have none: KNOWLEDGE.md, CHANGELOG.md, ASSUMPTIONS.md and README.md (docs/ holds working papers, not screen text, and is left out) (466) | deferred to A11: wording scan of the notes (docs) |
| [5. my / mine / your / yours in text the ] the live texts have none: every message, the modes, the upload reasons, the countries, the CSV sheets, the e-mailed codes and what the API says (470) | deferred to A10: wording scan of the live texts |
| [6. a failed first load shows a kind erro] ${P.name}: a ${status // "dropped connection"} answer shows the kind line and a Try again button; pressing it loads the page (521) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |
| [6. a failed first load shows a kind erro] a retry that fails again shows the line and the button again, and a later success loads the page (535) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |
| [6. a failed first load shows a kind erro] organizer page: the sessions of the chosen list failing to load also shows the line and the button (543) | changed: A9. The list the page is given has this repo's shape (`source`, `verifySlug`); assertions unchanged |
| [6. a failed first load shows a kind erro] voter page: the call for this e-mail ID failing (not 401) also shows the line and the button (554) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |
| [6. a failed first load shows a kind erro] a fault in the page itself (not an answer from the server) shows the same kind line and button, without the script's own words (559) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |
| [6. a failed first load shows a kind erro] the answers that already had their own page are unchanged: 401 opens sign-in, 410 says the list is closed, neither shows the retry (566) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |
| [6. a failed first load shows a kind erro] the error words are plain and kind: no my / your, and the line is in the message list (573) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |
| [6. a failed first load shows a kind erro] the voter page explains the one-person rule to an e-mail ID that is on more than one flat, and not to one that is on a single flat (578) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |
| [the voter page header] a signed-in voter sees the e-mail ID and a Sign out button, not the names of page parts (replaceChildren takes children, not an array) (592) | kept: A9. Same text, same assertions (`test/attendance-round7.test.ts`, `test/page-run.ts` holds the fake page) |

### attendance-round8.test.ts

A8 also added one test to this file that has no source line: a sheet upload stores the e-mail ID tidied (the sheet-upload piece of the source's test at line 96, which A7 had to replace).

| Source test (line) | What became of it |
|---|---|
| [1. the public session list shows no titl] a list made from an uploaded sheet: a stranger sees no title and no place, on both routes; time, how, state and counts stay (40) | kept: same text, same assertions |
| [1. the public session list shows no titl] a list made from an uploaded sheet: signed in with a code but not on the list still sees neither (50) | changed: a person who is not on the list cannot sign in at all (A6), so the person here is on the list but may not attend (the sheet says No under "Allowed to attend"); same assertions: neither title nor place is shown |
| [1. the public session list shows no titl] a list made from an uploaded sheet: a voter who is on it and signed in for its link sees the title and place, and that answer is never cached (56) | kept: same text, same assertions |
| [1. the public session list shows no titl] the team's own page of a list made from an uploaded sheet still shows the title and the place (66) | kept: same text, same assertions |
| [1. the public session list shows no titl] a Voter List is unchanged: a stranger sees neither, a voter who is on it and signed in sees both, the team sees both (72) | changed: set-up through the harness (the harness stands in for the Voter List); same assertions. A new test next to it checks the person who is on the file but may not attend |
| [2. an e-mail ID is one person however it] the e-mail ID is stored tidied by the enrol and upload paths: a staff add, a file import, a sheet upload and a voter's own enrolment (96) | changed: replaced: the source tested the tidy-up of four Voter List paths (staff add, file import, sheet upload, voter's own enrolment); here the one path is the signed snapshot, whose addresses are in the one normal form (A5), so the test shows the stored form and that the database refuses spaces and capitals |
| [2. an e-mail ID is one person however it] however the e-mail ID is typed (spaces, capitals, mailto:, a trailing comma, a +tag), it finds both of its flats (110) | changed: spaces, capitals and a +tag still find both flats; a typed `mailto:` or trailing comma is no longer tidied into an address (ONE normal form, `addressOf`, A6), so it finds nobody |
| [2. an e-mail ID is one person however it] a +tag is part of the e-mail ID: the same address without it is another person and is not on the list (120) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [2. an e-mail ID is one person however it] one e-mail ID marks one person in a session, however each try is typed; the same flat again is 'already present'; nothing is counted twice (127) | changed: the same, and the two typings with `mailto:` or a trailing comma are now refused as `not_on_list` (no address); the private code is still the same for every accepted typing |
| [2. an e-mail ID is one person however it] a row saved with spaces and capitals (an older row) still belongs to the signed-in voter: both flats show, and the second flat is refused (142) | dropped: an older row saved with spaces and capitals cannot exist: `att_people.email_id` is CHECKed (migrations/0001_core.sql). The rest of the test (both flats show, the second is refused) is kept in the test that follows the first one in the ported file |
| [2. an e-mail ID is one person however it] the team marks by flat: a team member's own e-mail ID is tidied for the private code too (155) | changed: set-up through the harness (the harness stands in for the Voter List); column names |
| [3. the public session list is cached onl] a request with no cookie at all may be cached for 30 seconds, and the answer varies by cookie (167) | deferred to A12: public cache rules: this router answers every request no-store |
| [3. the public session list is cached onl] a request that carries any cookie is answered private, no-store (an unrelated cookie, an old or wrong code cookie, a staff cookie, a voter who is not on the list) (175) | deferred to A12: cache rules |
| [3. the public session list is cached onl] a voter on the list, signed in, is answered private, no-store as before, and the cookie-less answer after it is still the public one (187) | deferred to A12: cache rules |
| [4. the version, the commit fields and th] package.json, version.json (top and newest entry), CHANGELOG.md and KNOWLEDGE.md name the same version (200) | deferred to A11: version |
| [4. the version, the commit fields and th] the commit fields are commits, the top one is the newest entry's, and no two releases name the same commit (0.3.3 and 0.3.2 did) (207) | deferred to A11: commit fields |
| [4. the version, the commit fields and th] each commit field is a commit of this branch's history (checked whenever the history is there) (218) | deferred to A11: commit fields |
| [4. the version, the commit fields and th] the newest entry names the parent of the commit that bumped the version (or the current HEAD while the bump is not committed yet) (227) | deferred to A11: commit fields |
| [4. the version, the commit fields and th] ASSUMPTIONS.md records the round 8 decision on the public list (235) | deferred to A11: ASSUMPTIONS.md |

### attendance-round13.test.ts

| Source test (line) | What became of it |
|---|---|
| [1. a second mark by the same e-mail ID t] a rival mark inserted just before the batch gives the plain answer, code one_per_email, and exactly one mark stays (27) | changed: mark columns; the family is on the list before the session is made; same assertions |
| [1. a second mark by the same e-mail ID t] a raw UNIQUE failure of the one-mark-per-e-mail index also gives the plain answer, not a 500 (33) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [1. a second mark by the same e-mail ID t] other failures are not hidden (39) | changed: set-up through the harness (the harness stands in for the Voter List) |
| [2. the freeze flow has plain confirm but] the page offers a Yes, freeze anyway button that sets the same fields, and no acknowledgement checkbox (48) | stays in Voter List: the freeze buttons of the Voter List page |
| [2. the freeze flow has plain confirm but] without the confirmation field the server still answers pending / warnings; with it true, the freeze goes through (55) | stays in Voter List: the Voter List freeze route |
| [3. README, ASSUMPTIONS and KNOWLEDGE do ] no wrong claim about a tick before sending, a tick that the person agreed, or a tick for consent (72) | deferred to A11: docs scan |
| [4. the version] the 0.3.8 entry stays, naming the head 1ec24618 it was built on (84) | deferred to A11: version and commit |

### attendance-round15.test.ts

| Source test (line) | What became of it |
|---|---|
| [1. the flat is frozen on the mark] a person moved to another flat keeps the old flat on a past session; a new session shows the new flat (22) | changed: the Organizer moves the person in the Voter List, which gives Attendance a NEW snapshot and a new person key (`moveVoter`); the past session keeps the old flat, a new session shows the new one; same assertions about the sheet and the people |
| [1. the flat is frozen on the mark] migration 0015 backfills a mark made before it, from the voter's flat, and marks stay append-only (40) | dropped: migration 0015 is folded into migrations/0001_core.sql: `unit_at_mark` is NOT NULL from the start. Replaced by a test that a mark with no flat is refused and that no update of a mark is possible |
| [1. the flat is frozen on the mark] no update of an existing mark is possible (52) | kept |
| [2. removing and re-adding a person who h] the marks stay, the flat on the marks does not change, and no second voter row appears (59) | changed: removal and return are two newer snapshots (`removeVoter`, `addBack`); the person keeps one row per snapshot, the mark and its flat stay. A second test pins that a person who is off the list cannot be marked meanwhile |
| [3. the version] 0.3.10 keeps its entry naming 9a8f91a8; migration 0015 is recorded (75) | deferred to A11: version |
| [3. the version] the documents toggle has no unused id, and the migration number is used once (81) | stays in Voter List: the documents toggle of the Voter List page and migration numbering |

### Other source attendance files (not read again for A7)

PLAN-AT1 section 5 classifies them; this slice did not change that:
- `attendance-pages.test.ts`, `attendance-round5.test.ts`, `attendance-round6.test.ts`, `attendance-round14.test.ts` §1-2: pages and scripts, **A9, done** (section "A9" below).
- `attendance-round5.test.ts`: its tests are page tests, a CSV test and a Hindi test (not the sign-in routes, as this line said before A9); A9 ported 5 of its 6, test 3 is A10.
- `attendance-round10.test.ts` §1-3 (purge of a withdrawn voter, undo with a mark), `attendance-round12.test.ts` §1, `attendance-round14.test.ts` §3, `attendance-round16.test.ts` §1-2: **stay in Voter List**. Round 10 §2b (a mark is deletable only through the purge) is replaced by "only when the list is erased" in `test/schema.test.ts` (A4).
- The version and commit tests of rounds 8, 10, 13, 14, 15, 16: **A11**.

### A9: the page tests (source files that were not read for A7)

Source: `attendance-pages.test.ts` (22 tests), `attendance-round5.test.ts` (6), `attendance-round6.test.ts` (4 tests: 2, 2b, 4, 5), `attendance-round14.test.ts` (9 tests; §1-2 are pages). The page tests of `attendance-round7.test.ts` (§3 page, §6, header) are in the round 7 table above (13 rows turned from "deferred to A9" into kept or changed). The pages run in two ways: the ported tests use the tiny fake page of `test/page-run.ts` (a stand-in for the shared helpers, as in the source); the new tests use `test/page-dom.ts` (the REAL helpers on a fake document, with the real router behind `fetch`). Words as above.

Counts of these 41 source tests (the 13 round 7 rows are counted above, not here): 16 kept, 18 changed, 4 deferred to A10 (Hindi), 2 stay in Voter List, 1 deferred to A11 (version). The files here hold 35 tests: 34 ported ones and one new one that replaces a Voter List test.

#### attendance-pages.test.ts (22) in `test/attendance-pages.test.ts` (19)

| Source test (line) | What became of it |
|---|---|
| [files] each page loads files that exist, has no inline script or handler, and is routed (39) | changed: the line that asked for `/assets/lang/hi.js` is gone until the Hindi file exists (A10); the rest is the source's |
| [files] no innerHTML, eval or string timers in the new scripts (51) | kept |
| [files] every address the new scripts call is a real route (54) | changed: ids are `lst_...`; the file-import route is added to the routes and to the needles; the rest is the source's |
| [wording] no my / mine / your / yours in any text of the new pages and scripts (73) | kept |
| [wording] no nickname and no host in text people read; names are only Name (77) | kept |
| [wording] no tick box, no 'I agree', and a plain notice line with a Terms link instead (83) | changed: there is no Terms page in this repo, so the link and the sentence that named it are gone; the test now asserts no tick box, no "I agree", NO link to terms, and the two new notice lines. Listed for the owner (CHANGELOG 0.14.0) |
| [wording] the button says mark present (91) | kept |
| [wording] no money, price, payee or payment text (96) | kept |
| [wording] no invented date or number is written into a page (100) | kept |
| [wording] the one allowed exception line is not needed here (103) | kept |
| [Hindi] every plain sentence has a Hindi key or pattern; consent lines have none (109) | deferred to A10: the Hindi file |
| [Hindi] running texts with a number have a Hindi pattern (115) | deferred to A10: Hindi |
| [Hindi] no Hindi line for the notice, and the Hindi text is not the English text (118) | deferred to A10: Hindi |
| [CSV] the Organizer gets everyone on the list, who is present and how, as a CSV file (141) | changed: set-up through the harness; the voter id is the person key |
| [CSV] a co-organizer gets masked names and e-mail IDs (152) | changed: set-up through the harness |
| [CSV] a person marked by e-mail code shows that way; a closed session still downloads (158) | changed: set-up through the harness |
| [CSV] every download leaves a row in the signed log, with counts and no personal data (168) | changed: the audit export route is a later slice, so the chain is verified with `verifyAudit` (as in `attendance.test.ts`); the same words are searched |
| [CSV] signed-out, a stranger and an unknown session are refused (178) | changed: set-up through the harness |
| [CSV] a cell that starts like a formula is defused; a list made from an uploaded sheet has the same CSV (184) | kept |
| [CSV] a closed and erased list gives no sheet (192) | changed: the erase is `UPDATE att_lists` (there is no `societies` table) |
| [API] the list picker shows Voter Lists and uploaded sheets with the voter link, and needs sign in (199) | changed: the answer has `source` (`snapshot` or `upload`) and `verifySlug` instead of `kind` and `link`; `countries` and the 401 are as in the source |
| [API] a signed-in voter sees only where this e-mail ID is on the list; signed-out is refused; a stranger sees none (210) | changed: the answer also holds `listSource`; a stranger cannot sign in at all since A6, so the "sees none" case is the seed person (on the file, may not attend) |

(Rows marked "changed: set-up" keep every assertion of the source; the change is how the list is made.)

#### attendance-round5.test.ts (6) in `test/attendance-round5.test.ts` (5)

| Source test (line) | What became of it |
|---|---|
| [round 5] 1. organizer sign-in page masks the e-mail ID after the code is sent (33) | kept |
| [round 5] 2. CSV cells that start like a formula are defused, in every column of the sheet (44) | changed: reads `src/vendor/csv.ts` (the source's `src/csv.ts`); same text and assertions |
| [round 5] 3. every server error message that reaches the page has a Hindi line (52) | deferred to A10: Hindi |
| [round 5] 4. the three organizer auth routes exist and are what the page calls (61) | changed: `routeTable` from `src/router.ts` (the source: `src/handler.ts`); same assertions |
| [round 5] 5. a 410 (erased or closed list) shows a plain closed message, not a blank page (68) | changed: the line that asked for a Hindi line of the message is gone until A10; the rest is the source's |
| [round 5] 6. the mark button and its screen have no your / yours / my / mine in visible text (76) | kept |

(The A7 table said this file was "sign-in routes, A6 (done)" and "its CSV part, A3 (done)". That was only partly right: its tests are page tests, a CSV test and a Hindi test; the sign-in routes are in `test/signin*.test.ts`, and these five are ported here.)

#### attendance-round6.test.ts (4) in `test/attendance-round6.test.ts` (4)

| Source test (line) | What became of it |
|---|---|
| [round 6] 2. every message in ERROR_MESSAGES has a Hindi line, and the server uses the list (30) | changed: the Hindi assertion is A10; the rest (the list is long, the country template is in it, `src/attendance.ts` has no message literal, every `ERR` value is in the list) is the source's. It found one literal (`Please sign in.`), now `ERR.signedOut` |
| [round 6] 2b. messages written in the page scripts, and the other server files, are all in the list (39) | changed: the files scanned are `src/auth.ts` and `src/router.ts` (the source: `auth.ts`, `handler.ts`, `store.ts`); `src/team.ts` has three messages for a team page that does not exist, pinned by name; Hindi is A10 |
| [round 6] 4. maskMail keeps only the first letter before @ when the domain has no dot (both pages) (44) | kept |
| [round 6] 5. each organizer table button says whose row it marks (52) | changed: the list the page is given has this repo's shape (`source`, `verifySlug`); same assertion |

#### attendance-round14.test.ts (9) in `test/attendance-round14.test.ts` (7)

| Source test (line) | What became of it |
|---|---|
| [1. no checkbox] the scan reads real files (11) | changed: it names this repo's files (`src/router.ts`, the two page scripts) |
| [1. no checkbox] no file holds a checkbox input (12) | kept |
| [1. no checkbox] the pattern is real: it catches each spelling (13) | kept |
| [1. no checkbox] the three old places use the helper and never read .checked (16) | stays in Voter List: the three places are Voter List pages (`organizer.js`, `organizer-work.js`), not copied. Replaced by a new test: the pages here never read `.checked` |
| [2. VL.toggle] role=switch, aria-pressed flips on click, ... (46) | kept |
| [2. VL.toggle] starts pressed, and takes its own words (55) | kept |
| [2. VL.toggle] the button keeps the 44 px touch target through .btn (59) | kept |
| [3. the documents-required value round-trips] (63) | stays in Voter List: the documents toggle of the Voter List page |
| [4. the version] the 0.3.9 entry names b69ea3da (74) | deferred to A11: version and commit |

(`filesUnder` in `test/scan.ts` now returns `/` paths on Windows: the scan test names files with `/`.)

#### New tests of A9 (no source test)

- `test/pages-flow.test.ts` (14): the pages used end to end. The Organizer signs in, makes a list from a signed file and from an uploaded sheet, with the preview, the refusal and the button that stays off; makes a session; marks; finds a person; closes; downloads the sheet. A co-organizer sees the limited view. A voter signs in, sees own rows, marks once, and on an uploaded list sees the label. An erased list shows a closed message. Every write carries `x-att: 1`.
- `test/pages-races.test.ts` (21, A9 fix round 1, no source test): stale answers on the pages. Holds an answer back, changes the page, lets the answer in. "Make the list" stays off after an edit during a check (fine rows and a bad "Allowed to attend"), after a second check, a sign-out, an edit during the make; late and out-of-order check answers are ignored; a double press makes one list; the make sends the checked body (file bytes at check time) even if the file is swapped without an event (B1). A refused make and a refused check clear the preview (N2). File import: another file chosen while one is read sends nothing, double press imports once, sign-out stops a late answer (N3). Open list, open session, sheet link, Mark present, Close (question open while the list changes), double press of mark and close, and the voter page double press: never to the wrong list or session.
- `test/pages-attacks.test.ts` (19): hostile text as text on every screen; no script can set HTML; the policy and headers (the file, and every answer of the API); no personal data on public pages; no third-party script; no terms link; no inline style; the CSRF header on every write route; the version and the release notes.
- `test/attendance-attacks.test.ts`: +1 (the audit search reads the entry content only). The audit search of three files no longer reads the signature (`test/audit-text.ts`).
