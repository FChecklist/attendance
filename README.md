# attendance

Townhall Records: attendance product (separate repo).

## AT-2: quorum service (not released; this package is version 0.20.2)

A small, pure TypeScript library that works out whether a meeting or election has **quorum**. It reads an eligibility snapshot (version 1 or 2), the list of people who are present, and the quorum values you give it, and returns the answer **together with its working**, as a canonical record with a hash that can be written in a log.

> **This is a research tool, not legal advice.** It does not know any law. Every value (the share, whether proxies count, and so on) comes from you: typed from a rule pack, or entered by the Organizer. Please check them against the rules that apply to the caller, ideally with a local lawyer.

### What it does

- `needed = ceil(total x share)` on the basis you choose: **weight** (`weightMilli`, each unit counted once) or **persons**.
- **Strict** ("more than") means present must be more than the exact share. `needed` is the rounded-up figure; `minimumPresent` is the least present that meets the rule (for a strict share that is exact, it is `needed + 1`).
- A **cap** limits what one holder (own plus proxies) may count, as a share of the total, rounded down.
- **Proxies** counted or not; **remote** counted or not; an optional **least number of persons**.
- **Repeat meetings**: you say whether this is the `first` or the `repeat` attempt and give that meeting's own values. When quorum is not met you get back the `onFailure` value the caller gave (`adjourn`, `same_day_next_week`, `proceed`, `dissolve_if_requisitioned`) **as data**. Nothing is carried out.
- **A person counts once.** A principal who is present wins over their proxy. A person listed twice counts once. People who may not attend, have no vote, or are not on the snapshot are **reported**, not silently dropped (`report`).
- **Exact arithmetic**: `BigInt` and fractions (`{ num, den }`). No floating point decides `met`.
- **A missing value is a plain question**, never a default. A wrong value is refused with a plain reason.
- Packs give notice and quorum as text with `confirm`. This library never turns that text into numbers: you pass typed numbers, and (if they came from a pack) the pack text plus `confirmedByOrganizer: true`.

```ts
import { computeQuorum } from "./src/index";

const out = computeQuorum({
  snapshot: { data: snapshotJson, verifiedByCaller: true }, // see "What you must verify"
  present: [{ emailId: "ana@example.com", mode: "in_person", proxiesConfirmed: [] }],
  expectedProxyEvent: "ev-2026-agm", // required when proxies are counted from a version 2 file
  params: { attempt: "first", basis: "weight", percent: { num: 1, den: 4 }, strict: false, cap: "none",
            proxies: "count", remote: "count", floorPersons: "none", onFailure: "adjourn",
            source: { kind: "organizer" } },
});
// out.ok === true: out.result { present, needed, minimumPresent, total, met, reason, personsCounted, floorPersons, basis, failureAction, asOf }
//                  out.record { record, canonical, hash }   (the hash is what you write in a log)
//                  out.report [ who was not counted, and why ]
// out.ok === false: kind "question" (something is missing) or "refused" (something is wrong)
```

### What you must verify (this library does not)

**It does not check the snapshot's signature or fingerprint.** It has no trusted public key, and a key taken from the file itself would prove nothing. It checks the file's *shape* and that it agrees with itself (counts, duplicates, one weight per unit). Before calling it, **you** must:

1. hold the list's public key from the list service, not from the snapshot;
2. recompute `snapshotFingerprint` (sha256 of `voter-list/snapshot/v<version>`, a new line, and the canonical JSON of every field except `snapshotFingerprint` and `signature`);
3. verify `signature.sig` (Ed25519) over `voter-list/snapshot-sig/v<version>`, a new line, `listId`, a new line, `snapshotFingerprint`;
4. refuse an unsigned file, another version, or another key.

Then pass `verifiedByCaller: true`. Without it the call is refused. The record says the signature was "not checked by this library; the caller said it verified the fingerprint and signature".

### Choices worth knowing

- The **record holds no e-mail IDs** (counts, the working, and a hash of the present list). The names of people who were not counted are in `report`, for the Organizer's screen only. **Treat `presentListHash` as personal data:** it is an unsalted sha256 of the present list, so for a small list anyone can confirm a guess by hashing likely addresses. Free text you put in `source.label` or `source.text` is copied into the record unchecked, so keep personal data out of it.

