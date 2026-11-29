# OUTBOUND: what other products read from Attendance (A12, version 0.17.0)

Every statement is checked against `src/outbound.ts`, `src/verify-counts.ts`, `src/attendance.ts` and `src/router.ts`, and each is pinned by a test in `test/outbound.test.ts`. The Voter List side (Meetings, Elections, Results) is **not in this repo**: its file names and line numbers below are those of the branch `split-source` (PLAN-AT1 section 2b) and were not re-read here. Decision D7 (BOSS default): a signed counts file. One reader (Elections) cannot work from counts, so one keyed yes/no route exists as well.

## 1. What is offered

| Address | Who may call | Answer | Cache |
|---|---|---|---|
| `GET /api/v/<link>/attendance/<session>` and `GET /api/v/<link>/attendance` | anyone with the voter link | the public counts view; schema `docs/schema/public-counts-v1.schema.json` | no cookie: `public, max-age=30`; any cookie: `private, no-store`; always `Vary: Cookie` |
| `GET /api/v/<link>/attendance/<session>/counts.json` | anyone with the voter link | the **signed counts file**; schema `docs/schema/counts-file-v1.schema.json`; example `docs/counts-file-v1.example.json` | same rule as the view |
| `GET /api/public-key` | anyone | `{ algorithm: "Ed25519", publicKey, keyId }` of this product's own key | `public, max-age=300` |
| `POST /api/service/present` | a product that holds `SERVICE_KEY` | `{ present: true }` or `{ present: false }` | `no-store` |

An erased list answers 410 on the first three (and on the fourth, with a valid key). An unknown link, session or a session of another list answers 404. Nothing here sends mail.

## 2. What is in the counts, and what is not

