import { describe, expect, test } from "bun:test";
import { computeQuorum, confirmCheckIn, presentFromRows, type AttendanceRow, type CheckInMode } from "../src/index";
import { em, params, snap, type P } from "./helpers";

// The holder must confirm each proxy: one the holder declined is never counted. All values are TEST INPUTS, not law.
const EV = "ev-1";
const people: P[] = [{ n: "h", w: 1000, proxies: ["a", "b"] }, { n: "a", w: 2000 }, { n: "b", w: 3000 }, { n: "z", w: 800 }];
const data = (ps = people) => ({ data: snap(ps), verifiedByCaller: true });
const checkIn = (rows: AttendanceRow[], holder: string, mode: CheckInMode, self: boolean, proxies: string[], ps = people) => {
  const r = confirmCheckIn({ snapshot: data(ps), eventId: EV, holder: em(holder), rows, mode, confirm: { self, proxies: proxies.map(em) } });
  if (!r.ok) throw new Error("expected rows: " + JSON.stringify(r));
  return [...rows, ...r.newRows];
};
const present = (rows: AttendanceRow[], ps = people) => {
  const p = presentFromRows({ snapshot: data(ps), eventId: EV, rows });
  if (!p.ok) throw new Error("expected present: " + JSON.stringify(p));
  return p;
};
const quorum = (pr: unknown, over: Record<string, unknown> = {}, ps = people) =>
  computeQuorum({ snapshot: data(ps), present: pr as never, params: params({ proxies: "count", percent: { num: 0, den: 1 }, ...over }), expectedProxyEvent: EV });
const counted = (o: ReturnType<typeof quorum>) => { if (!o.ok) throw new Error(JSON.stringify(o)); return o.result.present; };

describe("a declined proxy is not counted (end to end)", () => {
  test("h confirms a, declines b: rows -> present -> quorum counts h and a only", () => {
    const rows = checkIn([], "h", "in_person", true, ["a"]);
    const p = present(rows);
    expect(p.present).toEqual([{ emailId: em("h"), mode: "in_person", proxiesConfirmed: [em("a")] }]);
    const q = quorum(p.present);
    expect(counted(q)).toBe(1000 + 2000); // before the fix: 6000, b was counted although declined
    expect(q.ok && q.report.find((l) => l.code === "proxy_not_confirmed")?.who).toBe(em("b"));
  });
  test("h confirms both: all three count", () => {
    expect(counted(quorum(present(checkIn([], "h", "in_person", true, ["a", "b"])).present))).toBe(6000);
  });
  test("h confirms none: the list is given and empty, and only h counts (weight, persons, with a cap)", () => {
    const p = present(checkIn([], "h", "in_person", true, []));
    expect(p.present).toEqual([{ emailId: em("h"), mode: "in_person", proxiesConfirmed: [] }]);
    expect(counted(quorum(p.present))).toBe(1000);
    expect(counted(quorum(p.present, { basis: "persons" }))).toBe(1);
    expect(counted(quorum(p.present, { cap: { share: { num: 1, den: 2 } } }))).toBe(1000);
  });
  test("the declined principal can still be present themselves and then counts for themselves", () => {
    const rows = checkIn(checkIn([], "h", "in_person", true, ["a"]), "b", "in_person", true, []);
    expect(counted(quorum(present(rows).present))).toBe(1000 + 2000 + 3000);
  });
  test("a holder with no proxies on the list gets an empty list and is never asked", () => {
    const p = present(checkIn([], "z", "in_person", true, []));
    expect(p.present).toEqual([{ emailId: em("z"), mode: "in_person", proxiesConfirmed: [] }]);
    expect(counted(quorum(p.present))).toBe(800);
  });
});