**What the record binds about who was counted.** `working.countedHash` is a sha256 over the exact set of people counted in their own right and the principals counted through a proxy, each principal together with the holder it was counted for (every e-mail ID is itself hashed first; no address is in the record). The same counted set in any order gives the same hash; a different person, or the same principal counted for a different holder, gives a different hash, even when the weights are equal. `countedOwn` and `countedProxies` give the two counts. **Like `presentListHash`, these hashes are unsalted, so for a small list anyone can confirm a guess by hashing likely addresses. Treat them as personal data.**
- Only people who may **vote** are in the total. Version 1 files carry no proxies, so "proxies count" with a version 1 file is refused.
- A principal present remotely when remote does not count: their proxy still stands.
- On the weight basis a unit counts once even if several people of the unit are present.
- The cap on one holder is a share of the total, rounded down. (The older line A "cap" lowered the number needed; this one limits a holder. They are different rules.)

### Proxy holders

A **holder** is a person who is on the snapshot, may attend, is present (in person, or remotely when remote counts) and holds proxies. A holder **need not have a vote of their own**: a present person with no vote can hold proxies, and those proxies count when proxies are counted (they add to the total of present, and the cap still applies to what one holder counts). A holder who cannot be counted (they may not attend, or joined remotely when remote does not count) has their proxies reported as `proxy_holder_not_counted`, with the reason. A principal must be on the snapshot, able to vote, not present in their own right, and **confirmed by the holder** (see below).

**Which proxies the holder confirmed.** A present entry may carry `proxiesConfirmed`: the principals the holder confirmed they are present for. Only a proxy the snapshot shows for that holder may be named; naming any other is **refused** and nothing is counted. A proxy shown on the snapshot but not in the list is **not counted** and is reported as `proxy_not_confirmed`. An empty list means none was confirmed. **If proxies are counted and a holder who holds proxies on the snapshot has no `proxiesConfirmed` at all, `computeQuorum` returns a question** (`present.proxiesConfirmed`) instead of a result. We chose the question over keeping the AT-2 meaning ("every proxy the list shows counts") because that meaning silently counts a proxy the holder declined, which is a wrong result; a question can only delay an answer. This is a change for AT-2 callers that count proxies: add the list (pass the snapshot's proxies if that is truly what you mean). It is not needed when proxies are ignored, when the holder holds no proxies, or when the holder is not counted anyway.

### The meeting the proxies belong to

A version 2 file's proxies belong to one meeting (`proxyEvent`). Whenever proxies are counted from a version 2 file you must pass `expectedProxyEvent`: if it is missing you get a **question**; if it differs from the file's, the call is **refused**.

### The least number of persons

`personsCounted` is the number of people **here** (in person, or remotely when remote counts) who may vote, each once. **Two people of one unit are two persons**, even though the unit's weight counts once. A person with no vote is not counted as a person. Whether people **represented by a proxy** also count as persons is a rule for the caller to state, so it is a required value, `floorProxied` (`"count"` or `"ignore"`), whenever `floorPersons` is set and proxies are counted (a question if missing). It is not used, and not asked for, otherwise.

### Reading the result

`met` is true only when the share is met **and** the least number of persons is met. When it is not met, `reason` is `"share"`, `"floor"` or `"share_and_floor"`. `present >= needed` with `met: false` is possible: for a strict exact share `minimumPresent` is `needed + 1`, and for a floor `personsCounted` is below `floorPersons`. Very large valid values do not throw: the informational product in the record (`exactShareTimesDen`) is a string, and a snapshot whose total is too large to report exactly is refused with a plain message. Unknown keys in `params` are refused (a misspelt name would otherwise be silently dropped).

### Differences from line A

Line A is the older attendance quorum code. This library differs from it, on purpose:

- **Strict:** line A folds strictness into `required` (+1). Here `needed` is the plain rounded-up figure and `minimumPresent` carries the +1.
- **Cap:** line A lowers the number required. Here the cap limits what one holder (own plus proxies) may count.
- **Adjourned meeting:** line A uses `noQuorum` or `minFlats`. Here a share of 0 plus `floorPersons` does the same job.
- **Unset quorum:** line A throws. Here it is a question.
- **Percent 0:** line A treats 0 as unset. Here 0 is a value you can give.
- **Basis:** line A counts "flats". Here the basis is `weight` or `persons`, and a unit counts once only on the weight basis.

### What is not done

- **No route, no deployment.** The quorum and check-in library keeps nothing and is not served. The database schema of A4 (below) is not used by it yet and is not deployed.
- No signature or fingerprint check (above), and no check that `weightBasis` agrees with the caller's `basis` (the snapshot's `weightBasis` is still null).
- Arrears are not used (`canVote` is taken as final).
- No notice checking, no majority or ballot counting, no reading of rule packs.
- No release: the release date in `version.json` is blank.

## AT-3: proxy-aware check-in (added in version 0.6.0, not released; this package is version 0.20.2)

