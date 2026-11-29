// A6 fix round (audit of 74d39a1): B1 no stranger can lock a person out; B2 sign-in follows the NEWEST snapshot; N1 atomic counting; N3 strict address characters; N5 verify-ip and content-length; N6 removed from every list = not known.
// Made-up data only, no network (test/signin-helpers.ts).
import { afterEach, describe, expect, test } from "bun:test";
import { startCode, verifyCode } from "../src/auth";
import { addressOf } from "../src/person";
import { handle } from "../src/router";
import { bodyV3, makeWorld, ORG, restoreFetch, sent, signDoc, type World } from "./signin-helpers";

afterEach(() => restoreFetch());
const count = (w: World, sql: string, ...v: unknown[]) => (w.raw.query(sql).get(...(v as never[])) as { n: number }).n;
// A11: "123456" means "a wrong code": it is swapped for a code that was never mailed to this address, so the random real code can never equal it (1 in a million, which would make a test fail by chance)
const from = (w: World, path: string, ip: string, email: string, code: string) => w.call("POST", path, { email, code: code === "123456" ? w.wrong(email) : code }, undefined, { "cf-connecting-ip": ip });
const newer = (w: World, people: unknown[]) => signDoc(bodyV3({ people, counts: { people: people.length, canVote: people.filter((p: any) => p.canVote).length, canAttend: people.filter((p: any) => p.canAttend).length, inArrears: people.filter((p: any) => p.arrears === true).length },asOf: "2027-01-10", issuedAt: w.clock.now, frozenList: { id: "pub_made_up_0002", seq: 2, fingerprint: "2".repeat(64), cutoffAt: 1796104800000 + 86_400_000, auditSeq: 50 } }), w.k);
const PEOPLE_NO_RAVI = () => bodyV3().people.filter((p: any) => p.emailId !== "ravi@sample.example");

describe("B1: a stranger cannot lock a person out; only wrong tries count, per place and address", () => {
  test("41 wrong tries from one place do not stop the real person at another place (staff)", async () => {
    const w = await makeWorld("live");
    for (let i = 0; i < 41; i++) await from(w, "/api/auth/verify", "6.6.6.6", ORG, "123456");
    await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { "cf-connecting-ip": "7.7.7.7" });
    const r = await from(w, "/api/auth/verify", "7.7.7.7", ORG, w.code(ORG));
    expect(r.status).toBe(200);
  });
  test("41 wrong tries from one place do not stop a voter at another place", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList();
    for (let i = 0; i < 41; i++) await from(w, `/api/v/${slug}/verify`, "6.6.6.6", "asha@sample.example", "123456");
    await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" }, undefined, { "cf-connecting-ip": "7.7.7.7" });
    expect((await from(w, `/api/v/${slug}/verify`, "7.7.7.7", "asha@sample.example", w.code("asha@sample.example"))).status).toBe(200);
  });
  test("a right code is never counted against anyone: repeated sign-ins from one place stay open", async () => {
    const w = await makeWorld("live");
    for (let i = 0; i < 3; i++) {
      w.clock.now += 1000;
      await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { "cf-connecting-ip": "9.9.9.9" });
      expect((await from(w, "/api/auth/verify", "9.9.9.9", ORG, w.code(ORG))).status).toBe(200);
    }
    expect(count(w, "SELECT count(*) n FROM rate_hits WHERE k LIKE 'otp-fail%' OR k LIKE 'verify-fail%'")).toBe(0);
  });
  test("one place that guesses wrong is stopped for that person (bounded), with the right code too; the cap is per place and address, not global", async () => {
    const w = await makeWorld("live");
    for (let i = 0; i < 4; i++) { w.clock.now += 1000; await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { "cf-connecting-ip": "7.7.7.7" }); }
    const good = w.code(ORG);
    for (let i = 0; i < 12; i++) await from(w, "/api/auth/verify", "6.6.6.6", ORG, "123456");
    expect((await from(w, "/api/auth/verify", "6.6.6.6", ORG, good)).status).toBe(401);   // that place is done for this address
    expect(count(w, "SELECT count(*) n FROM rate_hits WHERE k LIKE 'verify-fail:%'")).toBeLessThanOrEqual(10);
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, good)).status).toBe(200);
  });
  test("spread over many places, guesses still die with the code: 20 wrong tries in all, and no row is global per address", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { "cf-connecting-ip": "7.7.7.7" });
    const good = w.code(ORG);
    for (let i = 0; i < 20; i++) await from(w, "/api/auth/verify", `198.51.100.${i}`, ORG, "123456");
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, good)).status).toBe(401);   // the 20 spent tries killed that code (the documented bound) ...
    w.clock.now += 1;
    await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { "cf-connecting-ip": "7.7.7.7" });
    expect((await from(w, "/api/auth/verify", "7.7.7.7", ORG, w.code(ORG))).status).toBe(200);   // ... and a fresh code works
    expect(count(w, "SELECT count(*) n FROM rate_hits WHERE k LIKE 'verify-p:%'")).toBe(0);
  });
});

