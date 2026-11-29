# Paths imported under split/ (slice A1)

Source: voter-list branch split-source, tip de7723a (voter-list 0.9.0; Attendance 0.3.12 was last stated in 750d0c9, tagged in the scratch repo as attendance-pre-split-0.3.12). History only: every path below is kept with its full history; nothing else from voter-list is brought.

```
src/attendance.ts
src/error-messages.ts
migrations/0009_attendance.sql
migrations/0010_attendance_erase.sql
migrations/0011_attendance_title_80.sql
migrations/0012_attendance_one_self_mark.sql
migrations/0013_attendance_purge.sql
migrations/0014_attendance_purge_marker.sql
migrations/0015_attendance_unit_at_mark.sql
public/attendance/index.html
public/attend/index.html
public/assets/attendance.js
public/assets/attend.js
test/attendance-pages.test.ts
test/attendance-round5.test.ts
test/attendance-round6.test.ts
test/attendance-round7.test.ts
test/attendance-round8.test.ts
test/attendance-round10.test.ts
test/attendance-round12.test.ts
test/attendance-round13.test.ts
test/attendance-round14.test.ts
test/attendance-round15.test.ts
test/attendance-round16.test.ts
test/attendance.test.ts
```

## Decided from the code
- `src/error-messages.ts`: only `src/attendance.ts` and attendance tests import it (checked with git grep at the source tip).
- Migrations 0009-0015: the seven `*_attendance*` files. The other 0012 files (elections, meetings, results) were renamed away before the tip and are not Attendance.
- `public/attendance/index.html`, `public/attend/index.html`, `public/assets/attendance.js`, `public/assets/attend.js`.
- `test/attendance*.test.ts` (12 files). Rounds 10, 12, 13, 14, 16 contain parts that test Voter List behaviour (PLAN-AT1 section 5); they are kept whole here and are sorted in a later slice.

## Not taken (shared with Voter List, Meetings, Elections or Results)
`src/handler.ts`, `store.ts`, `auth.ts`, `audit.ts`, `db*.ts`, `lists.ts`, `importer.ts`, `csv.ts`, `xlsx.ts`, `text.ts`, `src/vendor/*`, `public/assets/{ui,steps,i18n,app.css,lang/hi.js}`, `public/v/index.html`, `public/version.json`, `test/harness.ts`, `test/scan.ts`, all `meeting*`, `election*`, `results*`, `proxies*`, snapshot files, docs, CHANGELOG, KNOWLEDGE, README.

## Renames
`git log --follow` found no renames of these paths. `public/attendance/index.html` and `public/attend/index.html` were created as copies of `public/v/index.html`; that file is the voter page and is not imported.
Because the shared files are not here, the imported tree does not build or test on its own; it is a record only.

## Identities
Author and committer e-mails that were not GitHub noreply addresses (5 commits with a personal address, 4 with noreply@anthropic.com) became `FChecklist <49814285+FChecklist@users.noreply.github.com>`. Messages carry `Co-Authored-By: Claude ... <noreply@anthropic.com>` lines, which name a tool, not a person, and were left.
