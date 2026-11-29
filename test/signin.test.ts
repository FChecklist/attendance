// A6: sign-in by e-mail code, sessions, member and staff routes, memberships and the co-organizer invite, through the real router.
// Ported from the source's sign-in cases (voter-list test/flow.test.ts "sign in with e-mail + six-digit code"; test/attendance-round5.test.ts "the three organizer auth routes exist"),
// plus the attack cases of the A4 and A5 audits. Made-up data only; no network (test/signin-helpers.ts replaces fetch).
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { commit, staffActor, verifyAudit } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { hmacHex } from "../src/vendor/crypto";
import { sendMail } from "../src/mail";
import { startCode } from "../src/auth";
import { MAX_CO_ORGANIZERS } from "../src/team";
import { routeTable } from "../src/router";
import { BIG_POOL, bodyV3, makeWorld, ORG, restoreFetch, sent, signDoc, START, turnstileCalls, type Jar, type World } from "./signin-helpers";

afterEach(() => restoreFetch());
const count = (w: World, sql: string, ...v: unknown[]) => (w.raw.query(sql).get(...(v as never[])) as { n: number }).n;
const rowsOf = (w: World, sql: string, ...v: unknown[]) => w.raw.query(sql).all(...(v as never[])) as any[];
const SAME = (a: any, b: any) => { expect(a.status).toBe(b.status); expect(a.json).toEqual(b.json); };
const MINUTE = 60_000;

const ONE_PLACE = { "cf-connecting-ip": "198.51.100.9" };   // one place for every request of a test that counts requests per address
describe("ported: sign in with an e-mailed six-digit code", () => {
  test("a known person signs in, sees only their lists, signs out; the session is gone afterwards", async () => {
    const w = await makeWorld("live");
    const { listId } = await w.makeList();
    const jar = await w.staff(ORG);
    const me = await w.call("GET", "/api/me", undefined, jar);
    expect(me.status).toBe(200); expect(me.json.email).toBe(ORG); expect(me.json.lists.map((l: any) => l.id)).toEqual([listId]); expect(me.json.lists[0].role).toBe("organizer");
    expect((await w.call("GET", "/api/me", undefined, {})).status).toBe(401);
    expect((await w.call("POST", "/api/auth/logout", {}, jar)).status).toBe(200);
    expect(jar.att).toBeUndefined();
      });
  test("a voter on the list signs in on the list's link; the answer shows their e-mail ID and the list name only", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList();
    const jar = await w.member(slug, "asha@sample.example");
    const me = await w.call("GET", `/api/v/${slug}/me`, undefined, jar);
    expect(me.status).toBe(200); expect(me.json).toEqual({ email: "asha@sample.example", list: { name: "Sample Heights Residents (made up)" } });
    expect(jar.attm).toBeTruthy(); expect(jar.att).toBeUndefined();
    expect((await w.call("POST", `/api/v/${slug}/logout`, {}, jar)).status).toBe(200);
    expect((await w.call("GET", `/api/v/${slug}/me`, undefined, jar)).status).toBe(401);
  });
  test("the auth routes exist and are POST (staff and member), the list and team routes are mounted", () => {
    const t = routeTable();
    for (const p of ["/api/auth/start", "/api/auth/verify", "/api/auth/logout", "/api/v/0123456789abcdef/start", "/api/v/0123456789abcdef/verify", "/api/v/0123456789abcdef/logout", "/api/attendance/lists/from-snapshot", "/api/lists/lst_x/team"])
      expect(t.some((r) => r.method === "POST" && r.re.test(p)), p).toBe(true);
    for (const p of ["/api/me", "/api/attendance/lists", "/api/v/0123456789abcdef/me", "/api/lists/lst_x/team"]) expect(t.some((r) => r.method === "GET" && r.re.test(p)), p).toBe(true);
    expect(t.some((r) => r.method === "DELETE" && r.re.test("/api/lists/lst_x/team/a%40b.example"))).toBe(true);
  });
  test("a wrong code, an old code and a used code all get the same plain refusal", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG });
    const good = w.code(ORG);
    const wrong = good === "000000" ? "111111" : "000000";
    const r1 = await w.call("POST", "/api/auth/verify", { email: ORG, code: wrong });
    expect(r1.status).toBe(401); expect(r1.json.code).toBe("bad_code");
    const ok = await w.call("POST", "/api/auth/verify", { email: ORG, code: good }); expect(ok.status).toBe(200);
    const again = await w.call("POST", "/api/auth/verify", { email: ORG, code: good }); expect(again.status).toBe(401);   // one code, one sign-in
    expect(again.json).toEqual(r1.json);
    await w.call("POST", "/api/auth/start", { email: ORG });
    const c2 = w.code(ORG); w.clock.now += 10 * MINUTE + 1;
    const late = await w.call("POST", "/api/auth/verify", { email: ORG, code: c2 }); expect(late.status).toBe(401); expect(late.json).toEqual(r1.json);   // expiry
  });
});

describe("one address normal form, and the code goes to the normalised address only", () => {
  test("case, padding, no-break space and the Kelvin sign are all the same person; the mail and every stored row hold the normal form only", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList();
    for (const typed of ["  KIRAN@Sample.Example  ", "kiran@sample.example ", "Kiran@sample.example", "Kiran@SAMPLE.example\n"]) {
      const w2 = typed; sent.length = 0;
      const r = await w.call("POST", `/api/v/${slug}/start`, { email: w2 });
      expect(r.status, JSON.stringify(typed)).toBe(200);
      expect(sent.map((m) => m.to), JSON.stringify(typed)).toEqual(["kiran@sample.example"]);
      w.clock.now += 3 * 3_600_000;   // keep clear of the per-address limit
    }
    // the code asked with one spelling is used with another
    sent.length = 0;
    await w.call("POST", `/api/v/${slug}/start`, { email: "Kiran@sample.example" });
    const code = w.code("kiran@sample.example");
    const jar: Jar = {};
    const v = await w.call("POST", `/api/v/${slug}/verify`, { email: " KIRAN@sample.example ", code }, jar);
    expect(v.status).toBe(200); expect(v.json.email).toBe("kiran@sample.example");
    for (const [t, c] of [["otp_codes", "email"], ["sessions", "email"], ["mail_outbox", "to_addr"], ["memberships", "email"]] as const)
      for (const r of rowsOf(w, `SELECT ${c} AS a FROM ${t}`)) expect(r.a, t).toBe(r.a.trim().normalize("NFC").toLowerCase());
    expect(sent.every((m) => /^[\x21-\x7e]+$/.test(m.to))).toBe(true);
  });
  test("not an address (two @, spaces inside, zero-width space, full-width @, no dot) gets 400 and nothing is written", async () => {
    const w = await makeWorld("live");
    for (const bad of ["a@@sample.example", "a b@sample.example", "a​@sample.example", "a＠sample.example", "a@sample", "", "   ", "@sample.example", "x".repeat(700)]) {
      const r = await w.call("POST", "/api/auth/start", { email: bad });
      expect(r.status, JSON.stringify(bad).slice(0, 40)).toBe(400);
    }
    expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0); expect(count(w, "SELECT count(*) n FROM mail_outbox")).toBe(0); expect(sent.length).toBe(0);
  });
  test("a look-alike of the Organizer's address is a different, unknown person: no code, no mail", async () => {
    const w = await makeWorld("live");
    for (const look of ["organizer@sample.example.", "organizеr@sample.example", "organizer+x@sample.example", "organ.izer@sample.example"]) {
      const r = await w.call("POST", "/api/auth/start", { email: look });
      expect([200, 400]).toContain(r.status);
    }
    expect(sent.length).toBe(0); expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0);
  });
});

