import { describe, expect, test } from "bun:test";
import { computeQuorum, confirmCheckIn, effectiveRows, offerCheckIn, presentFromRows, type AttendanceRow, type CheckInMode } from "../src/index";
import { em, params, snap, type P } from "./helpers";

// AT-3 tests. All addresses are @example.com. All parameter values are TEST INPUTS, not law.
const EV = "ev-1";
const W: Record<string, number> = { a: 2000, b: 3000, c: 500, d: 4000, e: 700, g: 1500, z: 800 };
const fill = (ps: P[]): P[] => ps.map((p) => ({ w: W[p.n] ?? 1000, ...p }));
const row = (who: string, mode: CheckInMode = "in_person", via?: string, w = W[who] ?? 1000): AttendanceRow =>
  ({ eventId: EV, emailId: em(who), mode, viaProxy: via !== undefined, heldBy: via !== undefined ? em(via) : null, unit: "U-" + who, weightMilli: w });
const base = (people: P[], rows: unknown[] = [], holder = "h", opts: Parameters<typeof snap>[1] = {}) =>
  ({ snapshot: { data: snap(fill(people), opts), verifiedByCaller: true }, eventId: EV, holder: holder.includes("@") ? holder : em(holder), rows });
const confirm = (people: P[], rows: unknown[], holder: string, mode: CheckInMode, self: boolean, proxies: string[], opts: Parameters<typeof snap>[1] = {}) =>
  confirmCheckIn({ ...base(people, rows, holder, opts), mode, confirm: { self, proxies: proxies.map((n) => (n.includes("@") ? n : em(n))) } });
const offer = (people: P[], rows: unknown[] = [], holder = "h", opts: Parameters<typeof snap>[1] = {}) => {
  const o = offerCheckIn(base(people, rows, holder, opts));
  if (!o.ok) throw new Error("expected an offer: " + JSON.stringify(o));
  return o.offer;
};
const good = (o: ReturnType<typeof confirmCheckIn>) => { if (!o.ok) throw new Error("expected rows: " + JSON.stringify(o)); return o; };
const messages = (o: { ok: boolean; problems?: { message: string }[] }) => (o as { problems: { message: string }[] }).problems.map((p) => p.message).join(" | ");

const trio: P[] = [{ n: "h", w: 1000, proxies: ["a", "b"] }, { n: "a", w: 2000 }, { n: "b", w: 3000 }, { n: "z" }];

