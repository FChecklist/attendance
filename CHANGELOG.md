# Changelog

## 0.5.0 (not released; release date blank)

- AT-2: quorum service. `computeQuorum` reads an eligibility snapshot (v1 or v2), the people present and the caller's quorum values, and returns `{ present, needed, minimumPresent, total, met, basis, failureAction, asOf }`, a report of people not counted, and a canonical record with a sha256 hash.
- Exact arithmetic only (BigInt and fractions). Strict "more than", cap on one holder, proxies and remote counted or not, least number of persons, first and repeat attempts. The failure action is returned as data.
- Missing values are plain questions; bad or unverified input is refused. The snapshot signature is not checked here: the caller must verify it.
- Tests: ported line A cases, a property test that `met` flips exactly at the threshold, worked examples shaped like Australia, Singapore and Ireland (test inputs, not law).