describe("no user enumeration", () => {
  test("staff start: a known and an unknown address get the same answer; only the known one gets a mail", async () => {
    const w = await makeWorld("live");
    const a = await w.call("POST", "/api/auth/start", { email: ORG });
    const b = await w.call("POST", "/api/auth/start", { email: "stranger@sample.example" });
    SAME(a, b); expect(a.status).toBe(200);
    expect(sent.map((m) => m.to)).toEqual([ORG]);
    expect(count(w, "SELECT count(*) n FROM otp_codes WHERE email = 'stranger@sample.example'")).toBe(0);
    // a wrong code for the unknown and for the known address: the same refusal
    const wa = await w.call("POST", "/api/auth/verify", { email: ORG, code: w.wrong(ORG) });
    const wb = await w.call("POST", "/api/auth/verify", { email: "stranger@sample.example", code: "123456" });
    SAME(wa, wb);
  });
  test("member start: a person on the list, a person who is not, and an address that is staff only all get the same answer", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList(); sent.length = 0;
    const on = await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" });
    const off = await w.call("POST", `/api/v/${slug}/start`, { email: "nobody@sample.example" });
    const staffOnly = await w.call("POST", `/api/v/${slug}/start`, { email: ORG });
    SAME(on, off); SAME(on, staffOnly);
    expect(sent.map((m) => m.to)).toEqual(["asha@sample.example"]);   // nobody else was mailed
  });
  test("the rate limit answers unknown and known addresses alike (it counts before it looks)", async () => {
    const w = await makeWorld("live", BIG_POOL);
    const out: number[][] = [[], []];
    for (let i = 0; i < 6; i++) { out[0]!.push((await w.call("POST", "/api/auth/start", { email: ORG }, undefined, ONE_PLACE)).status); out[1]!.push((await w.call("POST", "/api/auth/start", { email: "stranger@sample.example" }, undefined, ONE_PLACE)).status); }
    expect(out[0]).toEqual(out[1]); expect(out[0]).toEqual([200, 200, 200, 200, 429, 429]);
  });
  test("an unknown or malformed link and an erased list do not look the same, but a link never shows who is on the list", async () => {
    const w = await makeWorld("live");
    expect((await w.call("POST", "/api/v/not-a-link/start", { email: "asha@sample.example" })).status).toBe(404);
    expect((await w.call("POST", "/api/v/0000000000000000/start", { email: "asha@sample.example" })).status).toBe(404);
  });
});

describe("codes, attempts and rate limits", () => {
  test("only a hash of the code is stored (outside test mode nothing else, not even in the outbox); the code is six digits and expires", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG });
    const code = w.code(ORG);
    const row = rowsOf(w, "SELECT * FROM otp_codes")[0];
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/); expect(JSON.stringify(row)).not.toContain(code); expect(row.expires_at - row.created_at).toBe(10 * MINUTE);
    const mail = rowsOf(w, "SELECT * FROM mail_outbox")[0];
    expect(mail.status).toBe("sent"); expect(mail.body).not.toContain(code); expect(mail.body).toContain("[code not stored]"); expect(mail.subject).not.toContain(code);
    expect(code).toMatch(/^\d{6}$/);
    // the hash depends on the PEPPER: the same code under another pepper does not verify
    expect(row.code_hash).not.toBe(await (async () => { const { sha256Hex } = await import("../src/vendor/crypto"); return sha256Hex(`otp|${ORG}|staff||${code}`); })());
  });
  test("4 wrong tries from one place stop that place; another place still has its tries; 10 in all kill the code", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG });
    const good = w.code(ORG), wrong = good === "000001" ? "000002" : "000001";
    const from = (ip: string, code: string) => w.call("POST", "/api/auth/verify", { email: ORG, code }, undefined, { "cf-connecting-ip": ip });
    for (let i = 0; i < 4; i++) expect((await from("203.0.113.1", wrong)).status).toBe(401);
    expect((await from("203.0.113.1", good)).status).toBe(401);                       // that place has used its tries, even with the right code
    for (let i = 0; i < 6; i++) await from(`203.0.113.${10 + i}`, wrong);             // 4 + 6 = 10 wrong tries against this code
    expect((await from("203.0.113.99", good)).status).toBe(401);                      // dead for everyone
    expect(rowsOf(w, "SELECT attempts FROM otp_codes")[0].attempts).toBeGreaterThanOrEqual(10);
    // a fresh code works
    await w.call("POST", "/api/auth/start", { email: ORG }); w.clock.now += 1;
    expect((await from("203.0.113.120", w.code(ORG))).status).toBe(200);
  });
  test("a code that is not six digits counts as a wrong try and never reaches the hash compare", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG });
    for (const c of ["", "12345", "1234567", "abcdef", "12 34 5a", "１２３４５６", "123456\u0000"]) expect((await w.call("POST", "/api/auth/verify", { email: ORG, code: c })).status).toBe(401);
    expect(rowsOf(w, "SELECT attempts FROM otp_codes")[0].attempts).toBeGreaterThan(0);
  });
  test("at most 4 codes an hour and 8 a day for one address; the rate-limit keys hold no address and no IP", async () => {
    const w = await makeWorld("live", BIG_POOL);
    const st: number[] = [];
    for (let h = 0; h < 3; h++) { for (let i = 0; i < 5; i++) st.push((await w.call("POST", "/api/auth/start", { email: ORG }, undefined, ONE_PLACE)).status); w.clock.now += 61 * MINUTE; }
    expect(st.slice(0, 5)).toEqual([200, 200, 200, 200, 429]);
    expect(st.filter((s) => s === 200).length).toBe(8);   // 4 + 4, then the day's 8 are used
    expect(st.slice(10)).toEqual([429, 429, 429, 429, 429]);
    for (const { k } of rowsOf(w, "SELECT DISTINCT k FROM rate_hits")) { expect(k).not.toContain("@"); expect(k).not.toContain("sample"); expect(k).not.toMatch(/\b10\.0\.|203\.0|local/); }
    expect(count(w, "SELECT count(*) n FROM rate_hits")).toBeGreaterThan(0);
  });
  test("one place may ask for at most 150 codes an hour (default; B5), for any addresses", async () => {
    const w = await makeWorld("live");
    let last = 0; for (let i = 0; i < 152; i++) last = (await w.call("POST", "/api/auth/start", { email: `person${i}@sample.example` }, undefined, { "cf-connecting-ip": "198.51.100.7" })).status;
    expect(last).toBe(429);
  });
  test("the database refuses a rate-limit key with an address (the schema rule is still in force)", async () => {
    const w = await makeWorld("live");
    expect(() => w.raw.query("INSERT INTO rate_hits (k, ts) VALUES ('otp:a@sample.example', 1)").run()).toThrow(/e-mail address/);
  });
  test("Turnstile: when set, no token or a failed check means no code and nothing counted; a passed check goes through", async () => {
    const w = await makeWorld("live", { TURNSTILE_SECRET: "test-secret-not-real", TURNSTILE_SITE_KEY: "test-site-key" });
    const none = await w.call("POST", "/api/auth/start", { email: ORG }); expect(none.status).toBe(400);
    const bad = await w.call("POST", "/api/auth/start", { email: ORG, turnstileToken: "bad-token" }); expect(bad.status).toBe(400);
    expect(count(w, "SELECT count(*) n FROM rate_hits")).toBe(0); expect(sent.length).toBe(0);
    const ok = await w.call("POST", "/api/auth/start", { email: ORG, turnstileToken: "good-token" }); expect(ok.status).toBe(200);
    expect(turnstileCalls).toEqual(["bad-token", "good-token"]); expect(sent.length).toBe(1);
    expect((await w.call("GET", "/api/config")).json.turnstileSiteKey).toBe("test-site-key");
  });
});