describe("step 1: what can be offered", () => {
  test("self and each valid proxy are offered, each with its own weight, and nothing is preselected", () => {
    const o = offer(trio);
    expect(o.self).toMatchObject({ offered: true, alreadyRecorded: false, weightMilli: 1000, canVote: true });
    expect(o.proxies.map((p) => [p.emailId, p.weightMilli])).toEqual([[em("a"), 2000], [em("b"), 3000]]);
    expect(o.notOffered).toEqual([]);
    expect(JSON.stringify(o)).not.toContain("selected");
    expect(o).toMatchObject({ eventId: EV, snapshotVersion: 2, holder: em("h") });
  });
  test("the limit is whatever the voter list shows: a holder with two proxies is offered two, never a third", () => {
    // the register limited this holder to two of three requested appointments, so c is simply absent
    const people: P[] = [{ n: "h", proxies: ["a", "b"] }, { n: "a" }, { n: "b" }, { n: "c" }];
    expect(offer(people).proxies.length).toBe(2);
    const r = confirm(people, [], "h", "in_person", true, ["a", "b", "c"]);
    expect(r.ok).toBe(false);
    expect(messages(r as never)).toContain(em("c"));
    expect(messages(r as never)).toContain("Nothing was recorded");
  });
  test("an expired or revoked proxy is absent from the voter list: it is not offered and is refused if asked for", () => {
    const people: P[] = [{ n: "h" }, { n: "a" }]; // the register no longer lists a for h
    const o = offer(people);
    expect(o.proxies).toEqual([]);
    expect(o.proxyNote).toContain("no proxies");
    const r = confirm(people, [], "h", "in_person", true, ["a"]);
    expect(r).toMatchObject({ ok: false, kind: "refused" });
    expect(messages(r as never)).toContain("not offered a proxy");
  });
  test("a principal who is already present in person wins: their proxy is not offered, with a plain reason", () => {
    const o = offer(trio, [row("a", "in_person")]);
    expect(o.proxies.map((p) => p.emailId)).toEqual([em("b")]);
    expect(o.notOffered).toMatchObject([{ emailId: em("a"), code: "principal_present" }]);
    expect(o.notOffered[0]!.message).toContain("here in person");
    expect(confirm(trio, [row("a", "in_person")], "h", "in_person", true, ["a", "b"])).toMatchObject({ ok: false });
  });
  test("a principal who checked in remotely does not block the proxy (only in person wins), and it says so", () => {
    const o = offer(trio, [row("a", "remote")]);
    expect(o.proxies.find((p) => p.emailId === em("a"))).toMatchObject({ principalAlsoRemote: true });
  });
  test("a principal with no vote, one not on the list, and a proxy to oneself are each not offered with a reason", () => {
    const people: P[] = [{ n: "h", proxies: ["nv", "ghost", "h"] }, { n: "nv", canVote: false }];
    const o = offer(people);
    expect(o.proxies).toEqual([]);
    expect(Object.fromEntries(o.notOffered.map((n) => [n.emailId, n.code]))).toEqual({
      [em("nv")]: "principal_cannot_vote", [em("ghost")]: "principal_not_on_voter_list", [em("h")]: "proxy_to_self",
    });
  });
  test("someone else already checked in for the principal: not offered, and the other holder is not named", () => {
    const people: P[] = [{ n: "h", proxies: ["a"] }, { n: "g", proxies: ["a"] }, { n: "a" }];
    const o = offer(people, [row("g", "in_person"), row("a", "in_person", "g")]);
    expect(o.notOffered).toMatchObject([{ emailId: em("a"), code: "taken_by_other_holder" }]);
    expect(JSON.stringify(o.notOffered)).not.toContain(em("g"));
  });
  test("the holder's own right to attend: a holder who may not attend is offered nothing, and why", () => {
    const people: P[] = [{ n: "h", canAttend: false, proxies: ["a"] }, { n: "a" }];
    const o = offer(people);
    expect(o.self).toMatchObject({ offered: false, code: "may_not_attend" });
    expect(o.proxies).toEqual([]);
    expect(o.notOffered).toMatchObject([{ code: "holder_cannot_attend" }]);
    expect(confirm(people, [], "h", "in_person", true, ["a"])).toMatchObject({ ok: false });
    expect(confirm(people, [], "h", "in_person", false, ["a"])).toMatchObject({ ok: false });
  });
  test("a person who is not on the voter list is offered nothing", () => {
    const o = offer(trio, [], "stranger");
    expect(o.self).toMatchObject({ offered: false, code: "not_on_voter_list" });
    expect(o.proxies).toEqual([]);
  });
  test("a holder with no vote of their own can attend, is told so, and is still offered their proxies", () => {
    const people: P[] = [{ n: "h", canVote: false, proxies: ["a"] }, { n: "a" }];
    const o = offer(people);
    expect(o.self).toMatchObject({ offered: true, canVote: false, weightMilli: 0 });
    expect(o.self.message).toContain("no vote of your own");
    expect(o.proxies.length).toBe(1);
  });
  test("a version 1 voter list carries no proxies: only self is offered, with a note", () => {
    const o = offer([{ n: "h" }, { n: "a" }], [], "h", { version: 1 });
    expect(o.snapshotVersion).toBe(1);
    expect(o.self.offered).toBe(true);
    expect(o.proxies).toEqual([]);
    expect(o.proxyNote).toContain("version 1");
    const r = confirm([{ n: "h" }, { n: "a" }], [], "h", "in_person", true, ["a"], { version: 1 });
    expect(r).toMatchObject({ ok: false, kind: "refused" });
    expect(good(confirm([{ n: "h" }], [], "h", "in_person", true, [], { version: 1 })).newRows.length).toBe(1);
  });
});

