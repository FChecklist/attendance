// A6 fifth fix round (audit of 1b01bd4), B6: the place share counted only MAILS, so only a KNOWN address took a slot: a second request from the same place told whether the first address
// was on the list. Decision: the share counts every code REQUEST that passed validation and the earlier limits, for a known and an unknown address alike, taken atomically BEFORE the address
// is looked up, and never given back (not for an unknown address, not when mail is capped, not when sending fails). A mistyped address uses one share. Made-up data only, no network.
import { afterEach, describe, expect, test } from "bun:test";
import { mailPools } from "../src/mail";
import { restoreFetch, sent, makeWorld, PEOPLE, type World } from "./signin-helpers";

afterEach(() => restoreFetch());
const at = (w: World, path: string, ip: string, email: string) => w.call("POST", path, { email }, undefined, { "cf-connecting-ip": ip });
const place = (n: number) => `203.0.113.${n}`;
const voters = (n: number) => Array.from({ length: n }, (_, i) => ({ ...PEOPLE[0]!, emailId: `v${i}@sample.example`, unit: "U" + i }));
const staffNames = (n: number) => Array.from({ length: n }, (_, i) => `s${i}@sample.example`);
const asks = async (w: World, path: string, ip: string, emails: string[]) => { const st: number[] = []; for (const e of emails) st.push((await at(w, path, ip, e)).status); return st; };
const names = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => `v${a + i}@sample.example`);

