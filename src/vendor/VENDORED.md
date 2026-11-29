# Vendored files

Copied from the voter-list repository, branch `split-source`, commit and hashes in `/VENDOR.lock` (repo root). The lock is checked in CI by `bun run check:vendor`; any edit here without a new lock entry fails.

| File | Differs from source | Why |
|---|---|---|
| canonical.ts | no | pure |
| crypto.ts | `deriveKey32` label `voter-list/key/` -> `attendance/key/` | a key derived here must never equal one derived in voter-list (own audit chain, own secrets) |
| log.ts | domain strings `voter-list/genesis/v1`, `voter-list/entry/v1`, `voter-list/sig/v1` -> `attendance/...`; and `scanPublic(..., a.scanAllow ? { allow: a.scanAllow } : {})` instead of `{ allow: a.scanAllow }` | new audit chain (PLAN-AT1 2a, section 4), so a chain from one product cannot verify in the other; the second change is only because this repo type-checks with `exactOptionalPropertyTypes`, same behaviour |
| masking.ts | no | shared contract: both products must mask alike |
| csv.ts | no | CSV reading (RFC 4180, delimiter sniffing) and writing with formula-injection defusing |
| text.ts | `Cleaned.problem` typed `string or undefined` | the cleaning functions (`cleanEmail`, `squeeze`, `unitKey`, ...); only a type line, for `exactOptionalPropertyTypes` |
| xlsx.ts | import `./vendor/zip` -> `./zip` | the .xlsx reader (read by `uploadRoster`, A8). Its template (`buildTemplateXlsx`, `TEMPLATE_HEADERS`, `TEMPLATE_CSV`) is the Voter List's, with eleven headings, six of which Attendance never reads; **since A8 nothing serves it**: the blank sheet Attendance gives out is `src/template.ts` (five headings, all read). It is left here, unchanged, so the file stays byte for byte the source; the cut importer reports the old template's Weight, Dues paid on and Reason headings as unknown columns |
| importer.ts | **cut**: Reason, Weight and Dues paid on columns, `reasons.ts` import, weight inheritance | Attendance uses only unit, name, mobile and e-mail; the rest is Voter List's. Read by `uploadRoster` (A8) |
| model.ts | **slice**: only `ListRow` and `NewRow`, without weight, dues, reason fields | the importer's row type; the rules, settings and snapshot types stay in Voter List |
| zip.ts | no | stored-zip writer for the sheet template. It still carries the `ROLL_HEADERS` constants of the voter-list roll template, unused here; left so the file stays byte for byte the source |

Not vendored: `reasons.ts` (nothing in it is used after the cut), `src/time.ts` and `src/errors.ts` (own files; copied functions, see their headers), `pdfdoc.ts` (plan does not mark it; no PDF in Attendance), and anything with handler, store, auth, payment, Elections, Meetings or Results code.

To re-vendor on purpose: copy the files, re-apply the changes above, read the diff, then `bun scripts/write-vendor-lock.ts <source checkout> <branch>`.