describe("step 2: only what the person confirmed", () => {
  test("self plus every confirmed proxy: one row each, flagged viaProxy with the holder link and the mode", () => {
    const r = good(confirm(trio, [], "h", "in_person", true, ["a", "b"]));
    expect(r.newRows).toEqual([row("h"), row("a", "in_person", "h", 2000), row("b", "in_person", "h", 3000)]);
    expect(r.instructions).toEqual([]);
    expect(r.alreadyRecorded).toEqual([]);
  });
  test("remote: the mode on every row is remote", () => {
    const r = good(confirm(trio, [], "h", "remote", true, ["a"]));
    expect(r.newRows.map((x) => x.mode)).toEqual(["remote", "remote"]);
  });
  test("a holder may confirm only some of the offered proxies: nothing else is added", () => {
    const r = good(confirm(trio, [], "h", "in_person", true, ["b"]));
    expect(r.newRows.map((x) => x.emailId)).toEqual([em("h"), em("b")]);
  });
  test("self only, with nothing else ticked, adds nothing for the proxies", () => {
    expect(good(confirm(trio, [], "h", "in_person", true, [])).newRows).toEqual([row("h")]);
  });
  test("nothing chosen is refused; a missing confirmation is a question, not a default", () => {
    expect(confirm(trio, [], "h", "in_person", false, [])).toMatchObject({ ok: false, kind: "refused" });
    const q = confirmCheckIn({ ...base(trio), mode: "in_person" } as never);
    expect(q).toMatchObject({ ok: false, kind: "question" });
    const m = confirmCheckIn({ ...base(trio), confirm: { self: true, proxies: [] } } as never);
    expect(m).toMatchObject({ ok: false, kind: "question" });
  });
  test("a badly shaped confirmation is refused (self must be true or false, proxies must be a list of addresses)", () => {
    for (const c of [{ self: "yes", proxies: [] }, { self: true }, { self: true, proxies: "a" }, { self: true, proxies: [5] }, { self: true, proxies: ["not an address"] }, [], "x"]) {
      expect(confirmCheckIn({ ...base(trio), mode: "in_person", confirm: c } as never)).toMatchObject({ ok: false, kind: "refused" });
    }
    expect(confirmCheckIn({ ...base(trio), mode: "sideways", confirm: { self: true, proxies: [] } } as never)).toMatchObject({ ok: false, kind: "refused" });
  });
  test("a proxy needs the holder to be checked in too: confirming only a proxy is refused, unless the holder is already in", () => {
    const r = confirm(trio, [], "h", "in_person", false, ["a"]);
    expect(r).toMatchObject({ ok: false });
    expect(messages(r as never)).toContain("checked in yourself too");
    expect(good(confirm(trio, [row("h")], "h", "in_person", false, ["a"])).newRows).toEqual([row("a", "in_person", "h", 2000)]);
  });
  test("an unconfirmed offer records nothing, and one bad entry refuses the whole check-in", () => {
    const people: P[] = [{ n: "h", proxies: ["a", "nv"] }, { n: "a" }, { n: "nv", canVote: false }];
    const r = confirm(people, [], "h", "in_person", true, ["a", "nv"]);
    expect(r).toMatchObject({ ok: false, kind: "refused" });
    expect("newRows" in r).toBe(false);
  });
  test("a person cannot be checked in as their own proxy", () => {
    expect(confirm(trio, [], "h", "in_person", true, ["h"])).toMatchObject({ ok: false });
  });
});

