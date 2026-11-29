// A6 fourth fix round (audit of 61d364d), B5: the B4 mail shares broke normal use (a hall of voters on one network, a list over 20 voters, a team of hosts).
// BOSS decision: normal meetings come first; abuse is limited and said plainly. Defaults: cap 80 = staff 20 + members 60; a place gets HALF the members' pool (30) and 8 staff mails a day;
// one list may use the whole members' pool (a setting); the place share counts REQUESTS (B6: every request that passed validation, known or not); the per-IP request limits (150 starts, 400 verifies an hour)
// are settings with larger defaults so a hall of 100 can sign in. Every number the docs name is checked here. Made-up data only, no network.
import { afterEach, describe, expect, test } from "bun:test";
import { mailPools } from "../src/mail";
import { restoreFetch, sent, makeWorld, ORG, PEOPLE, type World } from "./signin-helpers";

afterEach(() => restoreFetch());
const at = (w: World, path: string, ip: string, email: string) => w.call("POST", path, { email }, undefined, { "cf-connecting-ip": ip });
const place = (n: number) => `203.0.113.${n}`;
const voters = (n: number) => Array.from({ length: n }, (_, i) => ({ ...PEOPLE[0]!, emailId: `v${i}@sample.example`, unit: "U" + i }));
const staffNames = (n: number) => Array.from({ length: n }, (_, i) => `s${i}@sample.example`);
const codes = async (w: World, path: string, ip: string, emails: string[]) => { const st: number[] = []; for (const e of emails) st.push((await at(w, path, ip, e)).status); return st; };
const names = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => `v${a + i}@sample.example`);

