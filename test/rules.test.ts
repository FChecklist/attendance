import { describe, expect, test } from "bun:test";
import { computeQuorum } from "../src/index";
import { em, flats, here, names, ok, params, remote, run, snap } from "./helpers";

// Worked examples are SHAPED like the three places named. Every parameter is a TEST INPUT, labelled as such, not the law of any place.
describe("worked examples (parameters are test inputs, not law)", () => {
  test("Australia-shaped: weight by unit entitlement, proxies and remote count", () => {
    const lots = [{ n: "lot1", w: 4000 }, { n: "lot2", w: 3000 }, { n: "lot3", w: 2000 }, { n: "lot4", w: 1000 }]; // total 10000
    const p = { basis: "weight", percent: { num: 1, den: 4 }, strict: false, proxies: "count", remote: "count", onFailure: "adjourn" };
    const people = [...lots.slice(0, 3), { n: "lot4", w: 1000, proxies: ["lot3"] }].map((x, i) => (i === 3 ? { ...x, proxies: ["lot3"] } : x));
    const a = ok(run(people, [...here("lot2"), ...remote("lot4")], p));
    // lot2 (3000) + lot4 (1000) + the proxy lot4 holds for lot3 (2000) = 6000 of 10000
    expect(a.result).toMatchObject({ present: 6000, needed: 2500, met: true, basis: "weight", failureAction: null });
    const b = ok(run(people, here("lot3"), p));
    expect(b.result).toMatchObject({ present: 2000, needed: 2500, met: false, failureAction: "adjourn" });
  });

  test("Singapore-shaped: weight by share value, the first meeting fails, the repeat meeting is judged on its own values", () => {
    const members = [{ n: "m1", w: 50000 }, { n: "m2", w: 30000 }, { n: "m3", w: 15000 }, { n: "m4", w: 5000 }];
    const first = { attempt: "first", basis: "weight", percent: { num: 1, den: 2 }, strict: true, onFailure: "same_day_next_week", proxies: "count", cap: "none" };
    const f = ok(run(members, here("m3", "m4"), first));
    expect(f.result).toMatchObject({ met: false, failureAction: "same_day_next_week", needed: 50000, minimumPresent: 50001 });
    // the repeat meeting: the caller passes the repeat meeting's own values (test input: any two members)
    const repeat = { attempt: "repeat", basis: "weight", percent: { num: 0, den: 1 }, strict: false, floorPersons: { persons: 2 }, floorProxied: "ignore", onFailure: "dissolve_if_requisitioned", proxies: "count" };
    const r2 = ok(run(members, here("m3", "m4"), repeat));
    expect(r2.result).toMatchObject({ met: true, failureAction: null });
    expect((r2.record.record as any).params.attempt).toBe("repeat");
    expect(ok(run(members, here("m4"), repeat)).result).toMatchObject({ met: false, failureAction: "dissolve_if_requisitioned" });
  });

  test("Ireland-shaped: number of persons, one person one vote, remote not counted, proxies not counted", () => {
    const people = flats(9).map((p) => ({ ...p, w: 1000 }));
    const p = { basis: "persons", percent: { num: 1, den: 3 }, strict: false, remote: "ignore", proxies: "ignore", onFailure: "adjourn" };
    const r = ok(run(people, [...here("f1", "f2"), ...remote("f3", "f4")], p));
    expect(r.result).toMatchObject({ total: 9, needed: 3, present: 2, met: false });
    expect(r.report.filter((l) => l.code === "remote_not_counted").length).toBe(2);
    expect(ok(run(people, [...here("f1", "f2", "f3"), ...remote("f4")], p)).result.met).toBe(true);
  });
});