describe("idempotent, duplicates and case variants", () => {
  test("repeating a check-in adds no second row", () => {
    const first = good(confirm(trio, [], "h", "in_person", true, ["a", "b"]));
    const again = good(confirm(trio, first.newRows, "h", "in_person", true, ["a", "b"]));
    expect(again.newRows).toEqual([]);
    expect(again.alreadyRecorded.length).toBe(3);
    const third = good(confirm(trio, [...first.newRows, ...again.newRows], "h", "remote", true, ["a"]));
    expect(third.newRows).toEqual([]);
  });
  test("upper-case, spaced and repeated addresses count once", () => {
    const r = good(confirmCheckIn({ ...base(trio, [], " H@Example.COM "), mode: "in_person", confirm: { self: true, proxies: ["A@EXAMPLE.com", "a@example.com ", " a@Example.com"] } }));
    expect(r.newRows).toEqual([row("h"), row("a", "in_person", "h", 2000)]);
  });
  test("rows that are already stored with case variants or twice are read as one", () => {
    const stored = [{ ...row("a", "in_person"), emailId: "A@EXAMPLE.COM" }, row("a", "in_person"), row("h"), row("h")];
    const e = effectiveRows({ snapshot: base(trio).snapshot, eventId: EV, rows: stored });
    expect(e).toMatchObject({ ok: true });
    if (e.ok) expect(e.effective.map((x) => x.emailId)).toEqual([em("a"), em("h")]);
    expect(good(confirm(trio, stored, "h", "in_person", true, [])).newRows).toEqual([]);
  });
  test("remote first, then in person: one new own row (in person), the proxies already recorded stay", () => {
    const first = good(confirm(trio, [], "h", "remote", true, ["a"]));
    const later = good(confirm(trio, first.newRows, "h", "in_person", true, ["a", "b"]));
    expect(later.newRows).toEqual([row("h", "in_person"), row("b", "in_person", "h", 3000)]);
    const all = [...first.newRows, ...later.newRows];
    const p = presentFromRows({ snapshot: base(trio).snapshot, eventId: EV, rows: all });
    expect(p.ok && p.present).toEqual([{ emailId: em("h"), mode: "in_person", proxiesConfirmed: [em("a"), em("b")] }]);
  });
  test("in person first, then remote: no row is added", () => {
    expect(good(confirm(trio, [row("h", "in_person")], "h", "remote", true, [])).newRows).toEqual([]);
  });
  test("two holders cannot both record the same principal", () => {
    const people: P[] = [{ n: "h", proxies: ["a"] }, { n: "g", proxies: ["a"] }, { n: "a" }];
    const first = good(confirm(people, [], "h", "in_person", true, ["a"]));
    const second = confirm(people, first.newRows, "g", "in_person", true, ["a"]);
    expect(second).toMatchObject({ ok: false, kind: "refused" });
    expect(messages(second as never)).toContain("someone else");
    // and stored rows that already hold two holders for one person are not trusted
    const both = [row("h"), row("g"), row("a", "in_person", "h"), row("a", "in_person", "g")];
    expect(effectiveRows({ snapshot: base(people).snapshot, eventId: EV, rows: both })).toMatchObject({ ok: false, kind: "refused" });
  });
});

describe("a principal who checks in after their proxy was recorded", () => {
  const people: P[] = [{ n: "h", proxies: ["a"] }, { n: "a", proxies: ["z"] }, { n: "z" }];
  const recorded = good(confirm(people, [], "h", "in_person", true, ["a"])).newRows;
  test("their own row is added and the instruction says the proxy row is superseded and the proxy should be revoked", () => {
    const r = good(confirm(people, recorded, "a", "in_person", true, []));
    expect(r.newRows).toEqual([row("a", "in_person")]);
    expect(r.instructions.map((i) => i.kind)).toEqual(["proxy_row_superseded", "revoke_proxy_in_voter_list"]);
    expect(r.instructions[0]).toMatchObject({ principal: em("a"), heldBy: em("h"), row: row("a", "in_person", "h") });
    expect(r.instructions[1]).toMatchObject({ principal: em("a"), heldBy: em("h"), eventId: EV });
    expect(r.instructions[1]!.message).toContain("revoke");
    expect(r.instructions[0]!.message).toContain("never deleted or edited");
  });
  test("the offer tells them beforehand who was checked in for them", () => {
    expect(offer(people, recorded, "a").self.proxyRowHeldBy).toBe(em("h"));
  });
  test("append-only: the input rows are never changed, and the superseded row stays in the list the caller keeps", () => {
    const frozen = recorded.map((x) => Object.freeze({ ...x }));
    Object.freeze(frozen);
    const before = JSON.stringify(frozen);
    const r = good(confirm(people, frozen as never, "a", "in_person", true, []));
    expect(JSON.stringify(frozen)).toBe(before);
    expect(r.newRows.every((x) => !x.viaProxy)).toBe(true);
  });
  test("afterwards the effective rows count them once: the proxy row is superseded, not deleted", () => {
    const all = [...recorded, row("a", "in_person")];
    const e = effectiveRows({ snapshot: base(people).snapshot, eventId: EV, rows: all });
    expect(e.ok && e.superseded).toEqual([row("a", "in_person", "h")]);
    expect(e.ok && e.effective).toEqual([row("a", "in_person"), row("h", "in_person")]);
  });
  test("repeating the check-in adds no row but keeps reminding about the revoke", () => {
    const all = [...recorded, row("a", "in_person")];
    const r = good(confirm(people, all, "a", "in_person", true, []));
    expect(r.newRows).toEqual([]);
    expect(r.instructions.map((i) => i.kind)).toEqual(["proxy_row_superseded", "revoke_proxy_in_voter_list"]);
  });
  test("a principal who arrives remotely is recorded, but the proxy row is not set aside (only in person wins)", () => {
    const r = good(confirm(people, recorded, "a", "remote", true, []));
    expect(r.newRows).toEqual([row("a", "remote")]);
    expect(r.instructions).toEqual([]);
  });
  test("remote first, then in person: the instruction appears when they arrive in person", () => {
    const all = [...recorded, row("a", "remote")];
    const r = good(confirm(people, all, "a", "in_person", true, []));
    expect(r.newRows).toEqual([row("a", "in_person")]);
    expect(r.instructions.length).toBe(2);
  });
  test("a principal with no vote of their own is not affected: nothing is superseded for a person with no proxy row", () => {
    expect(good(confirm(people, [], "z", "in_person", true, [])).instructions).toEqual([]);
  });
});

