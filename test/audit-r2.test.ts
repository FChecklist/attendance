import { describe, expect, test } from "bun:test";
import { computeQuorum, confirmCheckIn, effectiveRows, presentFromRows, type AttendanceRow, type CheckInMode } from "../src/index";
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
  test("the same principal counted for a different holder gives a different countedHash (only heldBy differs)", () => {
    const ps: P[] = [{ n: "h", w: 1000, proxies: ["a", "b"] }, { n: "g", w: 1000, proxies: ["a", "b"] }, { n: "a", w: 2000 }, { n: "b", w: 2000 }];
    const a = q([P("h", ["a"]), P("g", ["b"])], ps), b = q([P("h", ["b"]), P("g", ["a"])], ps);
    expect(a.result.present).toBe(b.result.present);
    const wa = (a.record.record as { working: Record<string, unknown> }).working, wb = (b.record.record as { working: Record<string, unknown> }).working;
    const { countedHash: ha, ...ra } = wa, { countedHash: hb, ...rb } = wb;
    expect(ra).toEqual(rb); // tallies and counts are identical, so only the holder binding can tell them apart
    expect(ha).not.toBe(hb);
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
  test("in-person proxy row but the holder is only remote: read as remote, not refused", () => {
    const r = eff([row("h", "remote"), row("a", "in_person", "h")]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.effective.find((x) => x.viaProxy)?.mode).toBe("remote");
    const p = presentFromRows({ snapshot: { data: snap(ps2), verifiedByCaller: true }, eventId: EV, rows: [row("h", "remote"), row("a", "in_person", "h")] });
    expect(p.ok && p.present).toEqual([{ emailId: em("h"), mode: "remote", proxiesConfirmed: [em("a")] }]);
  });
  test("agreeing modes and a holder with no own row are unchanged", () => {
    const r = eff([row("h", "remote"), row("a", "remote", "h")]);
    expect(r.ok && r.effective.find((x) => x.viaProxy)?.mode).toBe("remote");
    const s = eff([row("a", "in_person", "h")]);
    expect(s.ok && s.effective[0]?.mode).toBe("in_person");
  });
});

describe("B1: a remote holder who asks for in person while adding proxies", () => {
  const ps3: P[] = [{ n: "h", w: 1000, proxies: ["a", "b"] }, { n: "a", w: 2000 }, { n: "b", w: 2000 }];
  const ctx = (rows: AttendanceRow[]) => ({ snapshot: { data: snap(ps3), verifiedByCaller: true }, eventId: EV, holder: em("h"), rows });
  const rowOf = (who: string, mode: CheckInMode, via?: string): AttendanceRow => ({ ...row(who, mode, via), weightMilli: who === "h" ? 1000 : 2000 });
  test("the auditor's minimal case is accepted and the proxy stays remote", () => {
    const first = confirmCheckIn({ ...ctx([]), mode: "remote", confirm: { self: true, proxies: ["a@example.com"] } });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = confirmCheckIn({ ...ctx(first.newRows), mode: "in_person", confirm: { self: false, proxies: ["b@example.com"] } });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.newRows.map((r) => [r.emailId, r.mode])).toEqual([["b@example.com", "remote"]]);
    expect(second.messages.join(" ")).toContain("recorded as remote");
    const all = [...first.newRows, ...second.newRows];
    const p = presentFromRows({ snapshot: { data: snap(ps3), verifiedByCaller: true }, eventId: EV, rows: all });
    expect(p.ok && p.present).toEqual([{ emailId: em("h"), mode: "remote", proxiesConfirmed: ["a@example.com", "b@example.com"] }]);
  });
  test("with self confirmed, the holder is recorded in person and the proxies follow", () => {
    const r = confirmCheckIn({ ...ctx([rowOf("h", "remote")]), mode: "in_person", confirm: { self: true, proxies: ["a@example.com"] } });
    expect(r.ok && r.newRows.map((x) => [x.emailId, x.mode])).toEqual([["h@example.com", "in_person"], ["a@example.com", "in_person"]]);
  });
  test("stored rows (in-person proxy row, remote holder) are accepted, not refused", () => {
    const rows = [rowOf("h", "remote"), rowOf("a", "in_person", "h")];
    expect(effectiveRows({ snapshot: { data: snap(ps3), verifiedByCaller: true }, eventId: EV, rows }).ok).toBe(true);
    expect(offer(rows)).toBe(true);
  });
  const offer = (rows: AttendanceRow[]) => confirmCheckIn({ ...ctx(rows), mode: "remote", confirm: { self: false, proxies: ["b@example.com"] } }).ok;
});