A second pure library in the same package. A holder checks in **once** for themself and for each valid proxy, and each person is counted with their own weight. It does not know any law and keeps no limit of its own: **who may be checked in for whom comes from the voter list's proxy register** (snapshot version 2, `proxiesFor`, for the one named meeting event). A proxy that has expired or been revoked is simply absent from the file, so it is never offered. Same warnings as above: research tool, not legal advice; you verify the snapshot signature (`verifiedByCaller`).

```ts
import { offerCheckIn, confirmCheckIn, presentFromRows, computeQuorum } from "./src/index";

const ctx = { snapshot: { data: snapshotJson, verifiedByCaller: true }, eventId: "ev-2026-agm", holder: "ana@example.com", rows: storedRows };

// Step 1: what can be offered (nothing is recorded, nothing is preselected)
const o = offerCheckIn(ctx);   // o.offer.self, o.offer.proxies[], o.offer.notOffered[] (each with a plain reason)

// Step 2: the holder confirms an explicit list and says how they are attending
const r = confirmCheckIn({ ...ctx, mode: "in_person", confirm: { self: true, proxies: ["ben@example.com"] } });
// r.ok: r.newRows (append these), r.alreadyRecorded, r.instructions, r.messages
// r.ok === false: kind "question" (something is missing) or "refused" (something is wrong; nothing was recorded)

// Quorum: the effective rows become the `present` list computeQuorum takes
const p = presentFromRows({ snapshot: ctx.snapshot, eventId: ctx.eventId, rows: allRows });
const q = computeQuorum({ snapshot: ctx.snapshot, present: p.present, params, expectedProxyEvent: ctx.eventId });
```

### Rows

`{ eventId, emailId, mode, viaProxy, heldBy, unit, weightMilli }`. A holder's own row has `viaProxy: false` and `heldBy: null`; a proxy row is for the principal, with `viaProxy: true`, `heldBy` the holder and `mode` the holder's mode (`in_person` or `remote`). Rows are **append-only**: this library never deletes or edits one, it only returns new rows and instructions. Suggested unique keys for the caller's storage: one own row per (`eventId`, `emailId`, `mode`), and one proxy row per (`eventId`, `emailId`, `heldBy`).

### What the rules are

- **The meeting event id is required** (missing is a question). A version 2 file made for another meeting is refused, and so is a recorded row of another meeting.
- **Step 1** offers the holder's own check-in (if the list says they may attend) and each proxy in their `proxiesFor` that is not blocked. Not offered, each with a plain reason: the holder may not attend; the principal is not on the list, has no vote, or is present **in person**; someone else is already checked in for them; a proxy to oneself. A principal who checked in **remotely** does not block the proxy (only in person wins); the offer says so.
- **Step 2** takes `confirm: { self, proxies }`, both required. Nothing is preselected and nothing is added that was not confirmed. If any confirmed entry was not offered, the **whole** check-in is refused and nothing is recorded. Checking in for others needs the holder to be checked in too (now, or already). Addresses are compared trimmed and lower-case; repeated ones count once.
- **Idempotent.** A repeat adds no second row (`alreadyRecorded`). Remote first and then in person adds one in-person row (in person wins). Two holders cannot both record the same principal: the second is not offered, and stored rows that hold two are refused.
- **A principal who is present in person wins.** If they check in after their proxy was recorded, you get their new own row and two instructions: `proxy_row_superseded` (keep the row, treat it as set aside) and `revoke_proxy_in_voter_list` (revoke that proxy in the voter list). The library only returns them; it changes nothing. Repeating the check-in adds no row but repeats the instructions, because the superseded row stays on record (append-only); stop acting on them once you have revoked the proxy. A principal who arrives **remotely** is recorded but their proxy row is not set aside.
- **A holder with no vote** may attend and may hold proxies: their own row has weight 0. **A holder who may not attend** is offered nothing. **A version 1 file** has no proxies: only the person themself is offered, with a note.
- **A proxy that is not on the voter list any more** (revoked or expired, so absent from a newer file) no longer stands: its row is kept but listed under `ended`, and another holder may then be offered that principal.
- **Tampered input is refused**: rows with a changed weight or unit, unknown or missing fields, a person not on the list, a bad holder link, two holders for one person, or a list that fails the file checks.

### Using it with quorum

`effectiveRows` returns the rows that stand (`effective`), the proxy rows set aside (`superseded`) and the ended ones (`ended`). `presentFromRows` turns them into the `present` list that `computeQuorum` takes: one entry per person who checked in themself, in person over remote. Every entry **always** carries `proxiesConfirmed`: exactly the principals that holder has a standing proxy row for (empty when none). Principals who are present in person (superseded rows) or whose proxy is no longer on the voter list (ended rows) never appear in it. Principals are not listed as present themselves: `computeQuorum` counts only the confirmed proxies for a present holder, according to **the caller's** parameters (proxies, remote, cap, least number of persons). The tests check that the two libraries agree for every combination of proxies, remote, basis and cap, in a random property test and in worked cases.