describe("B5: the defaults serve a normal meeting, and every number the docs name is true", () => {
  test("defaults: pool 80 = staff 20 + members 60; place shares 30 (members) and 8 (staff); the list share is the whole members' pool", () => {
    const p = mailPools({} as any);
    expect([p.cap, p.staff, p.members, p.placeMembers, p.placeStaff, p.perList]).toEqual([80, 20, 60, 30, 8, 60]);
  });
  test("settings are validated: junk falls back to the default; the list share is lowered by a setting and never above the pool; the place share follows the pool when not set", () => {
    const p = mailPools({ MAIL_DAILY_CAP: "220", MAIL_STAFF_RESERVE: "20", MAIL_PLACE_MEMBER_DAY: "abc", MAIL_PLACE_STAFF_DAY: "-3", MAIL_LIST_DAY: "x" } as any);
    expect([p.members, p.placeMembers, p.placeStaff, p.perList]).toEqual([200, 100, 8, 200]);
    const q = mailPools({ MAIL_LIST_DAY: "15", MAIL_PLACE_MEMBER_DAY: "7", MAIL_PLACE_STAFF_DAY: "2" } as any);
    expect([q.perList, q.placeMembers, q.placeStaff]).toEqual([15, 7, 2]);
    expect(mailPools({ MAIL_LIST_DAY: "999" } as any).perList).toBe(60);
  });
  test("a hall: 30 voters on one network all get a code (the 31st is told 429 and may use another network)", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(60) }); sent.length = 0;
    const st = await codes(w, `/api/v/${slug}/start`, place(1), names(0, 31));
    expect(st.slice(0, 30).every((s) => s === 200)).toBe(true); expect(st[30]).toBe(429);
    expect(sent.length).toBe(30);
    expect((await at(w, `/api/v/${slug}/start`, place(2), "v40@sample.example")).status).toBe(200);
  });
  test("a typo or an unknown address uses one share (B6, was: it used none): 20 of them, then only 10 real voters still get a code; bad addresses (400) take nothing", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(60) }); sent.length = 0;
    for (let i = 0; i < 20; i++) expect((await at(w, `/api/v/${slug}/start`, place(1), `typo${i}@sample.example`)).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await at(w, `/api/v/${slug}/start`, place(1), `not an address ${i}`)).status).toBe(400);
    expect(sent.length).toBe(0);
    const st = await codes(w, `/api/v/${slug}/start`, place(1), names(0, 12));
    expect(st).toEqual([...Array(10).fill(200), 429, 429]); expect(sent.length).toBe(10);
  });
  test("each request takes one slot of the place (a retry too), and a mail the provider could not send keeps its slot (B6, was: given back)", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(60) });
    const slots = () => (w.raw.query("SELECT count(*) n FROM rate_hits WHERE k LIKE 'mail-place:member:%'").get() as { n: number }).n;
    expect(await codes(w, `/api/v/${slug}/start`, place(1), ["v0@sample.example", "v1@sample.example", "v1@sample.example"])).toEqual([200, 200, 200]);
    expect(slots()).toBe(3);
    const real = globalThis.fetch; globalThis.fetch = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    expect(await codes(w, `/api/v/${slug}/start`, place(2), ["v2@sample.example", "v3@sample.example"])).toEqual([200, 200]);   // the answer is the same: a failed mail is not reported
    globalThis.fetch = real;
    expect(slots()).toBe(5);   // the two failed mails kept their slots
  });
  test("a list over 20 voters: 60 voters from 2 networks (30 + 30) all get a code, then the pool is used up: 503 capped, the same for a known voter and a stranger", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(80) }); sent.length = 0;
    expect((await codes(w, `/api/v/${slug}/start`, place(1), names(0, 30))).every((s) => s === 200)).toBe(true);
    expect((await codes(w, `/api/v/${slug}/start`, place(2), names(30, 60))).every((s) => s === 200)).toBe(true);
    expect(sent.length).toBe(60);
    const known = await at(w, `/api/v/${slug}/start`, place(3), "v70@sample.example");
    const unknown = await at(w, `/api/v/${slug}/start`, place(4), "stranger@sample.example");
    expect(known.status).toBe(503); expect(known.json.code).toBe("mail_capped"); expect(unknown.status).toBe(503); expect(unknown.text).toBe(known.text);
    expect(sent.length).toBe(60);
  });
  test("the list share is a setting: MAIL_LIST_DAY=25 stops a list at 25 while another list still gets mails", async () => {
    const w = await makeWorld("live", { MAIL_LIST_DAY: "25" });
    const a = await w.makeList({ people: voters(60) });
    const b = await w.makeList({ listId: "soc_made_up_0002", frozenList: { id: "pub_made_up_0002", seq: 1, fingerprint: "2".repeat(64), cutoffAt: 1796104800000, auditSeq: 7 }, people: [{ ...PEOPLE[0]!, emailId: "other@sample.example" }] });
    sent.length = 0;
    expect((await codes(w, `/api/v/${a.slug}/start`, place(1), names(0, 25))).every((s) => s === 200)).toBe(true);
    expect((await at(w, `/api/v/${a.slug}/start`, place(2), "v30@sample.example")).status).toBe(503);
    expect((await at(w, `/api/v/${b.slug}/start`, place(3), "other@sample.example")).status).toBe(200);
  });
  test("two networks use up the day's members' mails (30 + 30 = 60); nobody gets in by it (no session without the code)", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(70) });
    await codes(w, `/api/v/${slug}/start`, place(1), names(0, 30)); await codes(w, `/api/v/${slug}/start`, place(2), names(30, 60));
    expect((await at(w, `/api/v/${slug}/start`, place(3), "v65@sample.example")).status).toBe(503);
    expect(w.raw.query("SELECT count(*) n FROM sessions WHERE list_id IS NOT NULL").get()).toEqual({ n: 0 } as never);
  });
  test("staff: a team of 8 hosts on one network all get a code (the 9th is 429); three networks (8 + 8 + 4) use up the 20; a 4th is told 503", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(40).join(",") });
    const s = staffNames(40);
    const a = await codes(w, "/api/auth/start", place(1), s.slice(0, 9));
    expect(a.slice(0, 8).every((x) => x === 200)).toBe(true); expect(a[8]).toBe(429);
    expect((await codes(w, "/api/auth/start", place(2), s.slice(10, 18))).every((x) => x === 200)).toBe(true);
    expect((await codes(w, "/api/auth/start", place(3), s.slice(20, 24))).every((x) => x === 200)).toBe(true);
    expect(sent.length).toBe(20);
    const known = await at(w, "/api/auth/start", place(4), s[30]!), unknown = await at(w, "/api/auth/start", place(5), "nobody@sample.example");
    expect(known.status).toBe(503); expect(unknown.text).toBe(known.text);
  });
  test("two networks do NOT yet use up the staff pool (8 + 8 = 16 of 20): the third network still gets 4", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(40).join(",") });
    const s = staffNames(40);
    await codes(w, "/api/auth/start", place(1), s.slice(0, 8)); await codes(w, "/api/auth/start", place(2), s.slice(10, 18));
    expect((await at(w, "/api/auth/start", place(3), s[30]!)).status).toBe(200);
  });
  test("a hall of 100 signs in inside one hour from one network when the operator raised MAIL_DAILY_CAP to 220 (members 200, place share 100): 100 starts, 100 verifies, 100 sessions", async () => {
    const w = await makeWorld("live", { MAIL_DAILY_CAP: "220" });
    const { slug } = await w.makeList({ people: voters(100) }); sent.length = 0;
    let ok = 0;
    for (let i = 0; i < 100; i++) {
      const e = `v${i}@sample.example`;
      expect((await at(w, `/api/v/${slug}/start`, place(1), e)).status).toBe(200);
      if ((await w.call("POST", `/api/v/${slug}/verify`, { email: e, code: w.code(e) }, undefined, { "cf-connecting-ip": place(1) })).status === 200) ok++;
      w.clock.now += 1000;
    }
    expect(ok).toBe(100); expect(w.raw.query("SELECT count(*) n FROM sessions WHERE list_id IS NOT NULL").get()).toEqual({ n: 100 } as never);
  });
  test("per-network request limits are settings: defaults 150 starts and 400 verifies an hour; OTP_IP_HOUR=5 and VERIFY_IP_HOUR=3 are honoured; the next hour is open", async () => {
    const w = await makeWorld("live", { OTP_IP_HOUR: "5", VERIFY_IP_HOUR: "3", MAIL_DAILY_CAP: "400" });
    const { slug } = await w.makeList({ people: voters(20) });
    const st = await codes(w, `/api/v/${slug}/start`, place(1), names(0, 7));
    expect(st).toEqual([200, 200, 200, 200, 200, 429, 429]);
    const vs: number[] = [];
    for (let i = 0; i < 5; i++) vs.push((await w.call("POST", `/api/v/${slug}/verify`, { email: "v0@sample.example", code: w.wrong("v0@sample.example") }, undefined, { "cf-connecting-ip": place(1) })).status);
    expect(vs).toEqual([401, 401, 401, 429, 429]);
    w.clock.now += 3_600_001;
    expect((await at(w, `/api/v/${slug}/start`, place(1), "v9@sample.example")).status).toBe(200);
  });
  test("default hourly limits: 150 starts pass from one network, the 151st is 429 (requests of any address count)", async () => {
    const w = await makeWorld("live", { MAIL_DAILY_CAP: "1000", MAIL_STAFF_RESERVE: "500" });
    const { slug } = await w.makeList({ people: voters(2) });
    let last = 0;
    for (let i = 0; i < 151; i++) { last = (await at(w, `/api/v/${slug}/start`, place(1), `x${i}@sample.example`)).status; if (i < 150) expect(last).toBe(200); }
    expect(last).toBe(429);
  });
});