describe("N1: counting is atomic under parallel requests", () => {
  test("30 parallel wrong guesses from one place: at most 5 are counted against the code", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG });
    const good = w.code(ORG), wrong = good === "000001" ? "000002" : "000001";
    const rs = await Promise.all(Array.from({ length: 30 }, () => from(w, "/api/auth/verify", "5.5.5.5", ORG, wrong)));
    expect(rs.every((r) => r.status === 401 || r.status === 429)).toBe(true);
    expect(count(w, "SELECT attempts n FROM otp_codes")).toBeLessThanOrEqual(5);
    expect(count(w, "SELECT count(*) n FROM rate_hits WHERE k LIKE 'otp-fail:%'")).toBeLessThanOrEqual(5);
  });
  test("300 parallel wrong guesses from 300 places: the code takes at most 20 tries", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG });
    await Promise.all(Array.from({ length: 300 }, (_, i) => from(w, "/api/auth/verify", `100.64.${Math.floor(i / 250)}.${i % 250}`, ORG, "123456")));
    expect(count(w, "SELECT attempts n FROM otp_codes")).toBeLessThanOrEqual(20);
  });
});

describe("B2: sign-in follows the NEWEST snapshot", () => {
  test("a person removed by a newer file gets no code, cannot use an earlier code, and an existing member session stops working", async () => {
    const w = await makeWorld("live");
    const { slug, jar } = await w.makeList();
    const ravi = "ravi@sample.example";
    const session = await w.member(slug, ravi);
    expect((await w.call("GET", `/api/v/${slug}/me`, undefined, session)).status).toBe(200);
    await w.call("POST", `/api/v/${slug}/start`, { email: ravi }); w.clock.now += 1000; const earlier = w.code(ravi);
    const imp = await w.call("POST", "/api/attendance/lists/from-snapshot", await newer(w, PEOPLE_NO_RAVI()), jar);
    expect(imp.status).toBeLessThan(300);
    expect((await w.call("GET", `/api/v/${slug}/me`, undefined, session)).status).toBe(401);
    expect((await w.call("POST", `/api/v/${slug}/verify`, { email: ravi, code: earlier })).status).toBe(401);
    const mails = sent.length, codes = count(w, "SELECT count(*) n FROM otp_codes WHERE email = ?", ravi);
    w.clock.now += 3_600_000;
    const s = await w.call("POST", `/api/v/${slug}/start`, { email: ravi }); expect(s.status).toBe(200);
    expect(sent.length).toBe(mails); expect(count(w, "SELECT count(*) n FROM otp_codes WHERE email = ?", ravi)).toBe(codes);
    expect((await w.member(slug, "asha@sample.example")).attm).toBeTruthy();   // a person still on the newest file is untouched
  });
  test("a person ADDED by a newer file can sign in", async () => {
    const w = await makeWorld("live");
    const { slug, jar } = await w.makeList();
    const dev = { ...bodyV3().people[0], emailId: "dev@sample.example", name: "Dev Sample", unit: "C-301" };
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", await newer(w, [...bodyV3().people, dev]), jar)).status).toBeLessThan(300);
    expect((await w.member(slug, "dev@sample.example")).attm).toBeTruthy();
  });
});