describe("staff sign-in is for known people; member sign-in is for people on the list", () => {
  test("a stranger cannot become staff (no code, no user row, no session); the Organizer on ORGANIZERS can; a co-organizer can once invited", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: "stranger@sample.example" });
    expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0);
    const v = await w.call("POST", "/api/auth/verify", { email: "stranger@sample.example", code: "000000" }); expect(v.status).toBe(401);
    expect(count(w, "SELECT count(*) n FROM users")).toBe(0); expect(count(w, "SELECT count(*) n FROM sessions")).toBe(0);
    const { listId, jar } = await w.makeList();
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: "ravi@sample.example" }, jar)).status).toBe(201);
    const ravi = await w.staff("ravi@sample.example");
    const me = await w.call("GET", "/api/me", undefined, ravi);
    expect(me.json.lists[0]).toMatchObject({ id: listId, role: "co-organizer" });
  });
  test("a person with a code asked for BEFORE the erase cannot sign in after it (the check is repeated when the code is used)", async () => {
    const w = await makeWorld("live");
    const { listId } = await w.makeList();
    await w.call("POST", "/api/auth/start", { email: ORG }); const code = w.code(ORG);
    await commit(w.env, listId, eraseListStatements(w.env, listId, w.clock.now), "attendance.list_erased", await staffActor(w.env, ORG, "organizer"), {}, w.clock.now);
    expect(count(w, "SELECT count(*) n FROM users")).toBe(0);
    // the erase removed the code row; even if it had not, the person is unknown now
    const v = await w.call("POST", "/api/auth/verify", { email: ORG, code }); expect(v.status).toBe(401);
    expect(count(w, "SELECT count(*) n FROM sessions")).toBe(0);
    // ... and ORGANIZERS is the owner's own list: that one may start again, but gets no list back
    await w.call("POST", "/api/auth/start", { email: "ravi@sample.example" });
    expect(count(w, "SELECT count(*) n FROM otp_codes WHERE email = 'ravi@sample.example'")).toBe(0);
  });
  test("a code row for someone who is NOT known (planted with the right hash) signs nobody in: the person is checked again when the code is used", async () => {
    const w = await makeWorld("live");
    const { slug, listId } = await w.makeList();
    const plant = async (email: string, purpose: string, lid: string | null) => w.raw.query("INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(email, purpose, lid, await hmacHex(w.env.PEPPER, `otp|${email}|${purpose}|${lid ?? ""}|424242`), w.clock.now, w.clock.now + 10 * MINUTE);
    await plant("stranger@sample.example", "staff", null); await plant("nobody@sample.example", "member", listId);
    expect((await w.call("POST", "/api/auth/verify", { email: "stranger@sample.example", code: "424242" })).status).toBe(401);
    expect((await w.call("POST", `/api/v/${slug}/verify`, { email: "nobody@sample.example", code: "424242" })).status).toBe(401);
    expect(count(w, "SELECT count(*) n FROM sessions WHERE email IN ('stranger@sample.example', 'nobody@sample.example')")).toBe(0); expect(count(w, "SELECT count(*) n FROM users WHERE email = 'stranger@sample.example'")).toBe(0);
    // control: the same planting for a known person works, so the test is not vacuous
    await plant("asha@sample.example", "member", listId); expect((await w.call("POST", `/api/v/${slug}/verify`, { email: "asha@sample.example", code: "424242" })).status).toBe(200);
  });
  test("a co-organizer removed after asking for a code (before ever signing in) cannot use it", async () => {
    const w = await makeWorld("live");
    const { listId, jar } = await w.makeList();
    await w.call("POST", `/api/lists/${listId}/team`, { email: "ravi@sample.example" }, jar);
    await w.call("POST", "/api/auth/start", { email: "ravi@sample.example" }); const code = w.code("ravi@sample.example");
    await w.call("DELETE", `/api/lists/${listId}/team/ravi%40sample.example`, undefined, jar);
    expect((await w.call("POST", "/api/auth/verify", { email: "ravi@sample.example", code })).status).toBe(401);
    expect(count(w, "SELECT count(*) n FROM sessions WHERE email = 'ravi@sample.example'")).toBe(0);
  });
  test("one code, one sign-in, even when two devices use it at the same moment", async () => {
    const w = await makeWorld("live");
    await w.call("POST", "/api/auth/start", { email: ORG }); const code = w.code(ORG);
    const rs = await Promise.all([1, 2, 3].map(() => w.call("POST", "/api/auth/verify", { email: ORG, code })));
    expect(rs.filter((r) => r.status === 200).length).toBe(1); expect(count(w, "SELECT count(*) n FROM sessions")).toBe(1);
  });
  test("an erased list's link says so for everyone, even for an address that was never on it; no row is written", async () => {
    const w = await makeWorld("live");
    const { slug, listId } = await w.makeList();
    await commit(w.env, listId, eraseListStatements(w.env, listId, w.clock.now), "attendance.list_erased", await staffActor(w.env, ORG, "organizer"), {}, w.clock.now);
    for (const who of ["asha@sample.example", "stranger@sample.example"]) { const r = await w.call("POST", `/api/v/${slug}/start`, { email: who }); expect(r.status).toBe(410); }
    expect(count(w, "SELECT count(*) n FROM rate_hits WHERE k LIKE 'otp-p:member%'")).toBeLessThanOrEqual(2);
    // a request that passed the link check just before the erase (the race): startCode itself refuses and writes nothing
    await expect(startCode(w.env, "asha@sample.example", "member", { id: listId, name: "x" }, "198.51.100.1", w.clock.now)).rejects.toMatchObject({ status: 410 });
    await expect(startCode(w.env, "stranger@sample.example", "member", { id: listId, name: "x" }, "198.51.100.1", w.clock.now)).rejects.toMatchObject({ status: 410 });
    expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0); expect(count(w, "SELECT count(*) n FROM mail_outbox")).toBe(0);
  });
  test("a person on the list is the only one who gets a member code; an erased list signs nobody in (a person a newer file removed: test/signin-fixes.test.ts)", async () => {
    const w = await makeWorld("live");
    const { slug, listId } = await w.makeList();
    await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" });
    const code = w.code("asha@sample.example");
    const wrongList = await w.call("POST", `/api/v/0123456789abcdef/verify`, { email: "asha@sample.example", code }); expect(wrongList.status).toBe(404);
    await commit(w.env, listId, eraseListStatements(w.env, listId, w.clock.now), "attendance.list_erased", await staffActor(w.env, ORG, "organizer"), {}, w.clock.now);
    const v = await w.call("POST", `/api/v/${slug}/verify`, { email: "asha@sample.example", code }); expect(v.status).toBe(410);
    const s = await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" }); expect(s.status).toBe(410);
  });
  test("nothing is written for an erased list: no code, no mail, no session, no audit of a sign-in; the member's mail row had list_id", async () => {
    const w = await makeWorld("live");
    const { slug, listId } = await w.makeList();
    await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" });
    const m = rowsOf(w, "SELECT * FROM mail_outbox WHERE to_addr = 'asha@sample.example'"); expect(m.length).toBe(1); expect(m[0].list_id).toBe(listId); expect(m[0].kind).toBe("otp-member");
    expect(rowsOf(w, "SELECT list_id FROM otp_codes WHERE email = 'asha@sample.example'")[0].list_id).toBe(listId);
    await commit(w.env, listId, eraseListStatements(w.env, listId, w.clock.now), "attendance.list_erased", await staffActor(w.env, ORG, "organizer"), {}, w.clock.now);
    for (const t of ["otp_codes", "sessions", "mail_outbox", "memberships", "att_people", "users"]) expect(count(w, `SELECT count(*) n FROM ${t}`), t).toBe(0);
    const before = sent.length;
    for (let i = 0; i < 3; i++) { w.clock.now += 3 * 3_600_000; await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" }); }
    for (const t of ["otp_codes", "sessions", "mail_outbox"]) expect(count(w, `SELECT count(*) n FROM ${t}`), t).toBe(0);
    expect(sent.length).toBe(before);
  });
});

