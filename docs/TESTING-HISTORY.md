# Testing history: attendance

Last updated 17 Dec 2026.

Repo: `FChecklist/attendance`, default branch `main`. Local clone HEAD at collation: `d469417ff` (4 Dec 2026, merge of PR #20, fix-attend-link-0.20.1).
Product: Attendance, part of P06 Townhall Records. Package version in the README: 0.20.1. Most README sections are marked "not released" or "not deployed".
Sibling repos in the same group: `townhall-records`, `voter-list`.

## 1. Scope and sources

- **Window:** 18 Oct 2026 to 17 Dec 2026. Registry dates are as written in `tests.csv`. CI dates are UTC.
- **Master note (source of truth for the collation):** https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md (sections 7, 15, 19, 20).
- **Registry rows used:** `tests.csv` row 117 (the latest CI row for this repo). No other registry row names this repo. The file is `C:/ct/ops-reg-testing/tests.csv` on the collation machine.
- **CI source:** per-repository run data collected on 17 Dec 2026 with `gh run list`. 94 runs, all in window. No test suite was re-run for this document.
- **Layers:** unit, integration, e2e, browser/UI, API, security, performance, independent audit, live smoke check. `unverified` means the source does not give that value.

## 2. Dated test and check runs

| Date | Layer | What | Count or result | Commit | Source |
|---|---|---|---|---|---|
| 4 Dec 2026 | CI (layer unverified) | "ci" workflow, latest run in window, branch mark-139-att | success. Test count unverified | d6c8cff13e12b5027bf6719bc99920b83d2eabb3 | tests.csv row 117; https://github.com/FChecklist/attendance/actions/runs/47313797521 |
| 30 Nov 2026 | CI (layer unverified) | "ci" workflow, two failed runs | failure, 2 runs. Failing job not read, cause unverified | a5f98fb80 | master note section 7 |
| 29 Nov to 4 Dec 2026 | CI (layer unverified) | "ci" workflow, all runs in window | 92 success, 2 failure (see section 3). Test counts unverified | various | repo run data |
| 28 Nov to 2 Dec 2026 | independent audit | P06 group audit rows in `audits.csv` (Townhall, voter list and attendance together) | 87 rows for the group: 63 PASS, 23 FAIL, 1 other. Not split by repo, so this repo's count is unverified | unverified | master note section 7 |

Security, performance, e2e, browser/UI, and live smoke: no run row is in the registry for this repo in the window. These results are `unverified` (none recorded). The README says the attendance service's outbound contract was "not run on real Cloudflare" (docs and README, section "Outbound contract").

## 3. CI run counts per workflow in window (18 Oct to 17 Dec 2026)

Source: per-repository run data, 17 Dec 2026.

| Workflow | Runs | Success | Failure | Cancelled or skipped | Oldest to newest (UTC) |
|---|---|---|---|---|---|
| ci | 94 | 92 | 2 | 0 | 29 Nov to 4 Dec 2026 |

Total: 94 runs in window.

## 4. Latest run per workflow

| Workflow | Date and time (UTC) | Commit | Branch | Conclusion | Run URL |
|---|---|---|---|---|---|
| ci | 4 Dec 2026 10:12 | d6c8cff13e12b5027bf6719bc99920b83d2eabb3 | mark-139-att | success | https://github.com/FChecklist/attendance/actions/runs/47313797521 |

The latest run is on branch mark-139-att, not on main. The result of the run on main HEAD (d469417ff, 4 Dec 2026) is not in the source data (`unverified`).

## 5. Known failures and flaky results

**Owner-named (master note section 15):** none for this repo.

**Failed runs (from the run data and master note section 7):**
- Two "ci" runs failed on 30 Nov 2026 at SHA a5f98fb80. The failing job and step were not read, so the cause is `unverified`.

**Flaky results:** none recorded in the registry for this repo. Whether those two red runs were later green on the same code is `unverified`.

## 6. How to run each suite

These are the commands in `package.json` and the README. They were not run for this document.

From `package.json` scripts:
- `bun test ./test` (script `test`; the README also shows `bun run test`)
- `bun run typecheck` (`tsc --noEmit`)
- `bun run check:vendor` (`bun scripts/check-vendor.ts`)
- `bun run check:imports` (`bun scripts/check-no-cross-imports.ts`)
- `bun run check:emails` (`bun scripts/check-emails.ts`)
- `bun run check` (runs the three `check:*` scripts above in order)
- `bun run gen:vars` (writes fresh local secrets for test mode; not for production)
- `bun run dev` (`bun dev.ts`, local test-mode server; the README says nothing is sent in test mode)
- `bun run build:pages` (`bun scripts/build-pages.ts`)

## 7. Gaps and open owner steps

**Gaps (never tested, or not recorded):**
- Not deployed. Many README sections are marked "not deployed" or "not released" (for example the database schema, the snapshot intake, the sign-in routes and the pages).
- The outbound contract is not run on real Cloudflare (README).
- No Hindi reader has read the Hindi text. The README says 97 lines were written for Attendance and need a native Hindi reader (`docs/HINDI-NEW.md`).
- The README lists open audit findings in `docs/OPEN-FINDINGS.md`. That file was not read for this document.
- No security, performance, e2e or live smoke record in the registry.

**Owner steps still open that concern this repo:**
- None are named for this repo in master note section 19.
- The README says a screen for inviting co-organisers and the erase screen are not built (`Not here yet`). Those are build items, not owner test steps.

## 8. Master note

Full collation for all products, with the audit verdict table, known failures and gaps:
https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md