describe("N6: a person removed from every list is no longer known staff", () => {
  test("a removed co-organizer gets no code, cannot use one and their old session stops working", async () => {
    const w = await makeWorld("live");
    const { listId, jar } = await w.makeList();
    const co = "ravi@sample.example";
    await w.call("POST", `/api/lists/${listId}/team`, { email: co }, jar);
    const cj = await w.staff(co);
    expect((await w.call("GET", "/api/me", undefined, cj)).status).toBe(200);
    w.clock.now += 1000;
    await w.call("POST", "/api/auth/start", { email: co }); const earlier = w.code(co);
    await w.call("DELETE", `/api/lists/${listId}/team/ravi%40sample.example`, undefined, jar);
    expect((await w.call("GET", "/api/me", undefined, cj)).status).toBe(401);
    expect((await w.call("POST", "/api/auth/verify", { email: co, code: earlier })).status).toBe(401);
    const mails = sent.length; w.clock.now += 3_600_000;
    expect((await w.call("POST", "/api/auth/start", { email: co })).status).toBe(200);
    expect(sent.length).toBe(mails);
  });
  test("a person who still works on another list stays known", async () => {
    const w = await makeWorld("live");
    const a = await w.makeList();
    const b = await w.makeList({ listId: "soc_made_up_0002", frozenList: { id: "p2", seq: 1, fingerprint: "3".repeat(64), cutoffAt: 1796104800000, auditSeq: 3 } });
    for (const l of [a, b]) await w.call("POST", `/api/lists/${l.listId}/team`, { email: "ravi@sample.example" }, l.jar);
    await w.call("DELETE", `/api/lists/${a.listId}/team/ravi%40sample.example`, undefined, a.jar);
    expect((await w.staff("ravi@sample.example")).att).toBeTruthy();
  });
});

describe("N3: the address character rule of the source (letters, digits and . _ % + ' - only)", () => {
  test("a comma, semicolon, brackets, quote, backslash, slash or other symbol is refused", () => {
    for (const bad of ["a,b@evil.example", "a;b@evil.example", "a<b>@sample.example", "a(b)@sample.example", "a\"b@sample.example", "a\\b@sample.example", "a/b@sample.example", "a=b@sample.example", "a!b@sample.example", "a@b,c.example", "a@b_c.example", "a@b;c.example", "a@b+c.example", ".ab@sample.example", "a..b@sample.example", "ab@sample.example.", "ab@-.example", "ab@sample.example$"]) expect(addressOf(bad), bad).toBeNull();
  });
  test("what the source allowed is still allowed, and so are letters of any script (the normalisation tests keep working)", () => {
    for (const ok of ["a.b_c%d+e'f-g@sub.sample.example", "o'brien@sample.example", "élise.sample@sample.example", "ÉLISE@Sample.Example", "İx@sample.example", "ab@xn--bcher-kva.example"]) expect(addressOf(ok), ok).not.toBeNull();
    expect(addressOf("Kiran@sample.example")).toBe("kiran@sample.example");
  });
  test("with open signup a comma address is 400 and nothing is mailed", async () => {
    const w = await makeWorld("live", { OPEN_SIGNUP: "1" });
    const before = sent.length;
    for (const bad of ["a,b@evil.example", "a<b>@sample.example", "a;b@sample.example"]) expect((await w.call("POST", "/api/auth/start", { email: bad })).status, bad).toBe(400);
    expect(sent.length).toBe(before); expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0);
  });
});

describe("N5: the verify-ip limit and the content-length precheck are tested", () => {
  test("one place may make 400 verify requests an hour (default; B5), then 429 for every address; another place and the next hour are open", async () => {
    const w = await makeWorld("live");
    let first429 = -1, last = 0;
    for (let i = 0; i < 405; i++) { last = (await from(w, "/api/auth/verify", "8.8.8.8", `p${i}@sample.example`, "123456")).status; if (last === 429 && first429 < 0) first429 = i; }
    expect(first429).toBe(400); expect(last).toBe(429);
    expect((await from(w, "/api/auth/verify", "8.8.4.4", ORG, "123456")).status).toBe(401);
    w.clock.now += 3_600_001;
    expect((await from(w, "/api/auth/verify", "8.8.8.8", ORG, "123456")).status).toBe(401);
  });
  test("a declared Content-Length above the limit is refused before the body is read", async () => {
    const w = await makeWorld("live");
    let read = false;
    const req = new Request("https://t.local/api/auth/start", { method: "POST", headers: { "x-att": "1", "content-type": "application/json", "content-length": "5000000" }, body: "{}" });
    expect(req.headers.get("content-length")).toBe("5000000");
    Object.defineProperty(req, "text", { value: async () => { read = true; return "{}"; } });
    const res = await handle(req, w.env, w.clock.now);
    expect(res.status).toBe(413);
    expect(read).toBe(false);
  });
});

describe("direct calls", () => {
  test("startCode and verifyCode answer the same for unknown addresses", async () => {
    const w = await makeWorld("live");
    await startCode(w.env, "nobody@sample.example", "staff", null, "1.1.1.1", w.clock.now);
    await expect(verifyCode(w.env, "nobody@sample.example", "123456", "staff", null, "1.1.1.1", w.clock.now)).rejects.toMatchObject({ status: 401 });
  });
});