describe("wrong event, tampered input", () => {
  test("a missing event id is a question; an empty or non-text one is refused", () => {
    expect(offerCheckIn({ ...base(trio), eventId: undefined } as never)).toMatchObject({ ok: false, kind: "question" });
    for (const e of ["", "   ", 5, null as never]) {
      const o = offerCheckIn({ ...base(trio), eventId: e } as never);
      expect(o.ok).toBe(false);
    }
    expect(offerCheckIn({ ...base(trio), eventId: "" })).toMatchObject({ ok: false, kind: "refused" });
  });
  test("a voter list made for another meeting is refused", () => {
    const o = offerCheckIn({ ...base(trio, [], "h", { proxyEvent: "ev-OTHER" }) });
    expect(o).toMatchObject({ ok: false, kind: "refused" });
    expect(messages(o as never)).toContain("different meeting");
  });
  test("a recorded row of another meeting is refused, not ignored", () => {
    const o = offerCheckIn(base(trio, [{ ...row("a"), eventId: "ev-2" }]));
    expect(o).toMatchObject({ ok: false, kind: "refused" });
  });
  test("tampered rows are refused: changed weight or unit, unknown field, missing field, bad types, unknown person, wrong holder link", () => {
    const bads: unknown[] = [
      { ...row("a"), weightMilli: 9000 }, { ...row("a"), unit: "U-other" }, { ...row("a"), extra: 1 }, (({ unit, ...r }) => r)(row("a")),
      { ...row("a"), mode: "online" }, { ...row("a"), viaProxy: "no" }, { ...row("a"), emailId: "nobody" }, row("ghost"),
      { ...row("a"), heldBy: em("h") }, { ...row("a", "in_person", "h"), heldBy: null }, row("a", "in_person", "a"), row("a", "in_person", "ghost"),
      null, 7, "row", [],
    ];
    for (const b of bads) expect(offerCheckIn(base(trio, [b]))).toMatchObject({ ok: false, kind: "refused" });
  });
  test("a row for a person who may not attend, or a proxy row for someone with no vote, is refused", () => {
    const people: P[] = [{ n: "h", proxies: ["a"] }, { n: "a" }, { n: "na", canAttend: false }, { n: "nv", canVote: false }];
    expect(offerCheckIn(base(people, [row("na")]))).toMatchObject({ ok: false });
    expect(offerCheckIn(base(people, [row("nv", "in_person", "h", 0)]))).toMatchObject({ ok: false });
  });
  test("rows that are not a list are refused; missing rows are a question; an empty list is fine", () => {
    expect(offerCheckIn({ ...base(trio), rows: "x" } as never)).toMatchObject({ ok: false, kind: "refused" });
    expect(offerCheckIn({ ...base(trio), rows: undefined } as never)).toMatchObject({ ok: false, kind: "question" });
    expect(offerCheckIn(base(trio, []))).toMatchObject({ ok: true });
  });
  test("an unverified or altered voter list is refused", () => {
    expect(offerCheckIn({ ...base(trio), snapshot: { data: snap(trio), verifiedByCaller: false } })).toMatchObject({ ok: false, kind: "refused" });
    const bumped = snap(trio, { tweak: (s) => { (s.counts as Record<string, number>).canVote = 99; } });
    expect(offerCheckIn({ ...base(trio), snapshot: { data: bumped, verifiedByCaller: true } })).toMatchObject({ ok: false, kind: "refused" });
    const unsigned = snap(trio, { tweak: (s) => { delete s.signature; } });
    expect(offerCheckIn({ ...base(trio), snapshot: { data: unsigned, verifiedByCaller: true } })).toMatchObject({ ok: false, kind: "refused" });
    expect(offerCheckIn({ ...base(trio), snapshot: undefined } as never)).toMatchObject({ ok: false });
    expect(offerCheckIn({ ...base(trio), holder: "nope" })).toMatchObject({ ok: false, kind: "refused" });
    expect(offerCheckIn(undefined as never)).toMatchObject({ ok: false });
  });
  test("a proxy for someone claimed on a version 1 file is refused by the file check", () => {
    const v1 = snap(trio, { version: 1, tweak: (s) => { (s.people as Record<string, unknown>[])[0]!.proxiesFor = [em("a")]; } });
    expect(offerCheckIn({ ...base(trio), snapshot: { data: v1, verifiedByCaller: true } })).toMatchObject({ ok: false, kind: "refused" });
  });
});

