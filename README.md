# attendance

Townhall Records: attendance product (separate repo).

## AT-2: quorum service (version 0.5.0, not released)

A small, pure TypeScript library that works out whether a meeting or election has **quorum**. It reads an eligibility snapshot (version 1 or 2), the list of people who are present, and the quorum values you give it, and returns the answer **together with its working**, as a canonical record with a hash that can be written in a log.

> **This is a research tool, not legal advice.** It does not know any law. Every value (the share, whether proxies count, and so on) comes from you: typed from a rule pack, or entered by the Organizer. Please check them against your own rules, ideally with a local lawyer.

### What it does

- `needed = ceil(total x share)` on the basis you choose: **weight** (`weightMilli`, each unit counted once) or **persons**.
- **Strict** ("more than") means present must be more than the exact share. `needed` is the rounded-up figure; `minimumPresent` is the least present that meets the rule (for a strict share that is exact, it is `needed + 1`).
- A **cap** limits what one holder (own plus proxies) may count, as a share of the total, rounded down.
- **Proxies** counted or not; **remote** counted or not; an optional **least number of persons**.
- **Repeat meetings**: you say whether this is the `first` or the `repeat` attempt and give that meeting's own values. When quorum is not met you get back your own `onFailure` value (`adjourn`, `same_day_next_week`, `proceed`, `dissolve_if_requisitioned`) **as data**. Nothing is carried out.
- **A person counts once.** A principal who is present wins over their proxy. A person listed twice counts once. People who may not attend, have no vote, or are not on the snapshot are **reported**, not silently dropped (`report`).
- **Exact arithmetic**: `BigInt` and fractions (`{ num, den }`). No floating point decides `met`.
- **A missing value is a plain question**, never a default. A wrong value is refused with a plain reason.
- Packs give notice and quorum as text with `confirm`. This library never turns that text into numbers: you pass typed numbers, and (if they came from a pack) the pack text plus `confirmedByOrganizer: true`.

```ts
import { computeQuorum } from "./src/index";

const out = computeQuorum({
  snapshot: { data: snapshotJson, verifiedByCaller: true }, // see "What you must verify"
  present: [{ emailId: "ana@example.com", mode: "in_person" }],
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

Then pass `verifiedByCaller: true`. Without it the call is refused. The record says the signature was "not checked by this library; the caller said it verified".

### Choices worth knowing

- The **record holds no e-mail IDs** (counts, the working, and a hash of the present list). The names of people who were not counted are in `report`, for the Organizer's screen only. **Treat `presentListHash` as personal data:** it is an unsalted sha256 of the present list, so for a small list anyone can confirm a guess by hashing likely addresses. Free text you put in `source.label` or `source.text` is copied into the record unchecked, so keep personal data out of it.
- Only people who may **vote** are in the total. Version 1 files carry no proxies, so "proxies count" with a version 1 file is refused.
- A principal present remotely when remote does not count: their proxy still stands.
- On the weight basis a unit counts once even if several people of the unit are present.
- The cap on one holder is a share of the total, rounded down. (The older line A "cap" lowered the number needed; this one limits a holder. They are different rules.)

### Proxy holders

A **holder** is a person who is on the snapshot, may attend, is present (in person, or remotely when remote counts) and holds proxies. A holder **need not have a vote of their own**: a present person with no vote can hold proxies, and those proxies count when proxies are counted (they add to the total of present, and the cap still applies to what one holder counts). A holder who cannot be counted (they may not attend, or joined remotely when remote does not count) has their proxies reported as `proxy_holder_not_counted`, with the reason. A principal must be on the snapshot, able to vote, and not present in their own right.

### The meeting the proxies belong to

A version 2 file's proxies belong to one meeting (`proxyEvent`). Whenever proxies are counted from a version 2 file you must pass `expectedProxyEvent`: if it is missing you get a **question**; if it differs from the file's, the call is **refused**.

### The least number of persons

`personsCounted` is the number of people **here** (in person, or remotely when remote counts) who may vote, each once. **Two people of one unit are two persons**, even though the unit's weight counts once. A person with no vote is not counted as a person. Whether people **represented by a proxy** also count as persons is your rule, so it is a required value, `floorProxied` (`"count"` or `"ignore"`), whenever `floorPersons` is set and proxies are counted (a question if missing). It is not used, and not asked for, otherwise.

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

- **No route, no storage, no deployment.** This is a library only: it is not served, it keeps nothing, it is not deployed.
- No signature or fingerprint check (above), and no check that `weightBasis` agrees with your `basis` (the snapshot's `weightBasis` is still null).
- Arrears are not used (`canVote` is taken as final).
- No notice checking, no majority or ballot counting, no reading of rule packs.
- No release: version 0.5.0 has a blank release date in `version.json`.

### Develop

```
bun install --frozen-lockfile
bun run typecheck
bun run test
```

All test addresses are `@example.com`. All test parameter values are **test inputs, not law**; the worked examples (Australia-, Singapore-, Ireland-shaped) only show the *shape* of each case.

Licence: see `LICENSE`.
