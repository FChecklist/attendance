# Vendored files

Copied from the voter-list repository, branch `split-source`, commit and hashes in `/VENDOR.lock` (repo root). The lock is checked in CI by `bun run check:vendor`; any edit here without a new lock entry fails.

| File | Differs from source | Why |
|---|---|---|
| canonical.ts | no | pure |
| crypto.ts | `deriveKey32` label `voter-list/key/` -> `attendance/key/` | a key derived here must never equal one derived in voter-list (own audit chain, own secrets) |
| log.ts | domain strings `voter-list/genesis/v1`, `voter-list/entry/v1`, `voter-list/sig/v1` -> `attendance/...`; and `scanPublic(..., a.scanAllow ? { allow: a.scanAllow } : {})` instead of `{ allow: a.scanAllow }` | new audit chain (PLAN-AT1 2a, section 4), so a chain from one product cannot verify in the other; the second change is only because this repo type-checks with `exactOptionalPropertyTypes`, same behaviour |
| masking.ts | no | shared contract: both products must mask alike |
| zip.ts | no | stored-zip writer for the sheet template. It still carries the `ROLL_HEADERS` constants of the voter-list roll template, unused here; left so the file stays byte for byte the source |

Not vendored: `pdfdoc.ts` (plan does not mark it; no PDF in Attendance), and anything with handler, store, auth, payment, Elections, Meetings or Results code.

To re-vendor on purpose: copy the files, re-apply the changes above, read the diff, then `bun scripts/write-vendor-lock.ts <source checkout> <branch>`.
