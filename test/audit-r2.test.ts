import { describe, expect, test } from "bun:test";
import { computeQuorum, effectiveRows, type AttendanceRow, type CheckInMode } from "../src/index";
import { em, params, snap, type P } from "./helpers";

// AT-3 audit follow-ups. All addresses are @example.com. All values are TEST INPUTS, not law.
const EV = "ev-1";
const people: P[] = [{ n: "h", w: 1000, proxies: ["a", "b"] }, { n: "a", w: 2000 }, { n: "b", w: 2000 }, { n: "g", w: 1000, proxies: ["a"] }];
const q = (present: unknown[], ps = people, over: Record<string, unknown> = {}) => {
  const o = computeQuorum({ snapshot: { data: snap(ps), verifiedByCaller: true }, present: present as never, params: params({ proxies: "count", percent: { num: 0, den: 1 }, ...over }), expectedProxyEvent: EV });
  if (!o.ok) throw new Error(JSON.stringify(o));
  return o;
};
const P = (n: string, conf: string[], mode: CheckInMode = "in_person") => ({ emailId: em(n), mode, proxiesConfirmed: conf.map(em) });

describe("the record binds exactly who was counted", () => {
  test("two different confirmed proxies of equal weight give different hashes", () => {
    const a = q([P("h", ["a"])]), b = q([P("h", ["b"])]);
    expect(a.result.present).toBe(b.result.present);
    expect(a.record.hash).not.toBe(b.record.hash);
  });
  test("the same principal counted for a different holder gives a different hash", () => {
    const a = q([P("h", ["a"]), P("g", [])]), b = q([P("h", []), P("g", ["a"])]);
    expect(a.result.present).toBe(b.result.present);
    expect(a.record.hash).not.toBe(b.record.hash);
  });
  test("two different people counted in their own right (equal weight) give different hashes", () => {
    const a = q([P("a", [])], people, { proxies: "ignore" }), b = q([P("b", [])], people, { proxies: "ignore" });
    expect(a.record.hash).not.toBe(b.record.hash);
  });
  test("the same set in any order gives the same hash", () => {
    const a = q([P("h", ["b", "a"]), P("g", [])]), b = q([P("g", []), P("h", ["a", "b"])]);
    expect(a.record.hash).toBe(b.record.hash);
  });
  test("no e-mail address is in the record, and the counts are given", () => {
    const o = q([P("h", ["a"]), P("g", [])]);
    expect(o.record.canonical).not.toContain("@");
    expect(o.record.canonical).not.toContain("example");
    const w = (o.record.record as { working: Record<string, unknown> }).working;
    expect(w.countedOwn).toBe(2);
    expect(w.countedProxies).toBe(1);
    expect(String(w.countedHash)).toMatch(/^[0-9a-f]{64}$/);
  });
});

const ps2: P[] = [{ n: "h", w: 1000, proxies: ["a"] }, { n: "a", w: 2000 }];
const row = (who: string, mode: CheckInMode, via?: string): AttendanceRow =>
  ({ eventId: EV, emailId: em(who), mode, viaProxy: via !== undefined, heldBy: via !== undefined ? em(via) : null, unit: "U-" + who, weightMilli: who === "a" ? 2000 : 1000 });
const eff = (rows: AttendanceRow[]) => effectiveRows({ snapshot: { data: snap(ps2), verifiedByCaller: true }, eventId: EV, rows });

describe("a proxy row's mode agrees with the holder's own row", () => {
  test("remote proxy row, holder later in person: corrected to in person", () => {
    const r = eff([row("h", "remote"), row("a", "remote", "h"), row("h", "in_person")]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.effective.find((x) => x.viaProxy)?.mode).toBe("in_person");
  });
  test("in-person proxy row but the holder is only remote: refused", () => {
    const r = eff([row("h", "remote"), row("a", "in_person", "h")]);
    expect(r.ok).toBe(false);
  });
  test("agreeing modes and a holder with no own row are unchanged", () => {
    const r = eff([row("h", "remote"), row("a", "remote", "h")]);
    expect(r.ok && r.effective.find((x) => x.viaProxy)?.mode).toBe("remote");
    const s = eff([row("a", "in_person", "h")]);
    expect(s.ok && s.effective[0]?.mode).toBe("in_person");
  });
});