**Only the quorum figure is authoritative.** `result.present` (and `record.working.holders`) is the answer. It is **not** the sum of the weights of the effective rows from `effectiveRows`: two people sharing one unit count the unit once; a holder with no own row (or who may not be counted) brings no proxy; a cap limits a holder with their proxies; and rows that are superseded or ended do not stand. Do not add up rows to get a quorum; call `computeQuorum`.

**A proxy row's mode follows the holder's own row.** The holder is the one attending. If the holder's own row is in person and a proxy row they made earlier says remote (they came in person later), `effectiveRows` shows the proxy row as in person (corrected). A proxy row that says in person while its holder is only recorded as remote can happen (a remote holder later adds a proxy and asks for in person without confirming themself). It is **never refused**: the row is read as the holder's mode (remote), so a proxy is never counted more favourably than its holder. When a holder recorded as remote asks for `in_person` with `self: false`, we keep them remote, the new proxy rows are remote, and a plain message says so; to be recorded in person they check in again with `self: true`. A holder with no own row is left alone, and `presentFromRows` already warns about that case.

**A proxy the holder did not check in for is not counted.** `presentFromRows` also lists each such proxy in `warnings` (`proxy_not_checked_in`, information only, and `computeQuorum` reports it as `proxy_not_confirmed`); it does not change the voter list file. A proxy row whose holder is not checked in is warned about too (`proxy_holder_not_checked_in`) and quorum does not count it.

### What AT-3 does not do

- The library files (`src/quorum.ts`, `src/checkin.ts`) have no route, no storage, no screen and no deployment of their own; no clock, so rows carry no time. The caller's storage adds the time and enforces the unique keys above.
- It does not revoke anything. Revoking a superseded proxy in the voter list is for you to do; it only tells you.
- It does not check the snapshot signature (see above), and does not work out when a proxy expires: that is already done in the file.
- It does not carry a limit on proxies per holder: the register's limit shows as the proxies in the file.
- No release: version 0.18.0 has a blank release date in `version.json`.

### Develop

```
bun install --frozen-lockfile
bun run typecheck
bun run test
```

## Database schema (A4, not deployed)

`migrations/0001_core.sql` and `0002_memberships.sql` are Attendance's own database (Cloudflare D1 / SQLite): sign-in tables, `att_lists`, `att_snapshots`, `att_people`, `att_sessions`, `att_marks`, the signed `audit_entries` chain and `memberships`. There is no payment table. `MIGRATION-MAP.md` says which voter-list migration each piece came from. `src/db.ts`, `src/db-sqlite.ts` (bun:sqlite stand-in used by the tests) and `src/audit.ts` are copies of the voter-list files. `src/erase.ts` lists the statements of the Organizer erase; no route calls it yet. `src/intake.ts` now reads a verified snapshot into `att_lists`, `att_snapshots` and `att_people` (A5, below).

## Snapshot intake (A5, not deployed)

`importSnapshot` (`src/intake.ts`) turns a signed Voter List snapshot into an Attendance list. The Voter List public key is **pinned** in the setting `SNAPSHOT_PUBLIC_KEY`; a file signed by any other key, changed after signing, unsigned, or with a field the schema does not know is refused. Only a **version 3** file is taken, and only when the signed-in e-mail is the one it was `issuedTo`. Versions 1 and 2 verify (`verifySnapshot`) but are refused for the intake: they say nobody was issued to, and carry no list name. The same file twice changes nothing; a newer file is a new snapshot and old sessions keep their own people; an older file is refused; a later file for the same list must come from the same Organizer; an erased list takes nothing. The audit line `snapshot.imported` holds the fingerprint and a count, no address and no name. `fromSnapshotRoute` is the handler for `POST /api/attendance/lists/from-snapshot`; the router (`src/router.ts`, A6) mounts it behind sign-in. A snapshot file is personal data (names and e-mail IDs): never commit one (`*.snapshot.json` is ignored; the test files are made up).

## Sign-in and routes (A6, not deployed)