describe("a person counts once, and nothing is dropped silently", () => {
  const p = { basis: "weight", proxies: "count", percent: { num: 1, den: 2 } };
  test("principal present in person wins over their proxy", () => {
    const people = [{ n: "a", proxies: ["b"] }, { n: "b" }, { n: "c" }, { n: "d" }];
    const r = ok(run(people, here("a", "b"), p));
    expect(r.result.present).toBe(2000);
    expect(r.report.find((l) => l.code === "principal_present")?.who).toBe(em("b"));
  });
  test("principal present remotely when remote counts: also counts as themselves, not twice", () => {
    const people = [{ n: "a", proxies: ["b"] }, { n: "b" }];
    expect(ok(run(people, [...here("a"), ...remote("b")], p)).result.present).toBe(2000);
  });
  test("principal present remotely when remote does NOT count: the proxy still stands", () => {
    const people = [{ n: "a", proxies: ["b"] }, { n: "b" }];
    const r = ok(run(people, [...here("a"), ...remote("b")], { ...p, remote: "ignore" }));
    expect(r.result.present).toBe(2000);
    expect(r.report.map((l) => l.code)).toContain("remote_not_counted");
  });
  test("the same person listed twice counts once; in person wins over remote", () => {
    const people = flats(4);
    const r = ok(run(people, [...here("f1"), ...here("f1"), ...remote("f1")], { ...p, remote: "ignore" }));
    expect(r.result.present).toBe(1000);
    expect(r.report.find((l) => l.code === "listed_twice")?.who).toBe(em("f1"));
    const mixed = ok(run(people, [...remote("f2"), ...here("F2")], { ...p, remote: "ignore" }));
    expect(mixed.result.present).toBe(1000);
  });
  test("e-mail IDs are matched without regard to case or spaces", () => {
    const r = ok(run(flats(4), [{ emailId: "  F1@Example.COM ", mode: "in_person" }], p));
    expect(r.result.present).toBe(1000);
  });
  test("people who may not attend, have no vote, or are not on the list are reported and not counted", () => {
    const people = [{ n: "a" }, { n: "b", canAttend: false }, { n: "c", canVote: false }, { n: "d" }];
    const r = ok(run(people, [...here("a", "b", "c"), { emailId: em("stranger"), mode: "in_person" }], p));
    expect(r.result.present).toBe(1000);
    expect(r.report.map((l) => l.code).sort()).toEqual(["may_not_attend", "no_vote", "not_on_snapshot"]);
  });
  test("two people of one unit: the unit's weight counts once (weight basis) but both count as persons", () => {
    const people = [{ n: "a", unit: "U1", w: 5000 }, { n: "b", unit: "U1", w: 5000 }, { n: "c", w: 5000 }];
    const w = ok(run(people, here("a", "b"), { basis: "weight", proxies: "ignore" }));
    expect(w.result).toMatchObject({ present: 5000, total: 10000 });
    expect(w.report.map((l) => l.code)).toContain("same_unit_counted_once");
    const pe = ok(run(people, here("a", "b"), { basis: "persons", proxies: "ignore" }));
    expect(pe.result).toMatchObject({ present: 2, total: 3 });
  });
  test("a proxy whose unit is already counted is not counted again", () => {
    const people = [{ n: "a", unit: "U1" }, { n: "b", unit: "U1" }, { n: "h", proxies: ["b"] }];
    const r = ok(run(people, here("a", "h"), p));
    expect(r.result.present).toBe(2000);
    expect(r.report.map((l) => l.code)).toContain("principal_unit_already_counted");
  });
  test("proxies set to 'ignore': reported, not counted", () => {
    const people = [{ n: "a", proxies: ["b"] }, { n: "b" }];
    const r = ok(run(people, here("a"), { ...p, proxies: "ignore" }));
    expect(r.result.present).toBe(1000);
    expect(r.report.map((l) => l.code)).toEqual(["proxy_ignored_by_rule"]);
  });
  test("a proxy held by someone who is not counted is reported, and not counted", () => {
    const people = [{ n: "a", proxies: ["b"] }, { n: "b" }];
    const r = ok(run(people, remote("a"), { ...p, remote: "ignore" }));
    expect(r.result.present).toBe(0);
    expect(r.report.map((l) => l.code).sort()).toEqual(["proxy_holder_not_counted", "remote_not_counted"]);
  });
  test("a proxy for someone who is not on the list, or may not vote, or is held twice", () => {
    const people = [{ n: "a", proxies: ["ghost", "nv"] }, { n: "nv", canVote: false }, { n: "h2", proxies: ["x"] }, { n: "h3", proxies: ["x"] }, { n: "x" }];
    const r = ok(run(people, here("a", "h2", "h3"), p));
    expect(r.report.map((l) => l.code).sort()).toEqual(["principal_cannot_vote", "principal_not_on_snapshot", "proxy_listed_twice"]);
    expect(r.result.present).toBe(4000); // a, h2, h3 and x once
  });
  test("version 1 file with 'proxies count' is refused with a plain explanation", () => {
    const o = run(flats(3), [], { proxies: "count" }, { version: 1 });
    expect(o).toMatchObject({ ok: false, kind: "refused" });
    expect(ok(run(flats(3), here("f1"), { proxies: "ignore" }, { version: 1 })).result.present).toBe(1000);
  });
});

