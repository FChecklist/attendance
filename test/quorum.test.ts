import { describe, expect, test } from "bun:test";
import { ceilShare, computeQuorum, meetsShare } from "../src/index";
import { em, flats, here, names, ok, params, remote, run, snap } from "./helpers";

// Ported from the line A quorum tests (weights, strict, cap, adjourned). All numbers are TEST INPUTS, not law.
describe("ported line A cases", () => {
  test("weights: 3/10 of weight: 10 equal flats need 3; a heavy flat counts by weight", () => {
    expect(ok(run(flats(10), here(...names(2)))).result).toMatchObject({ needed: 3000, present: 2000, met: false });
    expect(ok(run(flats(10), here(...names(3)))).result).toMatchObject({ needed: 3000, present: 3000, met: true });
    const heavy = flats(10, (i) => (i === 0 ? 8000 : 1000)); // total 17000, 3/10 = 5100
    expect(ok(run(heavy, here("f1"))).result).toMatchObject({ total: 17000, needed: 5100, present: 8000, met: true });
    expect(ok(run(heavy, here("f2", "f3", "f4", "f5", "f6"))).result.met).toBe(false);
  });
  test("strict ('more than'): exactly the share is not enough", () => {
    const o = (k: number) => ok(run(flats(10), here(...names(k)), { basis: "persons", percent: { num: 1, den: 5 }, strict: true })).result;
    expect(o(2)).toMatchObject({ needed: 2, minimumPresent: 3, met: false });
    expect(o(3)).toMatchObject({ met: true });
    // by weight, the same: exactly 2000 of 10000 milli-votes is not more than 20%, 2001 is
    expect(ok(run(flats(10), here(...names(2)), { percent: { num: 1, den: 5 }, strict: true })).result).toMatchObject({ needed: 2000, minimumPresent: 2001, met: false });
  });
  test("strict on a share that is not exact: more than 3.4 persons means 4", () => {
    const o = (k: number) => ok(run(flats(17), here(...names(k)), { basis: "persons", percent: { num: 1, den: 5 }, strict: true })).result;
    expect(o(3)).toMatchObject({ needed: 4, minimumPresent: 4, met: false });
    expect(o(4).met).toBe(true);
  });
  test("cap: one holder (own plus proxies) cannot count more than the limit", () => {
    // total 20 persons; limit 1/10 = 2 persons per holder; holder with 4 proxies counts 2
    const people = [{ n: "boss", proxies: ["f1", "f2", "f3", "f4"] }, ...flats(19)];
    const noCap = ok(run(people, here("boss"), { basis: "persons", proxies: "count", percent: { num: 1, den: 4 } }));
    expect(noCap.result).toMatchObject({ present: 5, total: 20, met: true });
    const capped = ok(run(people, here("boss"), { basis: "persons", proxies: "count", percent: { num: 1, den: 4 }, cap: { share: { num: 1, den: 10 } } }));
    expect(capped.result).toMatchObject({ present: 2, met: false });
    expect(capped.report.some((l) => l.code === "capped")).toBe(true);
  });
  test("cap applies to a big holder's own weight too, and rounds down", () => {
    const people = [{ n: "big", w: 9000 }, ...flats(10)]; // total 19000
    const r = ok(run(people, here("big"), { cap: { share: { num: 1, den: 3 } }, percent: { num: 1, den: 2 } }));
    expect(r.result.present).toBe(6333); // floor(19000/3)
  });
  test("people who may not vote are not in the base", () => {
    const people = flats(10); people[9] = { n: "f10", canVote: false };
    expect(ok(run(people, [])).result).toMatchObject({ total: 9000, needed: 2700 });
  });
  test("adjourned meeting: no quorum needed, or a least number of people", () => {
    const none = ok(run(flats(10), [], { attempt: "repeat", percent: { num: 0, den: 1 }, onFailure: "proceed" }));
    expect(none.result).toMatchObject({ needed: 0, met: true, failureAction: null });
    const two = (k: number) => ok(run(flats(10), here(...names(k)), { attempt: "repeat", percent: { num: 0, den: 1 }, floorPersons: { persons: 2 }, onFailure: "dissolve_if_requisitioned" })).result;
    expect(two(1)).toMatchObject({ met: false, failureAction: "dissolve_if_requisitioned" });
    expect(two(2).met).toBe(true);
  });
  test("a missing quorum value is a question, never a default", () => {
    const o = computeQuorum({ snapshot: { data: snap(flats(3)), verifiedByCaller: true }, present: [], params: {} });
    expect(o.ok).toBe(false);
    if (!o.ok && o.kind === "question") expect(o.questions.map((q) => q.field).sort()).toEqual(["attempt", "basis", "cap", "floorPersons", "onFailure", "percent", "proxies", "remote", "source", "strict"]);
    else throw new Error("expected questions");
  });
});