describe("rows that must not appear in the list", () => {
  test("a principal who is here in person: superseded, not listed", () => {
    const rows = checkIn(checkIn([], "h", "in_person", true, ["a", "b"]), "a", "in_person", true, []);
    const p = present(rows);
    expect(p.superseded.map((r) => r.emailId)).toEqual([em("a")]);
    expect(p.present.find((x) => x.emailId === em("h"))?.proxiesConfirmed).toEqual([em("b")]);
    expect(p.effective.some((r) => r.viaProxy && r.emailId === em("a"))).toBe(false);
  });
  test("a proxy that is no longer on the voter list: ended, not listed", () => {
    const rows = checkIn([], "h", "in_person", true, ["a", "b"]);
    const later: P[] = [{ n: "h", w: 1000, proxies: ["b"] }, { n: "a", w: 2000 }, { n: "b", w: 3000 }, { n: "z", w: 800 }];
    const p = present(rows, later);
    expect(p.ended.map((r) => r.emailId)).toEqual([em("a")]);
    expect(p.present[0]!.proxiesConfirmed).toEqual([em("b")]);
  });
  test("a proxy row whose holder is not checked in appears for nobody", () => {
    const rows: AttendanceRow[] = [{ eventId: EV, emailId: em("a"), mode: "in_person", viaProxy: true, heldBy: em("h"), unit: "U-a", weightMilli: 2000 }];
    expect(present(rows).present).toEqual([]);
  });
});

describe("computeQuorum: naming a principal the snapshot does not show is refused, never counted", () => {
  const cases: [string, string, string][] = [
    ["a stranger", "h", "nobody"],
    ["someone on the list who is not a principal of this holder", "h", "z"],
    ["another holder's principal", "z", "a"],
  ];
  for (const [label, holder, named] of cases) {
    test(label, () => {
      const pr = [{ emailId: em(holder), mode: "in_person", proxiesConfirmed: [em(named)] }];
      const o = quorum(pr);
      expect(o).toMatchObject({ ok: false, kind: "refused" });
      expect(o.ok === false && o.kind === "refused" && o.problems[0]!.message).toContain(em(named));
      expect(quorum(pr, { proxies: "ignore" })).toMatchObject({ ok: false, kind: "refused" });
    });
  }
  test("a holder who is not on the voter list cannot confirm anyone", () => {
    expect(quorum([{ emailId: em("ghost"), mode: "in_person", proxiesConfirmed: [em("a")] }])).toMatchObject({ ok: false, kind: "refused" });
  });
  test("a list that is not a list of e-mail IDs is refused", () => {
    expect(quorum([{ emailId: em("h"), mode: "in_person", proxiesConfirmed: "a@example.com" }])).toMatchObject({ ok: false, kind: "refused" });
    expect(quorum([{ emailId: em("h"), mode: "in_person", proxiesConfirmed: [5] }])).toMatchObject({ ok: false, kind: "refused" });
  });
  test("case and spacing are normalised; an entry listed twice merges its lists", () => {
    expect(counted(quorum([{ emailId: em("h"), mode: "in_person", proxiesConfirmed: ["  A@Example.com "] }]))).toBe(3000);
    expect(counted(quorum([{ emailId: em("h"), mode: "remote", proxiesConfirmed: [em("a")] }, { emailId: em("h"), mode: "in_person", proxiesConfirmed: [em("b")] }]))).toBe(6000);
  });
});

describe("computeQuorum: no list while proxies are counted is a question (the safer choice), never a guess", () => {
  test("a present holder with proxies on the list and no proxiesConfirmed", () => {
    const o = quorum([{ emailId: em("h"), mode: "in_person" }]);
    expect(o).toMatchObject({ ok: false, kind: "question" });
    if (!o.ok && o.kind === "question") { expect(o.questions[0]!.field).toBe("present.proxiesConfirmed"); expect(o.questions[0]!.ask).toContain(em("h")); }
  });
  test("an empty list is an answer: none confirmed", () => {
    expect(counted(quorum([{ emailId: em("h"), mode: "in_person", proxiesConfirmed: [] }]))).toBe(1000);
  });
  test("not asked when proxies are ignored, when the holder has no proxies, or when the holder is not counted anyway", () => {
    expect(counted(quorum([{ emailId: em("h"), mode: "in_person" }], { proxies: "ignore" }))).toBe(1000);
    expect(counted(quorum([{ emailId: em("z"), mode: "in_person" }]))).toBe(800);
    expect(counted(quorum([{ emailId: em("h"), mode: "remote" }, { emailId: em("z"), mode: "in_person" }], { remote: "ignore" }))).toBe(800);
  });
  test("a no-vote holder with proxies is asked too", () => {
    const ps: P[] = [{ n: "n", canVote: false, proxies: ["x"] }, { n: "x" }];
    expect(quorum([{ emailId: em("n"), mode: "in_person" }], {}, ps)).toMatchObject({ ok: false, kind: "question" });
    expect(counted(quorum([{ emailId: em("n"), mode: "in_person", proxiesConfirmed: [em("x")] }], {}, ps))).toBe(1000);
  });
});