describe("cookies and sessions", () => {
  test("cookie names are att and attm; flags HttpOnly, SameSite=Strict, Path=/, Secure, bounded Max-Age; the value is a 64-hex token and only its hash is stored", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList();
    await w.call("POST", "/api/auth/start", { email: ORG }); const r = await w.call("POST", "/api/auth/verify", { email: ORG, code: w.code(ORG) });
    const c = r.headers.get("set-cookie")!;
    expect(c).toMatch(/^att=[0-9a-f]{64};/); for (const f of ["HttpOnly", "SameSite=Strict", "Path=/", "Secure", `Max-Age=${7 * 86400}`]) expect(c, f).toContain(f);
    const token = /^att=([0-9a-f]{64})/.exec(c)![1]!;
    expect(JSON.stringify(rowsOf(w, "SELECT * FROM sessions"))).not.toContain(token);
    await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" });
    const m = await w.call("POST", `/api/v/${slug}/verify`, { email: "asha@sample.example", code: w.code("asha@sample.example") });
    const mc = m.headers.get("set-cookie")!; expect(mc).toMatch(/^attm=[0-9a-f]{64};/); for (const f of ["HttpOnly", "SameSite=Strict", "Secure", `Max-Age=${8 * 3600}`]) expect(mc, f).toContain(f);
    const out = await w.call("POST", "/api/auth/logout", {}, { att: token }); expect(out.headers.get("set-cookie")).toMatch(/^att=; .*Max-Age=0/);
  });
  test("Voter List's cookies (vl, vlm) are never accepted, and a staff cookie is no member cookie and the other way round", async () => {
    const w = await makeWorld("live");
    const { slug, jar } = await w.makeList();
    const member = await w.member(slug, "asha@sample.example");
    expect((await w.call("GET", "/api/me", undefined, { vl: jar.att })).status).toBe(401);
    expect((await w.call("GET", `/api/v/${slug}/me`, undefined, { vlm: member.attm })).status).toBe(401);
    expect((await w.call("GET", `/api/v/${slug}/me`, undefined, { attm: jar.att })).status).toBe(401);     // a staff token in the member cookie
    expect((await w.call("GET", "/api/me", undefined, { att: member.attm })).status).toBe(401);            // a member token in the staff cookie
    expect((await w.call("GET", "/api/me", undefined, { att: "z".repeat(64) })).status).toBe(401);
    expect((await w.call("GET", "/api/me", undefined, { att: jar.att!.toUpperCase() })).status).toBe(401);
  });
  test("a member's session works on its own list only; sessions expire (staff 7 days, member 8 hours)", async () => {
    const w = await makeWorld("live");
    const a = await w.makeList();
    const b = await w.makeList({ listId: "soc_made_up_0002", frozenList: { id: "p2", seq: 1, fingerprint: "3".repeat(64), cutoffAt: 1796104800000, auditSeq: 3 } });
    const member = await w.member(a.slug, "asha@sample.example");
    expect((await w.call("GET", `/api/v/${a.slug}/me`, undefined, member)).status).toBe(200);
    expect((await w.call("GET", `/api/v/${b.slug}/me`, undefined, member)).status).toBe(401);
    w.clock.now += 8 * 3_600_000 + 1; expect((await w.call("GET", `/api/v/${a.slug}/me`, undefined, member)).status).toBe(401);
    const staff = await w.staff(ORG); w.clock.now += 7 * 86_400_000 - 1; expect((await w.call("GET", "/api/me", undefined, staff)).status).toBe(200);
    w.clock.now += 2; expect((await w.call("GET", "/api/me", undefined, staff)).status).toBe(401);
  });
  test("the standing host seat is a setting with no default; with it set, that address may sign in for 12 hours and holds no list", async () => {
    const w = await makeWorld("live", { PERMANENT_HOST_EMAIL: " Host.Seat@Sample.Example " });
    const jar = await w.staff("host.seat@sample.example");
    const me = await w.call("GET", "/api/me", undefined, jar); expect(me.status).toBe(200); expect(me.json.lists).toEqual([]);
    expect(rowsOf(w, "SELECT expires_at - created_at d FROM sessions")[0].d).toBe(12 * 3_600_000);
    const w2 = await makeWorld("live");
    await w2.call("POST", "/api/auth/start", { email: "host.seat@sample.example" }); expect(sent.length).toBe(0);
  });
});