describe("the rule itself", () => {
  test("ceil is used for 'needed': 3/10 of 17 persons is 5.1, so 6", () => {
    expect(ok(run(flats(17), [], { basis: "persons" })).result.needed).toBe(6);
    expect(ceilShare(17n, 3n, 10n)).toBe(6n);
    expect(meetsShare(5n, 17n, 3n, 10n, false)).toBe(false);
    expect(meetsShare(6n, 17n, 3n, 10n, false)).toBe(true);
  });
  test("strict and not strict agree when the share is not exact", () => {
    for (const k of [5, 6]) {
      const a = ok(run(flats(17), here(...names(k)), { basis: "persons", strict: true })).result.met;
      const b = ok(run(flats(17), here(...names(k)), { basis: "persons", strict: false })).result.met;
      expect(a).toBe(b);
    }
  });
  test("failureAction is data: null when met, the caller's own value when not, and nothing is carried out", () => {
    for (const a of ["adjourn", "same_day_next_week", "proceed", "dissolve_if_requisitioned"] as const) {
      expect(ok(run(flats(10), [], { onFailure: a })).result.failureAction).toBe(a);
    }
    expect(ok(run(flats(10), here(...names(10)))).result.failureAction).toBeNull();
  });
  test("no floating point or rounding helpers are used in the source", async () => {
    for (const f of ["quorum", "params", "snapshot", "canonical"]) {
      const text = await Bun.file(new URL(`../src/${f}.ts`, import.meta.url)).text();
      expect(text).not.toMatch(/parseFloat|parseInt|Math\.(ceil|floor|round|trunc|pow)|toFixed/);
    }
  });
});

// Property test: `met` flips exactly at the threshold. A small seeded generator keeps it repeatable.
describe("property: met flips exactly at the threshold", () => {
  // mulberry32: small, seeded, good in every bit
  let seed = 123456789;
  const rnd = (n: number) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  test("persons basis, 400 random shares and sizes", () => {
    for (let t = 0; t < 400; t++) {
      const N = 1 + rnd(40), den = 1 + rnd(12), num = rnd(den + 1), strict = rnd(2) === 1;
      const people = flats(N);
      let first = -1, prev = false;
      for (let k = 0; k <= N; k++) {
        const r = ok(run(people, here(...names(k)), { basis: "persons", percent: { num, den }, strict })).result;
        // independent oracle: k/N compared with num/den by cross-multiplication
        const oracle = strict ? BigInt(k) * BigInt(den) > BigInt(N) * BigInt(num) : BigInt(k) * BigInt(den) >= BigInt(N) * BigInt(num);
        expect(r.met).toBe(oracle);
        if (prev) expect(r.met).toBe(true); // never goes back to false
        if (r.met && first < 0) { first = k; expect(k).toBe(r.minimumPresent); }
        if (!r.met) expect(k).toBeLessThan(r.minimumPresent);
        prev = r.met;
      }
      if (first < 0) expect(ok(run(people, here(...names(N)), { basis: "persons", percent: { num, den }, strict })).result.minimumPresent).toBeGreaterThan(N);
    }
  });
  test("weight basis: two holders, one present, every weight from 0 to the total", () => {
    for (let t = 0; t < 30; t++) {
      const total = 2 + rnd(60), den = 1 + rnd(9), num = rnd(den + 1), strict = rnd(2) === 1;
      for (let w = 1; w < total; w++) {
        const r = ok(run([{ n: "a", w }, { n: "b", w: total - w }], here("a"), { percent: { num, den }, strict })).result;
        const oracle = strict ? BigInt(w) * BigInt(den) > BigInt(total) * BigInt(num) : BigInt(w) * BigInt(den) >= BigInt(total) * BigInt(num);
        expect(r.total).toBe(total);
        expect(r.met).toBe(oracle);
        expect(r.met).toBe(w >= r.minimumPresent);
      }
    }
  });
});
