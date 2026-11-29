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
  params: { attempt: "first", basis: "weight", percent: { num: 1, den: 4 }, strict: false, cap: "none",
            proxies: "count", remote: "count", floorPersons: "none", onFailure: "adjourn",
            source: { kind: "organizer" } },
});
// out.ok === true: out.result { present, needed, minimumPresent, total, met, basis, failureAction, asOf }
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

- The **record holds no e-mail IDs** (counts, the working, and a hash of the present list). The names of people who were not counted are in `report`, for the Organizer's screen only.
- Only people who may **vote** are in the total. Version 1 files carry no proxies, so "proxies count" with a version 1 file is refused.
- A principal present remotely when remote does not count: their proxy still stands.
- On the weight basis a unit counts once even if several people of the unit are present.
- The cap on one holder is a share of the total, rounded down. (The older line A "cap" lowered the number needed; this one limits a holder. They are different rules.)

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