describe("a proxy that has ended on the voter list no longer stands", () => {
  test("the row is kept but not effective, and another holder may then be offered the principal", () => {
    const later: P[] = [{ n: "h" }, { n: "g", proxies: ["a"] }, { n: "a" }]; // new list: a's proxy now goes to g
    const old = [row("h"), row("a", "in_person", "h")];
    const e = effectiveRows({ snapshot: base(later).snapshot, eventId: EV, rows: old });
    expect(e.ok && e.ended).toEqual([row("a", "in_person", "h")]);
    expect(e.ok && e.effective).toEqual([row("h")]);
    expect(offer(later, old, "g").proxies.map((p) => p.emailId)).toEqual([em("a")]);
  });
  test("on a version 1 list every proxy row has ended", () => {
    const e = effectiveRows({ snapshot: base(trio, [], "h", { version: 1 }).snapshot, eventId: EV, rows: [row("h"), row("a", "in_person", "h", 2000)] });
    expect(e.ok && e.ended.length).toBe(1);
  });
});

// ---- the two libraries agree --------------------------------------------------------------------------------------------------------------

const check = (people: P[], rows: unknown[], over: Record<string, unknown>) => {
  const p = presentFromRows({ snapshot: base(people).snapshot, eventId: EV, rows });
  if (!p.ok) throw new Error(JSON.stringify(p));
  const q = computeQuorum({ snapshot: base(people).snapshot, present: p.present, params: params({ percent: { num: 0, den: 1 }, ...over }), expectedProxyEvent: EV });
  if (!q.ok) throw new Error(JSON.stringify(q));
  return { p, q };
};

/** Independent oracle: counts present straight from the effective rows and the caller's parameters (distinct units only). */
function oracle(people: P[], effective: AttendanceRow[], o: { proxies: string; remote: string; basis: string; cap?: { num: number; den: number } | undefined }): number {
  const w = (n: string) => { const x = people.find((q) => em(q.n) === n)!; return (x.canVote ?? true) ? (o.basis === "weight" ? (x.w ?? 1000) : 1) : 0; };
  const total = people.reduce((s, x) => s + ((x.canVote ?? true) ? (o.basis === "weight" ? (x.w ?? 1000) : 1) : 0), 0);
  const counts = (r: AttendanceRow) => !(r.mode === "remote" && o.remote === "ignore");
  const ownCounted = new Map(effective.filter((r) => !r.viaProxy && counts(r)).map((r) => [r.emailId, r]));
  let sum = 0;
  const perHolder = new Map<string, number>();
  for (const r of ownCounted.values()) perHolder.set(r.emailId, w(r.emailId));
  if (o.proxies === "count") {
    for (const r of effective.filter((x) => x.viaProxy)) {
      if (!ownCounted.has(r.heldBy!) || ownCounted.has(r.emailId)) continue; // holder must count; a principal who counts themself wins
      perHolder.set(r.heldBy!, (perHolder.get(r.heldBy!) ?? 0) + w(r.emailId));
    }
  }
  const cap = o.cap ? Math.floor((total * o.cap.num) / o.cap.den) : Infinity;
  for (const v of perHolder.values()) sum += Math.min(v, cap);
  return sum;
}

const MATRIX = [
  ...["count", "ignore"].flatMap((proxies) => ["count", "ignore"].flatMap((remote) => ["weight", "persons"].flatMap((basis) => [undefined, { num: 1, den: 4 }].map((cap) => ({ proxies, remote, basis, cap }))))),
];
const asParams = (m: (typeof MATRIX)[number]) => ({ proxies: m.proxies, remote: m.remote, basis: m.basis, cap: m.cap ? { share: m.cap } : "none" });

