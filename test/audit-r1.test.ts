import { describe, expect, test } from "bun:test";
import { computeQuorum } from "../src/index";
import { flats, here, ok, params, remote, run, snap } from "./helpers";

// Round 1 audit fixes. All values are TEST INPUTS, not law.
const base = { proxies: "count", percent: { num: 1, den: 2 } };

describe("B1: a present person with no vote of their own may hold proxies", () => {
  const people = [{ n: "h", canVote: false, proxies: ["x", "y"] }, { n: "x" }, { n: "y" }, { n: "z" }];
  test("their proxies count", () => {
    const r = ok(run(people, here("h"), base));
    expect(r.result).toMatchObject({ present: 2000, total: 3000, needed: 1500, met: true });
    expect(r.report.map((l) => l.code)).toContain("no_vote");
  });
  test("the cap still applies to them", () => {
    const r = ok(run(people, here("h"), { ...base, cap: { share: { num: 1, den: 3 } } }));
    expect(r.result.present).toBe(1000);
    expect(r.report.map((l) => l.code)).toContain("capped");
  });
  test("a remote holder counts when remote counts, and is reported with the reason when it does not", () => {
    expect(ok(run(people, remote("h"), base)).result.present).toBe(2000);
    const r = ok(run(people, remote("h"), { ...base, remote: "ignore" }));
    expect(r.result.present).toBe(0);
    expect(r.report.find((l) => l.code === "proxy_holder_not_counted")?.message).toContain("remotely");
  });
  test("a holder who may not attend is reported with the reason", () => {
    const p2 = [{ n: "h", canAttend: false, proxies: ["x"] }, { n: "x" }, { n: "z" }];
    const r = ok(run(p2, here("h"), base));
    expect(r.result.present).toBe(0);
    expect(r.report.find((l) => l.code === "proxy_holder_not_counted")?.message).toContain("may not attend");
  });
  test("a non-voting holder is not a person for the floor", () => {
    const r = ok(run(people, here("h"), { ...base, floorPersons: { persons: 1 }, floorProxied: "ignore" }));
    expect(r.result).toMatchObject({ personsCounted: 0, met: false, reason: "floor" });
  });
});

describe("B2: proxies counted from a v2 snapshot need the meeting's proxy event id", () => {
  const people = [{ n: "a", proxies: ["b"] }, { n: "b" }];
  const go = (extra: Record<string, unknown>, p = params({ proxies: "count" })) =>
    computeQuorum({ snapshot: { data: snap(people, { proxyEvent: "ev-OTHER" }), verifiedByCaller: true }, present: [{ emailId: "a@example.com", mode: "in_person", proxiesConfirmed: ["b@example.com"] }], params: p, ...extra });
  test("missing is a question", () => {
    const o = go({});
    expect(o).toMatchObject({ ok: false, kind: "question" });
    if (!o.ok && o.kind === "question") expect(o.questions.map((q) => q.field)).toEqual(["expectedProxyEvent"]);
  });
  test("a mismatch is refused, an empty id is refused, a match is used", () => {
    expect(go({ expectedProxyEvent: "ev-1" })).toMatchObject({ ok: false, kind: "refused" });
    expect(go({ expectedProxyEvent: "" })).toMatchObject({ ok: false, kind: "refused" });
    expect(go({ expectedProxyEvent: 5 })).toMatchObject({ ok: false, kind: "refused" });
    expect(go({ expectedProxyEvent: "ev-OTHER" })).toMatchObject({ ok: true });
  });
  test("not needed when proxies are not counted", () => {
    expect(go({}, params({ proxies: "ignore" }))).toMatchObject({ ok: true });
  });
});

