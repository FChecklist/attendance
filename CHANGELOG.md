# Changelog

## 0.5.0 (not released; release date blank)

- AT-2: quorum service. `computeQuorum` reads an eligibility snapshot (v1 or v2), the people present and the caller's quorum values, and returns `{ present, needed, minimumPresent, total, met, basis, failureAction, asOf }`, a report of people not counted, and a canonical record with a sha256 hash.
- Exact arithmetic only (BigInt and fractions). Strict "more than", cap on one holder, proxies and remote counted or not, least number of persons, first and repeat attempts. The failure action is returned as data.
- Missing values are plain questions; bad or unverified input is refused. The snapshot signature is not checked here: the caller must verify it.
- Tests: ported line A cases, a property test that `met` flips exactly at the threshold, worked examples shaped like Australia, Singapore and Ireland (test inputs, not law).
- Audit round 1 fixes (still 0.5.0): a present person with no vote of their own can hold proxies (reported with a reason when not counted); `expectedProxyEvent` is required when proxies are counted from a version 2 file (question if missing, refused on mismatch); new required `floorProxied` when there is a floor and proxies count, and the floor is documented (two people of one unit are two persons); the result carries `reason` (`share`, `floor`, `share_and_floor`), `personsCounted` and `floorPersons`; huge values no longer throw (`exactShareTimesDen` is a string, an unreportable total is refused); unknown keys in `params` are refused; README lists all differences from line A and warns that `presentListHash` is personal data.