describe("quorum agrees with the check-in rows", () => {
  const people: P[] = [
    { n: "h", w: 1000, proxies: ["a", "b"] }, { n: "a", w: 2000 }, { n: "b", w: 3000 }, { n: "g", w: 1500, proxies: ["c", "d"] },
    { n: "c", w: 500 }, { n: "d", w: 4000 }, { n: "nv", canVote: false, w: 0, proxies: ["e"] }, { n: "e", w: 700 }, { n: "z", w: 800 },
  ];
  const run = (steps: [string, CheckInMode, boolean, string[]][]) => {
    let rows: AttendanceRow[] = [];
    for (const [who, mode, self, prox] of steps) { const r = confirm(people, rows, who, mode, self, prox); if (r.ok) rows = [...rows, ...r.newRows]; }
    return rows;
  };
  test("holders, a remote holder, a no-vote holder and a principal who arrives later: every parameter combination matches the oracle", () => {
    const rows = run([["h", "in_person", true, ["a", "b"]], ["g", "remote", true, ["c", "d"]], ["nv", "in_person", true, ["e"]], ["a", "in_person", true, []], ["c", "remote", true, []]]);
    for (const m of MATRIX) {
      const { p, q } = check(people, rows, asParams(m));
      expect(q.result.present).toBe(oracle(people, p.effective, m));
      expect(p.warnings).toEqual([]);
    }
  });
  test("a principal present first, never double-counted", () => {
    const rows = run([["a", "in_person", true, []], ["h", "in_person", true, ["b"]], ["z", "in_person", true, []]]);
    expect(rows.filter((r) => r.viaProxy).map((r) => r.emailId)).toEqual([em("b")]);
    const { q } = check(people, rows, { proxies: "count", basis: "weight" });
    expect(q.result.present).toBe(1000 + 2000 + 3000 + 800);
    expect(q.report.map((l) => l.code)).toContain("principal_present"); // quorum itself sets the proxy aside, as the check-in did
  });
  test("a principal arriving later: the superseded row is not counted again", () => {
    const rows = run([["h", "in_person", true, ["a", "b"]], ["a", "in_person", true, []]]);
    const { p, q } = check(people, rows, { proxies: "count", basis: "weight" });
    expect(p.superseded.length).toBe(1);
    expect(q.result.present).toBe(1000 + 2000 + 3000);
  });
  test("rules differ by the caller's parameters: the same rows give different counts when proxies or remote are not counted", () => {
    const rows = run([["h", "remote", true, ["a", "b"]], ["z", "in_person", true, []]]);
    expect(check(people, rows, { proxies: "count", remote: "count" }).q.result.present).toBe(1000 + 2000 + 3000 + 800);
    expect(check(people, rows, { proxies: "ignore", remote: "count" }).q.result.present).toBe(1000 + 800);
    expect(check(people, rows, { proxies: "count", remote: "ignore" }).q.result.present).toBe(800);
    expect(check(people, rows, { proxies: "count", remote: "count", cap: { share: { num: 1, den: 5 } } }).q.result.present).toBe(Math.min(6000, Math.floor(total(people) / 5)) + 800);
  });
  test("a holder who did not check in for a listed proxy: quorum does not count it, and it is reported too", () => {
    const rows = run([["h", "in_person", true, ["a"]]]);
    const { p, q } = check(people, rows, { proxies: "count", basis: "weight" });
    expect(p.warnings).toMatchObject([{ code: "proxy_not_checked_in", who: em("b") }]);
    expect(q.result.present).toBe(1000 + 2000);
    expect(q.report.find((l) => l.code === "proxy_not_confirmed")?.who).toBe(em("b"));
    expect(oracle(people, p.effective, { proxies: "count", remote: "count", basis: "weight" })).toBe(1000 + 2000);
  });
  test("a proxy row whose holder is not checked in is reported, and quorum does not count it", () => {
    const rows = [row("a", "in_person", "h", 2000)];
    const { p, q } = check(people, rows, { proxies: "count" });
    expect(p.warnings).toMatchObject([{ code: "proxy_holder_not_checked_in", who: em("a") }]);
    expect(q.result.present).toBe(0);
  });
  test("two people of one unit: the unit's weight counts once in both", () => {
    const shared: P[] = [{ n: "h", unit: "U1", w: 1000 }, { n: "a", unit: "U1", w: 1000 }, { n: "z", w: 1000 }];
    let rows: AttendanceRow[] = [];
    for (const who of ["h", "a"]) rows = [...rows, ...good(confirm(shared, rows, who, "in_person", true, [])).newRows];
    const p = presentFromRows({ snapshot: base(shared).snapshot, eventId: EV, rows });
    const q = computeQuorum({ snapshot: base(shared).snapshot, present: p.ok ? p.present : [], params: params({ percent: { num: 0, den: 1 } }), expectedProxyEvent: EV });
    expect(q.ok && q.result.present).toBe(1000);
  });
  test("the present list holds only people who checked in themselves, sorted, in person over remote", () => {
    const rows = [row("g", "remote"), row("g", "in_person"), row("a", "remote"), row("c", "in_person", "g", 500)];
    const p = presentFromRows({ snapshot: base(people).snapshot, eventId: EV, rows });
    expect(p.ok && p.present).toEqual([{ emailId: em("a"), mode: "remote", proxiesConfirmed: [] }, { emailId: em("g"), mode: "in_person", proxiesConfirmed: [em("c")] }]);
  });
  test("presentFromRows refuses what the other functions refuse", () => {
    expect(presentFromRows({ snapshot: base(people).snapshot, eventId: "ev-9", rows: [] })).toMatchObject({ ok: false });
    expect(presentFromRows({ snapshot: base(people).snapshot, eventId: EV, rows: [{ ...row("a"), weightMilli: 1 }] })).toMatchObject({ ok: false });
  });
});
const total = (people: P[]) => people.reduce((s, x) => s + ((x.canVote ?? true) ? (x.w ?? 1000) : 0), 0);