describe("B6: the place share counts every request, so it cannot tell a known address from an unknown one", () => {
  test("the audit's probe: 29 known voters, then candidate and a made-up address; the answers are the same whether the candidate is on the list or not", async () => {
    const out: Record<string, number[]> = {};
    for (const cand of ["v35@sample.example", "outsider@sample.example"]) {
      const w = await makeWorld("live");
      const { slug } = await w.makeList({ people: voters(40) });
      const p = `/api/v/${slug}/start`;
      await asks(w, p, place(1), names(0, 28));
      out[cand] = [(await at(w, p, place(1), cand)).status, (await at(w, p, place(1), "madeup1@sample.example")).status, (await at(w, p, place(1), "madeup2@sample.example")).status];
    }
    expect(out["v35@sample.example"]).toEqual(out["outsider@sample.example"]);
    expect(out["v35@sample.example"]).toEqual([200, 200, 429]);   // 28 + candidate = 29, the first made-up one is the 30th, the next is over the share of 30
  });
  test("a mistyped address uses one share: 20 typos and 10 voters from one network use the share of 30; the 31st request is 429 for a voter and a stranger alike", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(60) }); sent.length = 0;
    const p = `/api/v/${slug}/start`;
    const st = [...await asks(w, p, place(1), Array.from({ length: 20 }, (_, i) => `typo${i}@sample.example`)), ...await asks(w, p, place(1), names(0, 10))];
    expect(st.every((s) => s === 200)).toBe(true); expect(sent.length).toBe(10);
    const a = await at(w, p, place(1), "v20@sample.example"), b = await at(w, p, place(1), "stranger@sample.example");
    expect([a.status, b.status]).toEqual([429, 429]); expect(a.text).toBe(b.text);
    expect(sent.length).toBe(10);
    expect((await at(w, p, place(2), "v20@sample.example")).status).toBe(200);   // another network is not touched
  });
  test("refused requests (bad address) take no share; a request refused by the per-address limit takes none either", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(10) });
    const slots = () => (w.raw.query("SELECT count(*) n FROM rate_hits WHERE k LIKE 'mail-place:member:%'").get() as { n: number }).n;
    const p = `/api/v/${slug}/start`;
    expect(await asks(w, p, place(1), ["not an address", "also bad"])).toEqual([400, 400]); expect(slots()).toBe(0);
    expect(await asks(w, p, place(1), ["v0@sample.example", "v0@sample.example", "v0@sample.example", "v0@sample.example", "v0@sample.example"])).toEqual([200, 200, 200, 200, 429]);
    expect(slots()).toBe(4);   // the fifth was refused by the 4-an-hour limit before the share
  });
  test("a share is never given back: a failing provider, an unknown address and a capped mail all leave their slot used", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(10) });
    const slots = () => (w.raw.query("SELECT count(*) n FROM rate_hits WHERE k LIKE 'mail-place:member:%'").get() as { n: number }).n;
    const real = globalThis.fetch; globalThis.fetch = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    expect(await asks(w, `/api/v/${slug}/start`, place(2), ["v2@sample.example", "v3@sample.example", "nobody@sample.example"])).toEqual([200, 200, 200]);
    globalThis.fetch = real;
    expect(slots()).toBe(3);
    // capped by the pool: members' pool 60 used, every further request is 503 and still takes a slot
    for (let i = 0; i < 60; i++) w.raw.query("INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES ('x@sample.example','s','b','otp-member','sent',?,NULL)").run(w.clock.now);
    expect((await at(w, `/api/v/${slug}/start`, place(3), "v1@sample.example")).status).toBe(503);
    expect(slots()).toBe(4);
  });
  test("the share is a rolling 24 hours: a slot taken now is free again 24 hours later", async () => {
    const w = await makeWorld("live", { MAIL_PLACE_MEMBER_DAY: "2", MAIL_DAILY_CAP: "400" });
    const { slug } = await w.makeList({ people: voters(10) });
    const p = `/api/v/${slug}/start`;
    expect(await asks(w, p, place(1), names(0, 3))).toEqual([200, 200, 429]);
    w.clock.now += 86_400_000 + 1;
    expect((await at(w, p, place(1), "v5@sample.example")).status).toBe(200);
  });
  test("staff: the share of 8 counts requests of known and unknown addresses alike; the 9th is 429 whoever it is", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(10).join(",") });
    const st = await asks(w, "/api/auth/start", place(1), [...Array.from({ length: 5 }, (_, i) => `typo${i}@sample.example`), "s0@sample.example", "s1@sample.example", "s2@sample.example"]);
    expect(st.every((s) => s === 200)).toBe(true);
    expect((await at(w, "/api/auth/start", place(1), "s3@sample.example")).status).toBe(429);
    expect((await at(w, "/api/auth/start", place(1), "nobody@sample.example")).status).toBe(429);
  });
  test("a hall of 100 voters on one network, up to 10 requests typos or repeats: MAIL_DAILY_CAP=240 is needed (members 220, share 110); 238 is one request short", async () => {
    expect(mailPools({ MAIL_DAILY_CAP: "240" } as any).placeMembers).toBe(110);
    expect(mailPools({ MAIL_DAILY_CAP: "238" } as any).placeMembers).toBe(109);
    for (const [cap, lastOk] of [["240", true], ["238", false]] as const) {
      const w = await makeWorld("live", { MAIL_DAILY_CAP: cap });
      const { slug } = await w.makeList({ people: voters(100) }); sent.length = 0;
      const p = `/api/v/${slug}/start`;
      for (let i = 0; i < 10; i++) expect((await at(w, p, place(1), `typo${i}@sample.example`)).status).toBe(200);   // 10 typos
      let signedIn = 0, last = 0;
      for (let i = 0; i < 100; i++) {
        const e = `v${i}@sample.example`;
        last = (await at(w, p, place(1), e)).status;
        if (last !== 200) continue;
        if ((await w.call("POST", `/api/v/${slug}/verify`, { email: e, code: w.code(e) }, undefined, { "cf-connecting-ip": place(1) })).status === 200) signedIn++;
        w.clock.now += 1000;
      }
      if (lastOk) { expect(signedIn).toBe(100); expect((await at(w, p, place(1), "v0@sample.example")).status).toBe(429); }   // the 111th request
      else { expect(signedIn).toBe(99); expect(last).toBe(429); }
    }
  });
});

