// A6 second fix round (audit of 9a762d1), B3: one stranger at one place must not stop a person at another place by ASKING for codes.
// Code requests are limited per address AND place (4 an hour, 8 a day there); a higher per-address ceiling (15 an hour, 30 a day) stays only against mail bombing;
// a new request never makes a live code stop working. Also N2: tests that pin the per-place-and-address claim and the atomic attempts result.
// Made-up data only, no network (test/signin-helpers.ts).
import { afterEach, describe, expect, test } from "bun:test";
import { BIG_POOL, restoreFetch, sent, makeWorld, ORG, type World } from "./signin-helpers";

afterEach(() => restoreFetch());
const count = (w: World, sql: string, ...v: unknown[]) => (w.raw.query(sql).get(...(v as never[])) as { n: number }).n;
// A11: "123456" means "a wrong code": it is swapped for a code that was never mailed to this address, so the random real code can never equal it (1 in a million, which would make a test fail by chance)
const from = (w: World, path: string, ip: string, email: string, code: string) => w.call("POST", path, { email, code: code === "123456" ? w.wrong(email) : code }, undefined, { "cf-connecting-ip": ip });
const ask = (w: World, ip: string, email = ORG, path = "/api/auth/start") => w.call("POST", path, { email }, undefined, { "cf-connecting-ip": ip });
const place = (n: number) => `198.51.100.${n}`;
const VOTER = "asha@sample.example";

describe("B3: asking for codes from one place cannot stop a person at another place", () => {
  test("a stranger's requests (any number) do not kill the person's live code, staff", async () => {
    const w = await makeWorld("live");
    expect((await ask(w, "7.7.7.7")).status).toBe(200);
    const mine = w.code(ORG);
    for (let i = 0; i < 12; i++) await ask(w, "6.6.6.6");   // 4 are served, the rest are 429; none may hurt the person's code
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, mine)).status).toBe(200);
  });
  test("the same for a voter on a list link", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList();
    expect((await ask(w, "7.7.7.7", VOTER, `/api/v/${slug}/start`)).status).toBe(200);
    const mine = w.code(VOTER);
    for (let i = 0; i < 12; i++) await ask(w, "6.6.6.6", VOTER, `/api/v/${slug}/start`);
    expect((await from(w, `/api/v/${slug}/verify`, "7.7.7.7", VOTER, mine)).status).toBe(200);
  });
  test("a stranger's requests do not use up the person's requests, hour after hour (staff and voter)", async () => {
    const w = await makeWorld("live", BIG_POOL);
    const { slug } = await w.makeList();
    for (let h = 0; h < 6; h++) {
      for (let i = 0; i < 6; i++) { await ask(w, "6.6.6.6"); await ask(w, "6.6.6.6", VOTER, `/api/v/${slug}/start`); }
      w.clock.now += 11 * 60_000;   // the codes have expired
      expect((await ask(w, "7.7.7.7")).status).toBe(200);
      expect((await ask(w, "7.7.7.7", VOTER, `/api/v/${slug}/start`)).status).toBe(200);
      expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, w.code(ORG))).status).toBe(200);
      w.clock.now += 49 * 60_000;
    }
  });
  test("one place may ask 4 times an hour and 8 times a day for one address; the next one is 429", async () => {
    const w = await makeWorld("live", BIG_POOL);
    const r: number[] = []; for (let i = 0; i < 5; i++) r.push((await ask(w, "6.6.6.6")).status);
    expect(r).toEqual([200, 200, 200, 200, 429]);
    let ok = 4;
    for (let h = 1; h < 4; h++) { w.clock.now += 3_600_001; for (let i = 0; i < 4; i++) if ((await ask(w, "6.6.6.6")).status === 200) ok++; }
    expect(ok).toBe(8);   // 8 a day at that place, not more
  });
  test("every live code of the address works, however many requests came after it (no 'newest 3' window)", async () => {
    const w = await makeWorld("live");
    const codes: string[] = [];
    for (let i = 0; i < 9; i++) { await ask(w, place(i)); codes.push(w.code(ORG)); w.clock.now += 1000; }   // 9 places, one request each
    expect((await from(w, "/api/auth/verify", place(50), ORG, codes[0]!)).status).toBe(200);   // the OLDEST of 9 live codes
  });
  test("the per-address ceiling against mail bombing: 15 an hour and 30 a day across all places (clearly above one place's 4)", async () => {
    const w = await makeWorld("live", BIG_POOL);
    const st: number[] = []; for (let i = 0; i < 17; i++) st.push((await ask(w, place(i))).status);
    expect(st.filter((s) => s === 200).length).toBe(15);
    expect(sent.filter((m) => m.to === ORG).length).toBe(15);
    let day = 15;
    for (let h = 1; h < 4; h++) { w.clock.now += 3_600_001; for (let i = 0; i < 17; i++) if ((await ask(w, place(100 * h + i))).status === 200) day++; }
    expect(day).toBe(30);
  });
  test("rate-limit keys still hold no address", async () => {
    const w = await makeWorld("live");
    for (let i = 0; i < 6; i++) await ask(w, place(i));
    for (const { k } of w.raw.query("SELECT DISTINCT k FROM rate_hits").all() as { k: string }[]) { expect(k).not.toContain("@"); expect(k).not.toContain("sample"); }
  });
});

