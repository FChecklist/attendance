# SNAPSHOT-USE: how Attendance uses a Voter List snapshot file

Every statement here is checked against `src/snapshot.ts`, `src/intake.ts` and `src/router.ts` at version 0.16.0. Where the Voter List side is described, it is only what Attendance expects of the file, not what the Voter List does (that service is a different repo and was not read for this note).

## What the file is, and what Attendance trusts

A snapshot is a signed JSON file the Voter List issues to an Organizer for one frozen list. It holds personal data (e-mail IDs and names). **Never commit one.** The test fixtures are made up (`test/fixtures/`, addresses at `sample.example`, signed with a test key).

Attendance trusts a file only when all of these hold (`verifySnapshot`, `src/snapshot.ts`):

1. A key is set in `SNAPSHOT_PUBLIC_KEY` (the Voter List's public key, copied once). With none set, every file is refused ("no trusted key"). The key written inside the file is compared with the pinned one and is never trusted on its own.
2. The signature algorithm is Ed25519 and the file's key equals the pinned key.
3. The fingerprint recomputed from the content equals the one the file states, and the signature over (list id, fingerprint) checks out.

Only **version 3** is taken. Versions 1 and 2 still verify, but they say nothing about who they were issued to or what the list is called, so they are refused with a plain message (`needs_version_3`). They are still read by the quorum library (`readSnapshot`), which does not check signatures: the caller must run `verifySnapshot` first.

## The import, step by step

`POST /api/attendance/lists/from-snapshot` (`FROM_SNAPSHOT_PATH`), with the file as the JSON body. The router asks for a signed-in staff person, the header `x-att: 1`, the same Origin host, and at most 20 files an hour per person. Then (`src/intake.ts`):

1. **Size and shape.** At most 4 MB (413 otherwise; the body is cut off at the limit, not read to the end). Valid JSON. Every object has exactly the fields of version 3, with the right types; counts must agree with the people; at most 5,000 people; no person twice; a list name of 2 to 120 letters; a time zone offset between -720 and 840 minutes. The refusal message never repeats a value from the file.
2. **Issued to the signed-in person.** The file's `issuedTo`, and the e-mail the person signed in with, are put in the same normal form and must be equal (403 `not_issued_to_you` otherwise). So whoever merely holds a file cannot claim the list.
3. **A new list.** The first file for a Voter List `listId` makes one list here. Its `issuedAt` must be at most 7 days old and at most 5 minutes ahead of this server's clock (422 `too_old`, `from_the_future`). Reason: after a hand-over in the Voter List the former Organizer still holds a genuine file, and Attendance cannot ask who the Organizer is today. **There is no hand-over inside Attendance yet.** The signed-in person becomes the one Organizer of the list.
4. **A later file for a list already held** must come from that list's current Organizer here (403 `not_organizer`). The same fingerprint again is a no-op (200, "already held"). The same final list (same frozen fingerprint) is refused (409 `same_freeze`). An older file (earlier cut-off, or the same cut-off and an earlier `asOf`) is refused (409 `older`). A newer one is added as a **new snapshot** with its own people rows.
5. **Old sessions keep the list they were made on.** A session stores the snapshot it was made on and never changes it. A person can be marked only if they are on that snapshot **and** on the newest one, and both say they may attend.
6. **Erased list.** 410, nothing is added.
7. **Collisions.** If two imports meet, the intake reads again up to 8 times, then answers 503 `busy`. It never shows a database message.

All writes (list, Organizer membership, snapshot, people, one signed audit line `snapshot.imported`) go in one batch. The audit line holds the fingerprint and a count, never an address or a name.

## What Attendance keeps from each person

E-mail ID (one normal form), name, unit (flat) and its key, capacity (a "Proxy" capacity is stored as none), and `canAttend`. The person key is `sha256(unit + "\n" + e-mail ID)`. Weights, dues, arrears, votes and proxy fields are read for the shape check and then dropped. Because the key uses the unit text, a pure re-spelling of a flat in a newer file (`A-101` to `A101`) is a new person; old marks stay on the old session.

## What it does not do

- It does not fetch a file or ask the Voter List anything. The Organizer carries the file.
- It does not follow a key rotation: one key only, and the rotation plan (decision D5) is **not written**. Until it is, a changed Voter List key means every new file is refused.
- It has not been run against the real Voter List service, real Cloudflare D1 (a 5,000-person import is 625 insert statements, not tried on D1), or a real browser.