describe("B6: after any sequence of requests a known and an unknown candidate leave no difference", () => {
  // The same script is run twice in two fresh worlds: once the candidate is on the list, once not. EVERY answer (status, body, headers but the cookie) of the whole script must be equal.
  const sig = (r: { status: number; text: string; headers: Headers }) => { const h: string[] = []; r.headers.forEach((v, k) => { if (k !== "set-cookie" && k !== "date") h.push(k + ":" + v); }); return `${r.status}|${r.text}|${h.sort().join(",")}`; };
  async function script(kind: "member" | "staff", candidate: string): Promise<string[]> {
    const w = await makeWorld("live", kind === "staff" ? { ORGANIZERS: ["organizer@sample.example", ...staffNames(12)].join(",") } : {});
    const { slug } = await w.makeList({ people: voters(40) });
    const start = kind === "member" ? `/api/v/${slug}/start` : "/api/auth/start", verify = kind === "member" ? `/api/v/${slug}/verify` : "/api/auth/verify";
    const real = kind === "member" ? names(0, 12) : staffNames(5), more = kind === "member" ? names(12, 30) : staffNames(8).slice(5);
    const out: string[] = [];
    const rec = async (path: string, ip: string, body: object) => { out.push(sig(await w.call("POST", path, body, undefined, { "cf-connecting-ip": ip }))); };
    for (const e of real) await rec(start, place(1), { email: e });                 // prime a place with known requests
    await rec(start, place(1), { email: candidate });                                // the candidate
    await rec(start, place(1), { email: candidate });                                // asked again
    await rec(verify, place(1), { email: candidate, code: w.wrong(candidate) });              // a wrong try
    await rec(verify, place(2), { email: candidate, code: w.wrong(candidate) });
    for (const e of ["made1@sample.example", "made2@sample.example"]) { await rec(start, place(1), { email: e }); await rec(verify, place(1), { email: e, code: w.wrong(e) }); }
    for (const e of more) await rec(start, place(1), { email: e });                  // runs the place into its share
    for (let i = 0; i < 6; i++) await rec(start, place(1), { email: candidate });    // per-address limits
    await rec(start, place(2), { email: candidate }); await rec(start, place(3), { email: candidate }); await rec(start, place(4), { email: candidate });
    await rec(start, place(5), { email: "other@sample.example" });
    for (let i = 0; i < 4; i++) await rec(verify, place(2), { email: candidate, code: String(100000 + i) });   // runs the wrong-try limits
    w.clock.now += 3_600_001;                                                        // the next hour
    await rec(start, place(1), { email: candidate }); await rec(start, place(1), { email: "madeup@sample.example" });
    await rec(start, place(6), { email: kind === "member" ? "v39@sample.example" : "s11@sample.example" });
    w.clock.now += 86_400_000;                                                       // the next day (new UTC day, new rolling window)
    await rec(start, place(1), { email: candidate }); await rec(start, place(1), { email: "madeup@sample.example" });
    // the staff and member pools are not at their edge here: both pools still have room
    const poolUsed = (w.raw.query("SELECT count(*) n FROM mail_outbox WHERE status='sent' AND created_at >= ?").get(w.clock.now - (w.clock.now % 86_400_000)) as { n: number }).n;
    expect(poolUsed).toBeLessThan(kind === "member" ? 60 : 20);
    return out;
  }
  test("member list: same answers for a candidate on the list and one who is not", async () => {
    const known = await script("member", "v35@sample.example"), unknown = await script("member", "outsider@sample.example");
    expect(unknown).toEqual(known);
    expect(known.length).toBeGreaterThan(40);
  });
  test("staff: same answers for a known staff address and an unknown one", async () => {
    const known = await script("staff", "s9@sample.example"), unknown = await script("staff", "outsider@sample.example");
    expect(unknown).toEqual(known);
  });
});