`src/router.ts` answers the sign-in, team and snapshot-import routes (CHANGELOG 0.11.0 lists them; the attendance routes of A7 are in the next section). Staff (Organizer, co-organizers) sign in by e-mailed code; a voter signs in on the list's link, and only if their e-mail ID is on the NEWEST snapshot of that list (a person a newer file removed gets no code, cannot use one, and loses their session). Staff must be an active member of a list, the host seat or on `ORGANIZERS`; a person removed from every list is no longer known. Only wrong tries are counted (10 per code, 4 per code from one place, 8 an hour per place and address, 400 verifies an hour per place (`VERIFY_IP_HOUR`), 150 code requests an hour per place (`OTP_IP_HOUR`)); code requests are limited per address AND place (4 an hour, 8 a day), so one stranger at one place cannot use up the person's REQUESTS at another place, and a request never makes a live code stop working (but see the mail pools below: a stranger CAN stop the mail). Only a ceiling against mail bombing is shared by all places (15 codes an hour, 30 a day per address); a stranger at 4 or more places can still reach it and make the person wait, and people behind one shared address (a hall's wifi) share their place's limits. An address with a trailing dot before the @ or a domain label starting or ending with `-` is refused, and a signed file holding one is refused whole. **Mail pools and sign-in numbers (B4, B5, B6; every limit is a setting with a checked default; unset, blank, junk, negative or non-finite values fall back to the default).** Codes cost mail, and mail is limited for the whole service, per UTC day. Defaults: `MAIL_DAILY_CAP` 80 = a staff pool of 20 (`MAIL_STAFF_RESERVE`; Organizer and co-organizer codes) + a members' pool of 60 (voter codes). One PLACE (a keyed hash of the caller's IP, i.e. one network) may make at most **30 member code REQUESTS** and **8 staff code REQUESTS** in any rolling 24 hours (`MAIL_PLACE_MEMBER_DAY`, default half the members' pool; `MAIL_PLACE_STAFF_DAY`). **The place share counts every request that passed address validation and the per-address limits, for a known and an unknown address alike, and it is never given back** (not for an unknown address, not when mail is capped, not when sending fails): that is on purpose, so the share can never tell anyone whether an address is on a list (B6). **So a mistyped address uses one share**, a retry uses one, and the 31st request of a network in 24 hours (the 9th for staff) is told 429 whoever it asks for. One LIST may use at most `MAIL_LIST_DAY` mails of the members' pool (default and ceiling: the whole pool). **What this means with the defaults, in plain numbers:** (1) from ONE network (a hall's wifi) at most **30 voters can sign in in 24 hours if nobody mistypes** (every typo or repeat takes one of the 30), and a team of at most **8 hosts**; the 31st request (9th for staff) is told 429 and can be made from another network; (2) in all, at most **60 voter code mails a day** across every list and network (and 20 staff code mails); (3) two networks (30 + 30 requests for KNOWN voters) use up the whole day's members' mails, and 3 networks (8 + 8 + 4, known staff IDs) the 20 staff mails; from then until 00:00 UTC no code is mailed from that pool, and the answer is said plainly (503 `mail_capped`, "Sign-in codes by e-mail are used up for today"), the same for a known and an unknown address; (4) **nobody gets in by it**: draining a pool only stops mail, and a person who already holds a live code can still use it; (5) **a stranger on the same network can use up that network's share for everyone on it** with 30 requests of made-up addresses (8 for staff), until their slots are 24 hours old; the others use another network (mobile data), or the operator raises the share. **Before a meeting larger than 30 voters from one network (or 60 in all) the operator must raise `MAIL_DAILY_CAP` AND check the mail provider's own daily allowance** (the service cannot send more than the provider allows). Sizing: the staff pool is `MAIL_STAFF_RESERVE` (20), but never more than half of `MAIL_DAILY_CAP`, so **members' pool = `MAIL_DAILY_CAP` minus 20 holds only from a cap of 40**; below it the staff pool is half the cap rounded down (cap 30: staff 15, members 15; cap 1: staff 1, members 0). The default place share is half the members' pool, in requests. **For a hall of 100 voters on one network, when up to 10 requests may be typos or repeats (110 requests), use `MAIL_DAILY_CAP` 240** (members' pool 220, place share 110; with 238 the share is 109 and the 110th request is refused; tested in test/signin-b6.test.ts), or set `MAIL_PLACE_MEMBER_DAY` directly. Lower `MAIL_LIST_DAY` only to stop one list taking the whole pool from others. **Two clocks:** the place share is a ROLLING 24 hours (a slot is free again 24 hours after it was taken); the pools and the list share are the UTC day (they restart at 00:00 UTC). **A setting of 0:** `MAIL_DAILY_CAP=0` stops all mail (503 "used up for today" for everyone); `MAIL_STAFF_RESERVE=0` gives staff no pool (staff cannot sign in; the members get the whole cap); `MAIL_PLACE_MEMBER_DAY=0` or `MAIL_PLACE_STAFF_DAY=0` refuses every request of every place with 429 (members or staff); `MAIL_LIST_DAY=0` is read as 1; `OTP_IP_HOUR=0` and `VERIFY_IP_HOUR=0` are not accepted and fall back to 150 and 400. Numbers are rounded down (`2.7` is 2) and read as JavaScript reads them (`1e3` is 1000, `0x10` is 16). **Per network per hour** (all limits together, one voter = 1 code request + 1 code check): 150 code requests (`OTP_IP_HOUR`) and 400 code checks (`VERIFY_IP_HOUR`) an hour, so at most **150 voters an hour from one network** (fewer if people mistype: every request counts, also a typo), and a hall of 100 fits in one hour once the pool and the place share allow it (tested: 100 starts + 100 verifies from one network, test/signin-b5.test.ts; 110 requests with 10 typos, test/signin-b6.test.ts). **Places are cheap:** a place is one IP address, so someone with an IPv6 range or a few proxies has as many as they want; these numbers make draining a pool cost a handful of requests a day, they do not make it impossible, and one meeting can be crowded out by 2 networks asking for known voters' codes (the pool is shared by all lists). The ways left to tell a known address from an unknown one are a shared daily pool (or a list share set below the pool) at its last slot, and the time a request takes when the host gives no `waitUntil`: SECURITY.md says exactly where, who and at what cost. A burst of requests in the same instant can still pass the read-only pool check and then be stopped by the atomic claim in `sendMail`; that one request is answered 200 and its mail is recorded `capped` (silent for that request). No pools in test mode (`TEST_MODE`), which sends nothing. SECURITY.md has the exact limits, the guess numbers and what is not claimed. Settings: `SIGNING_KEY`, `PEPPER` (own, generated, never shared with Voter List), `SNAPSHOT_PUBLIC_KEY`, `ORGANIZERS` (e-mail IDs that may start a list), `PERMANENT_HOST_EMAIL` (optional), and for mail `CF_EMAIL_TOKEN` + `CF_ACCOUNT_ID` (or `RESEND_API_KEY`) + `MAIL_FROM`. **Without those mail secrets nothing is sent and sign-in answers "not set up".** `TEST_MODE=1` is for a developer machine only and is ignored over https or when a mail or Turnstile secret is set. A first import refuses a file issued more than 7 days ago.

## Sessions, marks and the sheet (A7, not deployed)

`src/attendance.ts` runs attendance over the people of a signed Voter List snapshot (`att_people`). The Organizer makes a session (title 2 to 80 letters, place, how: in person, online or offline, start time in the list's time zone); a session is made on the NEWEST snapshot of the list and keeps it. Marks: the Organizer or a co-organizer marks a person present in any open session; a voter marks themselves only in an ONLINE session, from 15 minutes before the start to 12 hours after it, after signing in with the code sent to their e-mail ID. One person is marked once per session, and an e-mail ID counts as one person even on more than one flat (the team is not held to that). Marks cannot be changed or removed; closing a session is final.

**Who can be marked.** In a session that is still open: a person on the session's snapshot who may attend and is still on the newest snapshot of the list (same person key). If a newer file leaves someone out, or moves them to another flat (a new person key), they cannot be marked and cannot mark themselves in that session; marks already made stay and still show. A person a newer file adds is not in an older session. A closed session keeps everyone of its snapshot. A session can only be made on a list that has a snapshot.

**Who sees what.** Organizer: names and e-mail IDs in full, every action. Co-organizer: view, mark and the sheet, with names and e-mail IDs partly hidden and no name search. Someone who is not on the list's team gets "not found"; a list that was erased is "gone" (410) on the public pages and for every signed-in person who still has a session (someone with no session is told to sign in first, and so is the list's own Organizer, because the erase removes their sign-in). The public pages (`/api/v/<link>/attendance`) show the time, how, state and counts to anyone, and the title and place only to a voter who signed in for that link and may attend; every answer is `no-store` and says `Vary: Cookie`. A voter's own page lists only that voter's rows. The signed audit lines name people only by private codes, never an address, a name or a flat. The attendance sheet (CSV) writes any cell that could start a spreadsheet formula with a leading apostrophe.

Not in this slice (the pages came in A9 and the Hindi texts in A10, below): the erase route and the audit export route. `TEST-MAP.md` says what became of every source test.

## Upload lists (A8, not deployed)

An Organizer with no Voter List file can make a list from a sheet. `GET /api/attendance/template.xlsx` and `.csv` give a blank sheet with five headings: **Flat / House / Member ID, Name, Mobile (optional), E-mail, Allowed to attend (Yes / No)**. (The source's template had eleven. The six this service never reads were taken out: Capacity, Authorized to vote, Weight, Allowed to vote, Dues paid on, Reason. A sheet made from the old template still uploads; those columns are ignored.) `POST /api/attendance/rosters` takes `{ title, format: "xlsx" | "csv" | "paste", base64 | text, country?, dryRun? }`. With `dryRun: true` it only reads the sheet and says what it would do (how many rows were read, how many would be added, how many are left out and why, a masked sample, anything the reader could not understand) and writes nothing; without it, it makes the list and answers 201 with its link (`/attend/<link>`). `GET /api/attendance/rosters` lists the caller's own upload lists.

- **Who:** a listed Organizer (`ORGANIZERS`), or anyone signed in where sign-up is open. A co-organizer and the host seat cannot (403).
- **What a row needs:** a flat / house / member ID, a name (at most 120 letters) and an e-mail ID that is a proper address (the one `addressOf` form). A row without them is left out and counted under its reason; the same flat and address twice is one person (if the two rows disagree on "Allowed to attend", the upload is refused and the rows are named). `Allowed to attend: No` keeps the person on the list but not counted and not markable.
- **Limits:** a file of at most 8 MB (Excel) or 3 MB (text), 6,000 rows, 20 uploads or previews an hour for one person, 10 lists for one Organizer. The size is checked before the file is decoded. A list is never added to or replaced by an upload: every upload is a new list with a new link.
- **A session on it** works as on any list: the same routes, the same roles (the Organizer can invite co-organizers), the same public counts. An upload list has no snapshot file; its pages say it is "uploaded by the Organizer, not verified by a Voter List" (A9).
- **No mail** is sent by an upload.

## The pages (A9, not deployed)

Two pages in `public/`: **`/attendance/`** for the Organizer and co-organizers and **`/attend/<link>`** for voters (`public/_redirects` serves the second page for any link). They are plain files (no framework, no build step, no package): `assets/attendance.js`, `attend.js`, `ui.js`, `steps.js`, `i18n.js`, `app.css`. `functions/api/[[path]].ts` sends every `/api/*` request to `handle` in `src/router.ts`; `public/_headers` sets the security headers; `public/version.json` holds the release notes and is served at `/version.json`.

- **Staff:** sign in with an e-mailed code; make a list from a **signed Voter List file** or from an **uploaded sheet**; make sessions; mark people present; close a session; download the sheet. "Check the sheet" shows the preview (who will be added, who is left out and why, and the refusal if the server would refuse the sheet); the button that makes the list stays off until a check of the same input has passed, and it sends exactly the request that was checked (an edit, a second check, a sign-out or a late answer while a check or the make is in flight leaves it off; a double press makes one list). Every other button sends to the list and session it was drawn for, and a late answer for another list or session is dropped. A Voter List file has no preview (there is no dry run for it): the page shows the server's plain answer, refusals included.
- **Voters:** sign in on the list's link with an e-mailed code, see their own rows, and mark themselves present in an online session. A person on the file who may not attend is told the e-mail ID is not on the list.
- **An uploaded list is always labelled** "Uploaded by the Organizer, not verified by a Voter List" (on the list picker, the head of the page, the upload form, the preview and the voter page). A list from a signed file says it was checked against its signature.
- **Every value from outside goes in as text** (never as HTML); every write sends the header `x-att: 1`; the policy lets scripts come from this site and from the free Cloudflare Turnstile box (the page loads that box only when a site key is set). The exact policy and what was tried are in `CHANGELOG.md` (0.14.0) and `SECURITY.md`.
- **No terms yet.** The source's pages linked to a Terms page that this repo does not have. The links are gone until the owner writes terms or chooses where to link. There is no tick box and no "I agree" or "accept" button.
- **Run it on a machine (test mode only, nothing is sent):** `bun run gen:vars` (fresh random local secrets into the ignored `.dev.vars`), then `bun run dev` and open `http://localhost:8787/attendance/`; the code that would be e-mailed shows on the page. To try a Voter List file, add `SNAPSHOT_PUBLIC_KEY=<the list's public key>` to `.dev.vars`. `bun run build:pages` copies `public/` to `dist/` and stops if any file holds secret-looking text. Deploying is manual and not done.
- **Not here yet:** a screen for inviting co-organizers, the erase screen. Tested on a fake page and with the real router; not yet in a real browser, with real Turnstile or on Cloudflare.

## Hindi (A10, not deployed)

Both pages have a language box (English, हिन्दी). The choice is each person's own and is kept in that browser only; nothing else changes. The Hindi is `public/assets/lang/hi.js`: each English sentence the pages or the server can show is a key, and a few patterns take a number or a name. A sentence with no Hindi line is shown in English, never as a key. A translated line is put in as text, never as HTML.

- **Where it came from.** 177 words and 10 patterns are carried over word for word from the Voter List's `lang/hi.js` (branch `split-source`): only the lines Attendance can show. 97 lines were written for Attendance (the sign-in and mail messages, the import of a signed file and what it refuses, the team messages, the sheet reader's reasons, the refusal of an upload for "Allowed to attend", the page lines of the file import and the upload label). They are in `docs/HINDI-NEW.md` for a native Hindi reader. **No native Hindi reader has read any line of this file yet**, the carried-over lines included (the Voter List's own file said the same).
- **No Hindi on a notice line.** "Pressing Mark present records ..." (two lines) stays in English. No Hindi line is about consent, agreeing, accepting, rules or permission; a test scans every key, value and pattern.
- **What is not translated:** the page title, the brand name, the text inside `<noscript>`, the e-mails the server sends, the sheet and the template files, and the messages of the library files (`src/checkin.ts`, `quorum.ts`, `params.ts`: no route, no screen).
- **Wording.** Three messages about a file that was sent used a personal possessive word; they were reworded. The tests that scan for the four possessive words (the list is in `test/scan.ts`) read a written-out list of 45 files (`test/wording-files.ts`) and, since A11, the notes (README, KNOWLEDGE, CHANGELOG, ASSUMPTIONS and the two new files in `docs/`).
## Notes and versions (A11, not deployed)

- `ASSUMPTIONS.md`: the decisions D1 to D10 of the plan and what this repo does about each, with what is not done. `docs/SNAPSHOT-USE.md`: how a Voter List file is verified and imported. `docs/OPEN-FINDINGS.md`: every open audit finding, everything the audits could not verify and every item not built yet, in one list.
- **Versions.** This repo has its own numbering (the plan's 0.4.0 is below 0.15.0 and is not used): this package is version 0.20.2. Each entry of `public/version.json` names the commit it was built on, and `MIGRATION-MAP.md` section 7 maps the old Voter List commit hashes named in the carried history to commits of this repo. `test/version.test.ts` checks all of it and needs the whole git history (CI fetches it; a shallow clone fails the test, it does not skip).

All test addresses are `@example.com` or `@sample.example`. All test parameter values are **test inputs, not law**; the worked examples (Australia-, Singapore-, Ireland-shaped) only show the *shape* of each case.

Licence: see `LICENSE`.

## Outbound contract (A12, version 0.17.0)

Other products read attendance from here: the public counts view (cached 30 seconds only for a request with no cookie, otherwise `private, no-store`), a **signed counts file** at `GET /api/v/<link>/attendance/<session>/counts.json` (schema `docs/schema/counts-file-v1.schema.json`, signed with this product's own key, no key inside), the key at `GET /api/public-key`, and `POST /api/service/present` ("is this person present", yes or no) for Elections, which exists only when `SERVICE_KEY` (at least 32 characters) is set. `docs/OUTBOUND.md` says how a reader verifies the file, what each product reads and what V2 must change. Small counts are not hidden (said there). Not run on real Cloudflare.

## The team screen and the self-mark window (AT-4, version 0.18.0)

**The live count (0.19.0).** The page refreshes the count every 20 seconds only while the tab is in view (a hidden tab sends nothing and keeps no timer; seen again, it refreshes once at once). Each refresh reads `GET /api/lists/:id/attendance/sessions/:id/count` (counts and status only, no personal data, the same checks as the session page); the full session is read only when the counts or the status changed.

The team page (`/attendance/`) goes in five steps: the list, the sessions, show the list and mark attendance, see the count live, close the attendance and download the sheet. Each step starts with a status line, and one spoken status line (a polite live region) says what just happened. A press on "Mark present" or on "Close the session" only asks; the question is a panel on the page with "No, go back" (focus lands there) and "Yes, ..."; nothing is sent before "Yes". The list is paged (50 a page) and can be searched: the Organizer by flat, name or e-mail ID, a co-organizer by flat only. The count of marks ("3 of 10 present.") is read again every 20 seconds while an open session is on the screen; it is a count of marks only and says nothing about whether any meeting rule is met.

The time in which a voter can mark themselves present in an online session is a setting. The Organizer can type it for one session (when making it, or later while it is open) or for the whole list: whole minutes before the start (0 to 1440) and after it (15 to 2880). A session's value wins over the list's; with none typed the old values stay, 15 minutes before and 12 hours after. The server checks the numbers and says so in plain words when they are wrong; the window is not shown on any public page and is not in the signed counts file. Routes: `GET` and `POST /api/lists/:id/attendance/window`, `POST /api/lists/:id/attendance/sessions/:id/window`; a new session takes `selfMarkEarlyMin` and `selfMarkLateMin` too. Migration `0003_self_mark_window.sql` is additive (four nullable columns).