describe("refusals: bad or unverified input", () => {
  const go = (data: unknown, verified = true, present: any = []) => computeQuorum({ snapshot: { data, verifiedByCaller: verified }, present, params: params() });
  test("a snapshot you have not verified is refused, and the message says what to check", () => {
    const o = go(snap(flats(3)), false);
    expect(o).toMatchObject({ ok: false, kind: "refused" });
    expect(JSON.stringify(o)).toContain("do not check the signature");
  });
  test("unsigned, tampered counts, odd version, unknown field, duplicate person, bad e-mail", () => {
    const refuse = (tweak: (s: Record<string, any>) => void) => expect(go(snap(flats(3), { tweak }))).toMatchObject({ ok: false, kind: "refused" });
    refuse((s) => { delete s.signature; });
    refuse((s) => { s.counts.canVote = 99; });
    refuse((s) => { s.snapshotVersion = 3; });
    refuse((s) => { s.extra = 1; });
    refuse((s) => { s.people[1].emailId = s.people[0].emailId; });
    refuse((s) => { s.people[0].emailId = "not an address"; });
    refuse((s) => { s.asOf = "2026-02-30"; });
    refuse((s) => { s.people[0].weightMilli = -1; });
    refuse((s) => { s.people[0].weightMilli = 1.5; });
    refuse((s) => { s.people[0].unit = "same"; s.people[1].unit = "same"; s.people[1].weightMilli = 2000; });
    refuse((s) => { s.snapshotFingerprint = "xyz"; });
    expect(go(null)).toMatchObject({ ok: false, kind: "refused" });
  });
  test("bad present list: odd address, odd mode, not a list", () => {
    expect(go(snap(flats(3)), true, [{ emailId: "nope", mode: "in_person" }])).toMatchObject({ ok: false, kind: "refused" });
    expect(go(snap(flats(3)), true, [{ emailId: em("f1"), mode: "phone" }])).toMatchObject({ ok: false, kind: "refused" });
    expect(go(snap(flats(3)), true, "f1")).toMatchObject({ ok: false, kind: "refused" });
  });
  test("a snapshot made for another meeting is refused when you name the meeting", () => {
    const o = computeQuorum({ snapshot: { data: snap(flats(3), { proxyEvent: "ev-1" }), verifiedByCaller: true }, present: [], params: params(), expectedProxyEvent: "ev-2" });
    expect(o).toMatchObject({ ok: false, kind: "refused" });
  });
  test("wrong kinds of parameter are refused, not guessed", () => {
    for (const bad of [{ percent: { num: 3, den: 0 } }, { percent: { num: 5, den: 3 } }, { percent: 0.3 }, { percent: { num: 1.5, den: 2 } }, { strict: "yes" }, { basis: "shares" }, { onFailure: "explode" }, { cap: { share: { num: 0, den: 3 } } }, { floorPersons: 0 }]) {
      expect(run(flats(3), [], bad)).toMatchObject({ ok: false, kind: "refused" });
    }
  });
  test("nobody who may vote is refused", () => {
    expect(run([{ n: "a", canVote: false }], [])).toMatchObject({ ok: false, kind: "refused" });
  });
  test("a limit that leaves one holder nothing is refused", () => {
    expect(run(flats(3), [], { basis: "persons", cap: { share: { num: 1, den: 10 } } })).toMatchObject({ ok: false, kind: "refused" });
  });
});