The file holds: `format`, `listSlug` (the voter link, which is not secret), `sessionId`, `issuedAt` (when the file was made), `startsAt` (the list's local time), `startsAtMs`, `mode`, `status`, `closedAt`, and `counts.eligible` and `counts.present`. The public view holds the same numbers plus `modeText`. **No name, e-mail ID, flat, title or place** is in the file or in the view for anyone who is not a signed-in voter of that list (a test searches for them). The file holds **no key**, not even a key id.

**Small counts.** Attendance does not hide small numbers, the same as the source: the counts are exact for everyone who has the link, and Meetings needs them exact for a quorum. So a reader of the link can see "1 of 1 present", "0 of 40" or "40 of 40", and by reading twice can see that someone was marked in between (the numbers change; not who). Nothing is rounded, held back or merged. This is a limit of the design, not a bug: the voter link should be given to the people of the list only. The one route that names a person (`present`) needs the service key.

**Cached answers.** The only answer a shared cache may keep is the one for a request with no cookie at all, and that answer never has a title or place (a voter's answer needs the voter's cookie, and a request with any cookie is `private, no-store`). Cloudflare's cache does not honour `Vary: Cookie`; that cannot hurt, because the one cacheable answer is the one with the least in it. The file has no personal text, and follows the same rule.

## 3. How a reader verifies the file (`src/verify-counts.ts`)

A reader needs the pinned public key and, for the check, `src/verify-counts.ts` with `src/vendor/canonical.ts` and `src/vendor/crypto.ts` (they use WebCrypto Ed25519, no dependency).

1. **Pin the key once**, from a channel you trust (the owner gives it, or you fetch `GET /api/public-key` once and the owner confirms the `keyId`). Keep it in your own configuration. **Never** take a key from a counts file (none is there), and do not re-fetch it on every call and trust whatever comes: a key that comes from the same server as the file proves nothing against that server. Fetching it live only helps against a file that was altered on the way or carried by someone else.
2. Check the shape exactly (no extra field), then the signature: the signed text is `attendance/counts-file/v1` + a line feed + the canonical JSON of `body` (keys sorted, no spaces, whole numbers only). The signature is Ed25519, base64url, 86 characters.
3. Check that `listSlug` and `sessionId` are the ones you asked for. A true file of another session is refused.
4. Check freshness. An **open** session changes: refuse a file older than you can accept (the reference reader says 5 minutes) or from the future (more than 5 minutes). A **closed** session is final (marks are refused after the close); its file may be kept, and a reader can insist on `status: "closed"`.

```ts
import { verifyCountsFile } from "./verify-counts";
const v = await verifyCountsFile(fileJson, PINNED_PUBLIC_KEY, { listSlug, sessionId }, { now: Date.now(), maxAgeMs: 300_000 });
if (!v.ok) throw new Error("counts refused: " + v.reason);   // shape | signature | wrong_list | wrong_session | too_old | from_the_future | not_closed
const { eligible, present } = v.body.counts;
```

The example `docs/counts-file-v1.example.json` is signed with a made-up test key whose public half is `dvRiB38dtydrGYb0bzS7CZE_Y1usYzEjJBgXZZfwcVA`. A test regenerates it and compares it byte for byte.

The key signs this product's audit chain as well. The counts text starts with its own line (`attendance/counts-file/v1`), different from the audit line (`attendance/sig/v1`), so a signature of one is refused as the other (tested). The owner has not written a rotation plan for this key (open; see `docs/OPEN-FINDINGS.md`). The Organizer may open the file's address in a browser and save it to carry to another product; there is no screen for it.

## 4. `POST /api/service/present`

Request: header `Authorization: Bearer <SERVICE_KEY>`, header `x-att: 1` (every write needs it), JSON body `{ "listSlug": "<16 hex>", "sessionId": "att_...", "unit": "A-101", "email": "person@sample.example" }`, at most 2,000 bytes. The flat is matched the way the list matches it (`A-101`, `a 101`, `A/101` are one flat) and the e-mail ID after the usual tidy-up.

- Off when `SERVICE_KEY` is unset or shorter than 32 characters: **404** for every call. Generate the key; never type it; never reuse another key.
- The key is compared in constant time (both sides are hashed first). A wrong or missing key is 401. Wrong tries are counted **before** they are judged: 10 an hour from one place, then 429 for that place, even for the right key. A right key does not use the allowance. One place may make 600 calls an hour (429 after).
- Answer: `{ "present": true }` or `{ "present": false }`. A person who is not on the list, a person with no mark, a bad address and a bad flat get the identical answer, so the route cannot be used to find out who is on the list; it takes one person at a time and never lists anybody. 404: unknown session or one of another list. 410: erased list. 400: unreadable request.
- Audit: every call that gets past the key is one signed line `attendance.present_checked` with the session id, a private code of the asked person and yes or no. No address, name or flat. The answer is given only after the line is written. A key holder is trusted: a yes tells them the person was present.

## 5. What each consumer reads today, and what V2 must change

| Consumer (source branch) | Reads today | Reads after V2 | What V2 must change |
|---|---|---|---|
| Meetings (`meeting-core.ts` 108, 119) | `attendance.publicSession(...).body.session.counts`: `eligible`, `present`, and "does this session exist in this list" | the signed file: `body.counts.eligible`, `body.counts.present` | Store the Attendance link (`listSlug`) and `sessionId` with the meeting; fetch the file; verify with `verifyCountsFile` and a pinned key; a 404 or a failed check = "not linked" / "no quorum figure". During an open meeting refuse files older than the freshness you accept. Remove the import of `attendance.ts`. |
| Results (`results.ts` 82 to 90, 133, 174) | `att_sessions` (`title`, `starts_at`, `status`, `closed_at`) and `att_marks` count; **eligible is taken from the Voter List roll today** | the file: `startsAtMs`, `status`, `closedAt`, `counts.present`, `counts.eligible`; require `status: "closed"` for a result | **No title** is offered: Results must drop `title` from its attendance facts (or take it from its own record). `eligible` becomes the count of the session's own snapshot, which can differ from today's roll. Make a result only from a verified, closed file. |
| Elections (`elections-links.ts` 7, 13, used by `elections.ts` and `elections-vote.ts`) | `att_sessions` exists; a join of `att_marks` and `voters` by flat and e-mail ID | session exists: a successful file fetch; "is this person present": `POST /api/service/present` with `unit` and `email` | Add `SERVICE_KEY` to both products' secrets; send `x-att: 1`; treat any non-200 as "not present" (fail closed), never as present; send the Attendance `listSlug` and `sessionId` it stored. |

Counts alone cannot serve Elections (it must know whether one named person is present), which is the only reason the route exists. Meetings and Results need no key.

## 6. Not done

No screen to download the file; no key rotation plan; no per-place limit on the public counts or the file (they cost what the public view costs, and Cloudflare-level limits are the owner's); nothing was run on real Cloudflare (the `Vary` and cache behaviour described is the code's and the standard's, not observed there); the Voter List readers are not switched (that is V2).