describe("CSRF, content and failures", () => {
  test("a write needs the x-att header and, when an Origin is sent, the same host; reads need neither; a Voter List header is not enough", async () => {
    const w = await makeWorld("live");
    const jar = await w.staff(ORG);
    const noHeader = await w.call("POST", "/api/auth/logout", {}, jar, { "x-att": "0" }); expect(noHeader.status).toBe(403); expect(noHeader.json.code).toBe("csrf");
    expect((await w.call("POST", "/api/auth/logout", {}, jar, { "x-att": "", "x-vl": "1" })).status).toBe(403);
    expect((await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { origin: "https://evil.example" })).status).toBe(403);
    expect((await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { origin: "null" })).status).toBe(403);
    expect((await w.call("POST", "/api/auth/start", { email: ORG }, undefined, { origin: "https://t.local" })).status).toBe(200);
    expect((await w.call("GET", "/api/me", undefined, jar, { origin: "https://evil.example", "x-att": "0" })).status).toBe(200);
    expect((await w.call("DELETE", "/api/lists/lst_x/team/a%40b.example", undefined, jar, { "x-att": "0" })).status).toBe(403);
    expect(count(w, "SELECT count(*) n FROM sessions")).toBe(1);   // the refused logout did not end the session
  });
  test("a body that is not an object, bad JSON and a huge body are refused plainly", async () => {
    const w = await makeWorld("live");
    expect((await w.call("POST", "/api/auth/start", "[1,2]")).status).toBe(400);
    expect((await w.call("POST", "/api/auth/start", "{nope")).status).toBe(400);
    expect((await w.call("POST", "/api/auth/start", JSON.stringify({ email: "a".repeat(200_000) }))).status).toBe(413);
    expect((await w.call("POST", "/api/auth/start", { email: ["x"] })).status).toBe(400);
  });
  test("every answer is no-store with nosniff; an unknown path is 404; an unexpected failure is a plain 500 with nothing from the error and a fixed log line", async () => {
    const w = await makeWorld("live");
    const r = await w.call("GET", "/api/health"); expect(r.headers.get("cache-control")).toBe("no-store"); expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await w.call("GET", "/api/nothing")).status).toBe(404);
    const spy = spyOn(console, "error").mockImplementation(() => {});
    const real = w.env.DB.prepare.bind(w.env.DB);
    w.env.DB.prepare = ((sql: string) => { if (/FROM memberships/.test(sql)) throw new Error("SECRET-DETAIL users table exploded " + w.env.PEPPER); return real(sql); }) as typeof w.env.DB.prepare;
    const bad = await w.call("POST", "/api/auth/start", { email: "someone@sample.example" });
    w.env.DB.prepare = real as typeof w.env.DB.prepare;
    expect(bad.status).toBe(500); expect(bad.text).not.toMatch(/SECRET|users|memberships|exploded/); expect(bad.json.code).toBe("server_error");
    expect(spy.mock.calls).toEqual([["attendance: unexpected error"]]); spy.mockRestore();
  });
  test("nothing in a whole sign-in flow reaches the console (no code, token, pepper or address), and src has no console call but the one fixed line", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => spyOn(console, m).mockImplementation(() => {}));
    const w = await makeWorld("live");
    const { slug } = await w.makeList(); await w.member(slug, "asha@sample.example");
    await w.call("POST", "/api/auth/verify", { email: ORG, code: "111111" });
    expect(spies.flatMap((s) => s.mock.calls)).toEqual([]);
    spies.forEach((s) => s.mockRestore());
    const src = readdirSync(new URL("../src", import.meta.url).pathname.replace(/^\/(\w:)/, "$1")).filter((f) => f.endsWith(".ts"));
    const hits = src.flatMap((f) => readFileSync(join(new URL("../src", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"), f), "utf8").split(/\r?\n/).filter((l) => /console\.\w+/.test(l)).map((l) => f + ": " + l.trim()));
    expect(hits.length, hits.join("\n")).toBe(1); expect(hits[0]).toContain("router.ts"); expect(hits[0]).toContain('"attendance: unexpected error"');
  });
  test("foreign keys are never switched off in any source file, migration or helper", () => {
    const dirs = ["../src", "../migrations", "../test"].map((d) => new URL(d, import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
    for (const d of dirs) for (const f of readdirSync(d)) {
      if (!/\.(ts|sql)$/.test(f) || f === "signin.test.ts") continue;
      const t = readFileSync(join(d, f), "utf8");
      expect(/foreign_keys\s*=\s*(off|0|false)/i.test(t), f).toBe(false); expect(/defer_foreign_keys|writable_schema|ignore_check_constraints/i.test(t), f).toBe(false);
    }
  });
});

describe("TEST_MODE cannot weaken a real deployment", () => {
  test("on a developer machine (http, no secrets): Secure is dropped, the code is queued as text and nothing is sent, anyone may start", async () => {
    const w = await makeWorld("test");
    const r = await w.call("POST", "/api/auth/start", { email: "newcomer@sample.example" }); expect(r.status).toBe(200);
    expect(sent.length).toBe(0);
    expect(rowsOf(w, "SELECT status, body FROM mail_outbox")[0].status).toBe("queued"); expect(w.code("newcomer@sample.example")).toMatch(/^\d{6}$/);
    const v = await w.call("POST", "/api/auth/verify", { email: "newcomer@sample.example", code: w.code("newcomer@sample.example") });
    expect(v.headers.get("set-cookie")).not.toContain("Secure");
  });
  test("TEST_MODE set on a real server (a provider secret is set): Secure stays, codes are not stored, signup stays closed, the mail is really handed over", async () => {
    const w = await makeWorld("live", { TEST_MODE: "1" });
    const stranger = await w.call("POST", "/api/auth/start", { email: "newcomer@sample.example" }); expect(stranger.status).toBe(200);
    expect(sent.length).toBe(0); expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0);
    await w.call("POST", "/api/auth/start", { email: ORG }); expect(sent.length).toBe(1);
    expect(rowsOf(w, "SELECT body FROM mail_outbox")[0].body).toContain("[code not stored]");
    const v = await w.call("POST", "/api/auth/verify", { email: ORG, code: w.code(ORG) });
    expect(v.headers.get("set-cookie")).toContain("Secure");
  });
  test("TEST_MODE on a real server reached over plain http (the router's https rule cannot help): the secrets rule alone keeps Secure, hides the code and keeps signup closed", async () => {
    const w = await makeWorld("live", { TEST_MODE: "1" }, { http: true });
    expect(w.https).toBe(false);
    await w.call("POST", "/api/auth/start", { email: "newcomer@sample.example" }); expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0);
    await w.call("POST", "/api/auth/start", { email: ORG });
    expect(rowsOf(w, "SELECT body FROM mail_outbox")[0].body).toContain("[code not stored]"); expect(sent.length).toBe(1);
    const v = await w.call("POST", "/api/auth/verify", { email: ORG, code: w.code(ORG) });
    expect(v.headers.get("set-cookie")).toContain("Secure");
  });
  test("sendMail itself refuses when nothing is configured (a second line behind the sign-in check), and calls no provider", async () => {
    const w = await makeWorld("live", { CF_EMAIL_TOKEN: undefined, MAIL_FROM: undefined } as any);
    await expect(sendMail(w.env, ORG, "s", "b 123456", "otp-staff", null, w.clock.now)).rejects.toMatchObject({ code: "mail_not_configured" });
    expect(sent.length).toBe(0); expect(count(w, "SELECT count(*) n FROM mail_outbox")).toBe(0);
  });
  test("TEST_MODE with only Turnstile set, or only Resend set, is also ignored", async () => {
    for (const extra of [{ TURNSTILE_SECRET: "x", TURNSTILE_SITE_KEY: "y" }, { RESEND_API_KEY: "test-key-not-real", MAIL_FROM: "A <no-reply@sample.example>" }, { CF_ACCOUNT_ID: "abc" }]) {
      const w = await makeWorld("test", extra as any);
      const r = await w.call("POST", "/api/auth/start", { email: "newcomer@sample.example", turnstileToken: "good-token" });
      expect([200, 503], JSON.stringify(Object.keys(extra))).toContain(r.status);   // 503: no mail set up (test mode ignored); 200: set up, but the newcomer is unknown
      expect(count(w, "SELECT count(*) n FROM otp_codes"), JSON.stringify(Object.keys(extra))).toBe(0);   // either way signup stayed closed
    }
  });
  test("TEST_MODE over https is ignored even with no secret: Secure, signup closed, and with no mail set up the answer is 503 for everyone", async () => {
    const w = await makeWorld("live", { TEST_MODE: "1", CF_EMAIL_TOKEN: undefined, CF_ACCOUNT_ID: undefined, MAIL_FROM: undefined } as any);
    expect(w.https).toBe(true);
    const a = await w.call("POST", "/api/auth/start", { email: ORG }); const b = await w.call("POST", "/api/auth/start", { email: "newcomer@sample.example" });
    expect(a.status).toBe(503); SAME(a, b); expect(count(w, "SELECT count(*) n FROM otp_codes")).toBe(0); expect(count(w, "SELECT count(*) n FROM mail_outbox")).toBe(0);
  });
  test("with no provider and no TEST_MODE nothing is sent or queued, and fetch is never called", async () => {
    const w = await makeWorld("live", { CF_EMAIL_TOKEN: undefined, MAIL_FROM: undefined } as any);
    const r = await w.call("POST", "/api/auth/start", { email: ORG }); expect(r.status).toBe(503); expect(r.json.code).toBe("mail_not_configured");
    expect(sent.length).toBe(0); expect(count(w, "SELECT count(*) n FROM mail_outbox")).toBe(0);
    // a provider key without a sender is not configured either
    const w2 = await makeWorld("live", { MAIL_FROM: undefined } as any); expect((await w2.call("POST", "/api/auth/start", { email: ORG })).status).toBe(503); expect(sent.length).toBe(0);
  });
  test("the daily mail allowance holds: staff and members have their own pools; a capped mail is recorded and no code leaves", async () => {
    const w = await makeWorld("live", { MAIL_DAILY_CAP: "2", MAIL_STAFF_RESERVE: "1" });
    const { slug } = await w.makeList(); sent.length = 0; w.raw.query("DELETE FROM mail_outbox").run();
    expect((await w.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" })).status).toBe(200);
    const second = await w.call("POST", `/api/v/${slug}/start`, { email: "ravi@sample.example" }); expect(second.status).toBe(503); expect(second.json.code).toBe("mail_capped");   // said plainly (B4), not "sent"
    // a request that slipped past the read-only check (a race) is stopped by the atomic claim in sendMail and recorded as capped:
    const lid = (rowsOf(w, "SELECT id FROM att_lists")[0] as { id: string }).id;
    await expect(sendMail(w.env, "ravi@sample.example", "s", "b", "otp-member", lid, w.clock.now)).rejects.toMatchObject({ status: 503 });
    expect(sent.map((m) => m.to)).toEqual(["asha@sample.example"]);   // one member mail in the day's pool
    expect(rowsOf(w, "SELECT status FROM mail_outbox WHERE to_addr = 'ravi@sample.example'").map((r) => r.status)).toEqual(["capped"]);
    expect(rowsOf(w, "SELECT list_id FROM mail_outbox WHERE status = 'capped'")[0].list_id).toBeTruthy();   // a capped member mail carries list_id too
  });
});

describe("team: memberships and the co-organizer invite", () => {
  test("the Organizer invites, lists and removes co-organizers; a person removed can be invited again; each change is one signed line with private codes only", async () => {
    const w = await makeWorld("live");
    const { listId, jar } = await w.makeList();
    const inv = await w.call("POST", `/api/lists/${listId}/team`, { email: "  Ravi@Sample.Example " }, jar); expect(inv.status).toBe(201);
    expect(inv.json.team).toEqual([{ email: ORG, role: "organizer" }, { email: "ravi@sample.example", role: "co-organizer" }]);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: "RAVI@sample.example" }, jar)).status).toBe(200);   // already there: no second row, no second line
    expect(count(w, "SELECT count(*) n FROM audit_entries WHERE type = 'team.co_organizer_invited'")).toBe(1);
    const del = await w.call("DELETE", `/api/lists/${listId}/team/${encodeURIComponent("Ravi@sample.example")}`, undefined, jar); expect(del.status).toBe(200); expect(del.json.team.length).toBe(1);
    expect((await w.call("DELETE", `/api/lists/${listId}/team/ravi%40sample.example`, undefined, jar)).status).toBe(409);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: "ravi@sample.example" }, jar)).status).toBe(201);
    expect(count(w, "SELECT count(*) n FROM memberships WHERE email = 'ravi@sample.example'")).toBe(1);
    // the chain verifies, and holds no address and no name
    expect((await verifyAudit(w.env, listId)).ok).toBe(true);
    const chain = JSON.stringify(rowsOf(w, "SELECT type, entry_json FROM audit_entries"));
    expect(chain).not.toMatch(/@|sample\.example|Asha|Ravi|Kiran|organizer@/i); expect(chain).toMatch(/p_[0-9a-f]{12}/);
  });
  test("a co-organizer cannot see or change the team (403); a stranger gets 404 (the list is not confirmed); signed-out gets 401; nobody can invite themselves in", async () => {
    const w = await makeWorld("live");
    const { listId, jar } = await w.makeList();
    await w.call("POST", `/api/lists/${listId}/team`, { email: "ravi@sample.example" }, jar);
    const ravi = await w.staff("ravi@sample.example");
    expect((await w.call("GET", `/api/lists/${listId}/team`, undefined, ravi)).status).toBe(403);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: "asha@sample.example" }, ravi)).status).toBe(403);
    expect((await w.call("DELETE", `/api/lists/${listId}/team/${encodeURIComponent(ORG)}`, undefined, ravi)).status).toBe(403);
    const other = await w.makeList({ listId: "soc_made_up_0002", frozenList: { id: "p2", seq: 1, fingerprint: "3".repeat(64), cutoffAt: 1796104800000, auditSeq: 3 } });
    expect((await w.call("GET", `/api/lists/${other.listId}/team`, undefined, ravi)).status).toBe(404);   // ravi is not on that list
    expect((await w.call("GET", `/api/lists/lst_nothing/team`, undefined, ravi)).status).toBe(404);       // the same as a list that does not exist
    expect((await w.call("GET", `/api/lists/${listId}/team`, undefined, {})).status).toBe(401);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: ORG }, jar)).status).toBe(400);
    expect(count(w, "SELECT count(*) n FROM memberships WHERE role = 'organizer' AND status = 'active'")).toBe(2);   // one per list
  });
  test(`at most ${MAX_CO_ORGANIZERS} co-organizers; the 11th is refused in the same batch, nothing is written, and a bad address is 400`, async () => {
    const w = await makeWorld("live");
    const { listId, jar } = await w.makeList();
    for (let i = 0; i < MAX_CO_ORGANIZERS; i++) expect((await w.call("POST", `/api/lists/${listId}/team`, { email: `co${i}@sample.example` }, jar)).status).toBe(201);
    const before = count(w, "SELECT count(*) n FROM audit_entries");
    const r = await w.call("POST", `/api/lists/${listId}/team`, { email: "co99@sample.example" }, jar); expect(r.status).toBe(409);
    expect(count(w, "SELECT count(*) n FROM audit_entries")).toBe(before); expect(count(w, "SELECT count(*) n FROM memberships WHERE email = 'co99@sample.example'")).toBe(0);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: "not an address" }, jar)).status).toBe(400);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: 5 }, jar)).status).toBe(400);
    // removing one makes room
    await w.call("DELETE", `/api/lists/${listId}/team/co0%40sample.example`, undefined, jar);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: "co99@sample.example" }, jar)).status).toBe(201);
  });
  test("an erased list takes no team change (the organizer's rows are gone: 404); a co-organizer's sign-in and session do not survive the erase", async () => {
    const w = await makeWorld("live");
    const { listId, jar } = await w.makeList();
    await w.call("POST", `/api/lists/${listId}/team`, { email: "ravi@sample.example" }, jar);
    await commit(w.env, listId, eraseListStatements(w.env, listId, w.clock.now), "attendance.list_erased", await staffActor(w.env, ORG, "organizer"), {}, w.clock.now);
    expect((await w.call("POST", `/api/lists/${listId}/team`, { email: "ravi@sample.example" }, jar)).status).toBe(401);   // the session went with the account
    expect((await w.call("GET", "/api/attendance/lists", undefined, jar)).status).toBe(401);
    for (const t of ["users", "sessions", "memberships", "otp_codes"]) expect(count(w, `SELECT count(*) n FROM ${t}`), t).toBe(0);
  });
  test("the lists a person sees are theirs only, and an erased list is not one of them", async () => {
    const w = await makeWorld("live");
    const a = await w.makeList();
    const b = await w.makeList({ listId: "soc_made_up_0002", frozenList: { id: "p2", seq: 1, fingerprint: "3".repeat(64), cutoffAt: 1796104800000, auditSeq: 3 } }, ORG);
    await w.call("POST", `/api/lists/${a.listId}/team`, { email: "ravi@sample.example" }, a.jar);
    const ravi = await w.staff("ravi@sample.example");
    expect((await w.call("GET", "/api/attendance/lists", undefined, ravi)).json.lists.map((l: any) => l.id)).toEqual([a.listId]);
    expect((await w.call("GET", "/api/attendance/lists", undefined, b.jar)).json.lists.map((l: any) => l.id).sort()).toEqual([a.listId, b.listId].sort());
    expect((await w.call("GET", "/api/attendance/lists", undefined, ravi)).json.lists[0].verifySlug).toBe(a.slug);
  });
  test("staff sign-in and sign-out are logged on the lists the person works on, by private code only", async () => {
    const w = await makeWorld("live");
    const { listId } = await w.makeList();
    const jar = await w.staff(ORG); await w.call("POST", "/api/auth/logout", {}, jar);
    const types = rowsOf(w, "SELECT type FROM audit_entries WHERE list_id = ? ORDER BY seq", listId).map((r) => r.type);
    expect(types).toEqual(["snapshot.imported", "staff.signed_in", "staff.signed_out"]);   // (the first sign-in, before the list existed, had nothing to log on)
    expect(JSON.stringify(rowsOf(w, "SELECT entry_json FROM audit_entries"))).not.toContain("@");
    expect((await verifyAudit(w.env, listId)).ok).toBe(true);
    await w.member(rowsOf(w, "SELECT verify_slug s FROM att_lists")[0].s, "asha@sample.example");
    expect(count(w, "SELECT count(*) n FROM audit_entries WHERE type LIKE 'staff.%'")).toBe(2);   // a voter's sign-in adds none
  });
});