describe("B3 and N2: what is bounded for guessing (per code 10, per place and code 4, per place and address 8 an hour)", () => {
  test("per code: 10 wrong tries in all, from any number of places, then the code is dead", async () => {
    const w = await makeWorld("live");
    await ask(w, "7.7.7.7"); const good = w.code(ORG);
    await Promise.all(Array.from({ length: 60 }, (_, i) => from(w, "/api/auth/verify", `203.0.113.${i}`, ORG, "123456")));
    expect(count(w, "SELECT attempts n FROM otp_codes")).toBe(10);
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, good)).status).toBe(401);
  });
  test("per place and code: 4 wrong tries; the person at another place still has the code", async () => {
    const w = await makeWorld("live");
    await ask(w, "7.7.7.7"); const good = w.code(ORG);
    await Promise.all(Array.from({ length: 30 }, () => from(w, "/api/auth/verify", "6.6.6.6", ORG, "123456")));
    expect(count(w, "SELECT attempts n FROM otp_codes")).toBe(4);
    expect(count(w, "SELECT count(*) n FROM rate_hits WHERE k LIKE 'otp-fail:%'")).toBe(4);
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, good)).status).toBe(200);
  });
  test("N2: the per-place-and-address limit (8 an hour) is its own limit: it stops a place that keeps getting fresh codes (the verify-fail claim is pinned)", async () => {
    const w = await makeWorld("live");
    const codes: string[] = [];
    for (let c = 0; c < 3; c++) {
      await ask(w, "7.7.7.7"); codes.push(w.code(ORG)); w.clock.now += 1000;
      for (let i = 0; i < 4; i++) await from(w, "/api/auth/verify", "6.6.6.6", ORG, "123456");   // each fresh code takes 4 more from this place
    }
    // 12 wrong tries were made; this place had only 8 an hour for this address, so the third code was never touched from there
    expect(count(w, "SELECT count(*) n FROM rate_hits WHERE k LIKE 'verify-fail:%'")).toBe(8);
    expect(count(w, "SELECT attempts n FROM otp_codes ORDER BY id DESC LIMIT 1")).toBe(0);
    expect((await from(w, "/api/auth/verify", "6.6.6.6", ORG, codes[2]!)).status).toBe(401);   // that place is done for this address, the right code included
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, codes[2]!)).status).toBe(200);   // another place is not
  });
  test("N2: the answer of the atomic attempts update decides: a code that took its last try between the read and the update is not accepted", async () => {
    const w = await makeWorld("live");
    await ask(w, "7.7.7.7"); const good = w.code(ORG);
    const real = w.env.DB.prepare.bind(w.env.DB);
    (w.env.DB as any).prepare = (sql: string) => {
      const s: any = real(sql);
      if (!/^SELECT id, code_hash, attempts FROM otp_codes/.test(sql)) return s;
      return { ...s, bind: (...v: unknown[]) => { const b: any = s.bind(...v); return { ...b, all: async () => { const out = await b.all(); w.raw.query("UPDATE otp_codes SET attempts = 1000").run(); return out; } }; } };   // a parallel request spent the last try just after this one read the row
    };
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, good)).status).toBe(401);
    expect(count(w, "SELECT count(*) n FROM sessions")).toBe(0);
  });
});