describe("B3: who counts for the floor", () => {
  const floor = { floorPersons: { persons: 2 }, percent: { num: 0, den: 1 } };
  test("two people of one unit are two persons", () => {
    const people = [{ n: "a", unit: "U" }, { n: "b", unit: "U" }, { n: "c" }];
    const r = ok(run(people, here("a", "b"), { ...floor, proxies: "ignore" }));
    expect(r.result).toMatchObject({ personsCounted: 2, met: true });
  });
  test("floorProxied is a question when there is a floor and proxies count", () => {
    const o = run([{ n: "a", proxies: ["b"] }, { n: "b" }], here("a"), { ...floor, proxies: "count" });
    expect(o).toMatchObject({ ok: false, kind: "question" });
    if (!o.ok && o.kind === "question") expect(o.questions.map((q) => q.field)).toEqual(["floorProxied"]);
  });
  test("it is not asked when there is no floor, or proxies are not counted", () => {
    expect(run(flats(2), here("f1"), { proxies: "count", floorPersons: "none" })).toMatchObject({ ok: true });
    expect(run(flats(2), here("f1"), { proxies: "ignore", floorPersons: { persons: 1 } })).toMatchObject({ ok: true });
  });
  test("a proxied person counts for the floor only when you say so", () => {
    const people = [{ n: "a", proxies: ["b"] }, { n: "b" }];
    expect(ok(run(people, here("a"), { ...floor, proxies: "count", floorProxied: "count" })).result).toMatchObject({ personsCounted: 2, met: true });
    expect(ok(run(people, here("a"), { ...floor, proxies: "count", floorProxied: "ignore" })).result).toMatchObject({ personsCounted: 1, met: false });
  });
  test("a wrong floorProxied is refused", () => {
    expect(run(flats(2), here("f1"), { proxies: "count", floorProxied: "maybe" })).toMatchObject({ ok: false, kind: "refused" });
  });
});

describe("the result says why quorum is not met", () => {
  const people = flats(4);
  const f = { floorPersons: { persons: 2 }, floorProxied: "ignore" };
  test("share, floor, both, or null", () => {
    expect(ok(run(people, here("f1", "f2", "f3"), { percent: { num: 1, den: 2 }, ...f })).result).toMatchObject({ met: true, reason: null });
    expect(ok(run(people, here("f1"), { percent: { num: 1, den: 4 }, ...f })).result).toMatchObject({ met: false, reason: "floor", present: 1000, needed: 1000, floorPersons: 2, personsCounted: 1 });
    expect(ok(run(people, here("f1", "f2"), { percent: { num: 3, den: 4 }, ...f })).result).toMatchObject({ met: false, reason: "share" });
    expect(ok(run(people, here("f1"), { percent: { num: 3, den: 4 }, ...f })).result).toMatchObject({ met: false, reason: "share_and_floor" });
  });
  test("a strict exact share shows minimumPresent with reason share", () => {
    expect(ok(run(flats(2), here("f1"), { percent: { num: 1, den: 2 }, strict: true })).result).toMatchObject({ present: 1000, needed: 1000, minimumPresent: 1001, met: false, reason: "share" });
  });
});

describe("very large valid values never throw", () => {
  test("the informational product is a string", () => {
    const people = [1, 2, 3].map((i) => ({ n: "u" + i, w: 1_000_000_000 }));
    const o = run(people, here("u1", "u2"), { percent: { num: 6666667, den: 10000000 } });
    expect(o.ok).toBe(true);
    if (o.ok) expect((o.record.record as any).working.exactShareTimesDen).toBe("20000001000000000");
    const one = run([{ n: "big", w: 9_000_000_000_000_000 }], here("big"), { percent: { num: 9_000_000_000_000_000, den: 9_000_000_000_000_000 } });
    expect(one).toMatchObject({ ok: true });
  });
  test("a total too large to report is refused, not thrown", () => {
    const people = [{ n: "a", w: Number.MAX_SAFE_INTEGER }, { n: "b", w: Number.MAX_SAFE_INTEGER }];
    expect(() => run(people, here("a"), {})).not.toThrow();
    expect(run(people, here("a"), {})).toMatchObject({ ok: false, kind: "refused" });
  });
});

describe("unknown keys in params are refused", () => {
  test("a misspelt key", () => {
    const o = computeQuorum({ snapshot: { data: snap(flats(2)), verifiedByCaller: true }, present: [], params: { ...params(), strikt: true } as any });
    expect(o).toMatchObject({ ok: false, kind: "refused" });
    if (!o.ok && o.kind === "refused") expect(o.problems.map((p) => p.field)).toContain("strikt");
  });
});