describe("B7: what a setting of 0 does, and the pool sizes below a cap of 40 (every sentence in README is run here)", () => {
  const P = (e: object) => mailPools(e as any);
  test("pool sizes: members = cap - 20 only from cap 40; below that staff is half the cap (rounded down), cap 1 gives staff 1 and members 0, cap 0 gives none", () => {
    expect([P({ MAIL_DAILY_CAP: "40" }).staff, P({ MAIL_DAILY_CAP: "40" }).members]).toEqual([20, 20]);
    expect([P({ MAIL_DAILY_CAP: "39" }).staff, P({ MAIL_DAILY_CAP: "39" }).members]).toEqual([19, 20]);
    expect([P({ MAIL_DAILY_CAP: "30" }).staff, P({ MAIL_DAILY_CAP: "30" }).members]).toEqual([15, 15]);
    expect([P({ MAIL_DAILY_CAP: "1" }).staff, P({ MAIL_DAILY_CAP: "1" }).members]).toEqual([1, 0]);
    expect([P({ MAIL_DAILY_CAP: "0" }).staff, P({ MAIL_DAILY_CAP: "0" }).members]).toEqual([0, 0]);
  });
  test("0 settings: place shares 0 stay 0; MAIL_LIST_DAY=0 is 1; OTP_IP_HOUR=0 and VERIFY_IP_HOUR=0 are the defaults 150 and 400; '0x10' is read as 16, '2.7' as 2", () => {
    const p = P({ MAIL_PLACE_MEMBER_DAY: "0", MAIL_PLACE_STAFF_DAY: "0", MAIL_LIST_DAY: "0", OTP_IP_HOUR: "0", VERIFY_IP_HOUR: "0" });
    expect([p.placeMembers, p.placeStaff, p.perList, p.otpIpHour, p.verifyIpHour]).toEqual([0, 0, 1, 150, 400]);
    expect(P({ MAIL_PLACE_STAFF_DAY: "0x10" }).placeStaff).toBe(16); expect(P({ MAIL_PLACE_STAFF_DAY: "2.7" }).placeStaff).toBe(2);
  });
  test("through the router: MAIL_DAILY_CAP=0 gives 503 to every address; MAIL_PLACE_*_DAY=0 gives 429 to every address; MAIL_STAFF_RESERVE=0 leaves staff without a pool (503) (members keep the whole cap)", async () => {
    const w0 = await makeWorld("live", { MAIL_DAILY_CAP: "0" });
    const a = await at(w0, "/api/auth/start", place(1), "organizer@sample.example"), b = await at(w0, "/api/auth/start", place(1), "nobody@sample.example");
    expect([a.status, b.status, a.json.code]).toEqual([503, 503, "mail_capped"]); expect(b.text).toBe(a.text);
    const w1 = await makeWorld("live", { MAIL_PLACE_STAFF_DAY: "0" });
    const c = await at(w1, "/api/auth/start", place(1), "organizer@sample.example"), d = await at(w1, "/api/auth/start", place(1), "nobody@sample.example");
    expect([c.status, d.status]).toEqual([429, 429]); expect(d.text).toBe(c.text);
    const w2 = await makeWorld("live", { MAIL_STAFF_RESERVE: "0" });
    const e = await at(w2, "/api/auth/start", place(1), "organizer@sample.example");
    expect([e.status, e.json.code]).toEqual([503, "mail_capped"]);
  });
});

describe("B6: the one difference left, said in SECURITY.md, is real and costs what it says (the members' pool at its last slot)", () => {
  async function edge(candidate: string): Promise<{ cand: number; probe: number; unknownProbe: number }> {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(80) });
    const p = `/api/v/${slug}/start`;
    await asks(w, p, place(1), names(0, 30)); await asks(w, p, place(2), names(30, 59));   // 59 mails of 60: one slot left
    const cand = (await at(w, p, place(3), candidate)).status;
    const probe = (await at(w, p, place(4), "v70@sample.example")).status;
    return { cand, probe, unknownProbe: (await at(w, p, place(5), "stranger@sample.example")).status };
  }
  test("a known candidate takes the last slot: the next request is 503; an unknown candidate leaves it: the next known request is 200 (the answer to the candidate itself is 200 both times)", async () => {
    const known = await edge("v75@sample.example"), unknown = await edge("outsider@sample.example");
    expect(known.cand).toBe(200); expect(unknown.cand).toBe(200);
    expect(known.probe).toBe(503); expect(known.unknownProbe).toBe(503);
    expect(unknown.probe).toBe(200);
  });
});