describe("property: random check-in orders never double count and always agree with quorum", () => {
  test("300 random meetings", () => {
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let t = 0; t < 300; t++) {
      const names = ["p0", "p1", "p2", "p3", "p4", "p5"];
      const holderOf = new Map<string, string>();
      for (const n of names) if (rnd(3) === 0) { const h = names[rnd(names.length)]!; if (h !== n) holderOf.set(n, h); }
      const people: P[] = names.map((n, i) => ({ n, w: 1000 + 500 * i, canVote: rnd(8) !== 0, canAttend: rnd(8) !== 0, proxies: [...holderOf].filter(([, h]) => h === n).map(([p]) => p) }));
      let rows: AttendanceRow[] = [];
      for (let s = 0; s < 8; s++) {
        const who = names[rnd(names.length)]!;
        const o = offerCheckIn(base(people, rows, who));
        if (!o.ok) throw new Error("offer failed " + JSON.stringify(o));
        const mode: CheckInMode = rnd(3) === 0 ? "remote" : "in_person";
        const r = confirm(people, rows, who, mode, o.offer.self.offered, o.offer.proxies.map((x) => x.emailId));
        if (r.ok) rows = [...rows, ...r.newRows];
      }
      const p = presentFromRows({ snapshot: base(people).snapshot, eventId: EV, rows });
      if (!p.ok) throw new Error("rows became invalid " + JSON.stringify(p));
      // no principal is counted twice
      const proxied = p.effective.filter((r) => r.viaProxy).map((r) => r.emailId);
      expect(new Set(proxied).size).toBe(proxied.length);
      for (const e of proxied) expect(p.effective.some((r) => r.emailId === e && !r.viaProxy && r.mode === "in_person")).toBe(false);
      // the same rows given again change nothing
      for (const who of names) { const again = confirm(people, rows, who, "in_person", true, []); if (again.ok) expect(again.newRows.every((r) => r.mode === "in_person" && !r.viaProxy)).toBe(true); }
      for (const m of MATRIX) {
        const q = computeQuorum({ snapshot: base(people).snapshot, present: p.present, params: params({ percent: { num: 0, den: 1 }, ...asParams(m) }), expectedProxyEvent: EV });
        if (!q.ok) {
          // a list where nobody can vote is refused by quorum itself; nothing to compare
          expect(JSON.stringify(q)).toMatch(/nothing to work a quorum from|count for nothing at all/);
          continue;
        }
        expect(p.warnings).toEqual([]);
        expect(q.result.present).toBe(oracle(people, p.effective, m));
      }
    }
  });
});