describe("missing values are plain questions", () => {
  test("each missing parameter asks one question in gentle wording, never a default", () => {
    const full = params();
    for (const k of Object.keys(full)) {
      const p = { ...full }; delete p[k];
      const o = computeQuorum({ snapshot: { data: snap(flats(3)), verifiedByCaller: true }, present: [], params: p });
      expect(o.ok).toBe(false);
      if (o.ok || o.kind !== "question") throw new Error("expected a question for " + k);
      expect(o.questions.map((q) => q.field)).toEqual([k]);
      expect(o.questions[0]!.ask).toMatch(/\?/);
      expect(o.questions[0]!.ask).not.toMatch(/invalid|error|illegal|failed/i);
    }
  });
  test("a rule-pack source that has not been confirmed is a question; confirmed, its text is kept and never read for numbers", () => {
    const src = { kind: "rule_pack", packId: "test-pack", text: "one third of members (TEST TEXT)", confirm: "Please check this against your own rules.", confirmedByOrganizer: false };
    const o = run(flats(3), [], { source: src });
    expect(o).toMatchObject({ ok: false, kind: "question" });
    const done = ok(run(flats(6), [], { source: { ...src, confirmedByOrganizer: true }, basis: "persons", percent: { num: 1, den: 2 } }));
    expect(done.result.needed).toBe(3); // from the typed percent, not from the words "one third"
    expect(done.record.canonical).toContain("one third of members (TEST TEXT)");
  });
});

describe("the canonical record and its hash", () => {
  const people = [{ n: "a", proxies: ["b"] }, ...flats(5).map((f) => ({ ...f, n: "p" + f.n })), { n: "b" }];
  const base = () => ok(run(people, here("a", "pf1"), { proxies: "count" }));
  test("same input gives the same bytes and hash; any change in the input changes the hash", () => {
    const a = base(), b = base();
    expect(a.record.canonical).toBe(b.record.canonical);
    expect(a.record.hash).toBe(b.record.hash);
    expect(a.record.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(ok(run(people, here("a", "pf1", "pf2"), { proxies: "count" })).record.hash).not.toBe(a.record.hash);
    expect(ok(run(people, here("a", "pf1"), { proxies: "count", strict: true })).record.hash).not.toBe(a.record.hash);
  });
  test("the order people are listed in does not change the record", () => {
    const x = ok(run(people, here("a", "pf1", "pf2"), { proxies: "count" })), y = ok(run(people, here("pf2", "pf1", "a"), { proxies: "count" }));
    expect(x.record.hash).toBe(y.record.hash);
  });
  test("it carries the working, says the signature was not checked here, and holds no e-mail ID", () => {
    const a = base();
    const text = a.record.canonical;
    expect(text).not.toContain("@");
    expect(text).toContain("not checked by this library");
    expect(text).toContain("presentListHash");
    expect(text).toContain("\"met\":true");
    expect(JSON.parse(text).result).toEqual(a.result);
    expect(text).not.toMatch(/[A-Za-z]:\\|\/Users\/|\/home\//);
  });
  test("canonical form: keys sorted, no spaces, whole numbers only", () => {
    const t = base().record.canonical;
    expect(t.startsWith("{\"kind\":\"quorum\",\"params\":")).toBe(true);
    expect(t).not.toMatch(/\d\.\d/);
    expect(t.replace(/"(?:[^"\\]|\\.)*"/g, '""')).not.toMatch(/\s/); // no spaces outside strings
  });
  test("the report (for the Organizer's screen) carries the names, the record does not", () => {
    const a = ok(run(people, [...here("a"), { emailId: em("stranger"), mode: "in_person" }], { proxies: "count" }));
    expect(a.report[0]!.message).toContain("you gave us");
    expect(a.record.canonical).not.toContain("stranger");
  });
});