describe("the snapshot import through the router (A5 route, mounted)", () => {
  test("a signed-in person imports; signed out is 401; the route answers like the function; the answer carries the security headers", async () => {
    const w = await makeWorld("live");
    const doc = await signDoc(bodyV3(), w.k);
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", doc)).status).toBe(401);
    const jar = await w.staff(ORG);
    const ok = await w.call("POST", "/api/attendance/lists/from-snapshot", doc, jar); expect(ok.status).toBe(201); expect(ok.headers.get("cache-control")).toBe("no-store"); expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", doc, jar)).json.imported).toBe(false);
    expect((await w.call("GET", "/api/attendance/lists/from-snapshot", undefined, jar)).status).toBe(404);
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", doc, jar, { "x-att": "0" })).status).toBe(403);   // CSRF applies here too
    const mine = await w.call("GET", "/api/attendance/lists", undefined, jar); expect(mine.json.lists.length).toBe(1);
  });
  test("a member's session is no use here; a co-organizer cannot start a list for the Organizer's file", async () => {
    const w = await makeWorld("live");
    const { slug, listId, jar } = await w.makeList();
    const doc = await signDoc(bodyV3({ asOf: "2027-01-10", frozenList: { id: "p2", seq: 2, fingerprint: "2".repeat(64), cutoffAt: 1797000000000, auditSeq: 9 } }), w.k);
    const m = await w.member(slug, "asha@sample.example");
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", doc, { attm: m.attm, att: m.attm })).status).toBe(401);
    await w.call("POST", `/api/lists/${listId}/team`, { email: "ravi@sample.example" }, jar);
    const ravi = await w.staff("ravi@sample.example");
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", doc, ravi)).status).toBe(403);
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", doc, jar)).status).toBe(200);
  });
  test("20 files an hour for one person, then 429; the next hour is open again; a refused file counts too", async () => {
    const w = await makeWorld("live");
    const jar = await w.staff(ORG);
    const junk = { not: "a snapshot" };
    const st: number[] = [];
    for (let i = 0; i < 22; i++) st.push((await w.call("POST", "/api/attendance/lists/from-snapshot", junk, jar)).status);
    expect(st.slice(0, 20).every((s) => s === 422)).toBe(true); expect(st.slice(20)).toEqual([429, 429]);
    w.clock.now += 61 * MINUTE;
    expect((await w.call("POST", "/api/attendance/lists/from-snapshot", junk, jar)).status).toBe(422);
  });
  test("a database failure inside the import is a plain 500 with no detail (the function rethrows, the router answers)", async () => {
    const w = await makeWorld("live");
    const jar = await w.staff(ORG);
    const real = w.env.DB.prepare.bind(w.env.DB);
    w.env.DB.prepare = ((sql: string) => { if (/FROM att_lists WHERE source_list_id/.test(sql)) throw new Error("boom att_lists secret"); return real(sql); }) as typeof w.env.DB.prepare;
    const spy = spyOn(console, "error").mockImplementation(() => {});
    const r = await w.call("POST", "/api/attendance/lists/from-snapshot", await signDoc(bodyV3(), w.k), jar);
    w.env.DB.prepare = real as typeof w.env.DB.prepare; spy.mockRestore();
    expect(r.status).toBe(500); expect(r.text).not.toMatch(/boom|att_lists|secret/);
  });
  test("a stale file cannot start a list through the router either (N1)", async () => {
    const w = await makeWorld("live");
    const jar = await w.staff(ORG);
    const r = await w.call("POST", "/api/attendance/lists/from-snapshot", await signDoc(bodyV3({ issuedAt: START - 8 * 86_400_000 }), w.k), jar);
    expect(r.status).toBe(422); expect(r.json.error.code).toBe("too_old"); expect(count(w, "SELECT count(*) n FROM att_lists")).toBe(0);
  });
});

describe("A11: a wrong code in a test is never a real one", () => {
  test("World.wrong skips every code mailed to the address, in a live world (mail provider) and in a test-mode world (outbox)", async () => {
    const live = await makeWorld("live");
    sent.length = 0;
    expect(live.wrong(ORG)).toBe("123456");                                            // nothing mailed: the first candidate
    sent.push({ url: "u", to: ORG, subject: "s", text: "Your code is 123456" });          // a planted mail: the real code happens to be 123456
    expect(live.wrong(ORG)).toBe("000000");
    sent.push({ url: "u", to: ORG, subject: "s", text: "Your code is 000000" });
    expect(live.wrong(ORG)).toBe("111111");
    expect(live.wrong("stranger@sample.example")).toBe("123456");                      // only mails to that address count
    sent.length = 0;
    const test = await makeWorld("test");
    test.raw.query("INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at) VALUES (?, 's', 'code 123456', 'otp-staff', 'sent', 1)").run(ORG);
    expect(test.wrong(ORG)).toBe("000000");
  });
});
