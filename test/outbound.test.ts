// A12: the outbound contract. Public counts (shape pinned by a schema), the signed counts file, the public key, and the keyed "is this person present" route. Attack cases included.
// Made-up data only (sample.example); no network; nothing is mailed.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { auditAll, verifyAudit } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { commit, staffActor } from "../src/audit";
import { COUNTS_DOMAIN, PRESENT_PER_HOUR, BAD_KEY_PER_HOUR } from "../src/outbound";
import { routeTable } from "../src/router";
import { isCountsFile, verifyCountsFile } from "../src/verify-counts";
import { canonical } from "../src/vendor/canonical";
import { verifyMessage } from "../src/vendor/crypto";
import { entryText } from "./audit-text";
import { EXAMPLE_BODY, exampleFile, exampleKey } from "./counts-example";
import { enrolVoter, keyOf, makeHarness, newList, waiting, type Harness } from "./harness";
import { check } from "./schema-lite";
import { sent } from "./signin-helpers";

const SCHEMA_FILE = JSON.parse(readFileSync("docs/schema/counts-file-v1.schema.json", "utf8"));
const SCHEMA_VIEW = JSON.parse(readFileSync("docs/schema/public-counts-v1.schema.json", "utf8"));
const KEY = "svc-key-made-up-0123456789abcdef-0123456789";   // 44 characters, made up
const AUTH = { authorization: "Bearer " + KEY };

async function world(extra: Record<string, string> = { SERVICE_KEY: KEY }) {
  const h = await makeHarness(extra);
  const { jar, sid, slug } = await newList(h);
  await enrolVoter(h, slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample" });
  await enrolVoter(h, slug, "bharat@sample.example", { unit: "B-2", name: "Bharat Sample" });
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  const made = await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode: "in_person" }, jar);
  expect(made.status).toBe(201);
  const aid = made.json.session.id as string;
  const mark = (unit: string) => h.call("POST", `/api/lists/${sid}/attendance/sessions/${aid}/mark`, { voterId: keyOf(h, sid, { unit }) }, jar);
  const present = (body: unknown, headers: Record<string, string> = AUTH, jar2?: any) => h.call("POST", "/api/service/present", body, jar2, headers);
  const ask = (unit: string, email: string, over: Record<string, unknown> = {}) => present({ listSlug: slug, sessionId: aid, unit, email, ...over });
  return { h, jar, sid, slug, aid, mark, present, ask, file: () => h.call("GET", `/api/v/${slug}/attendance/${aid}/counts.json`) };
}
const publicKey = async (h: Harness) => (await h.call("GET", "/api/public-key")).json.publicKey as string;

describe("1. the public counts view: shape pinned by a schema, no personal data", () => {
  test("a stranger's answers fit the schema and have no title, no place, no name, no flat, no address", async () => {
    const w = await world(); await w.mark("A-1");
    for (const url of [`/api/v/${w.slug}/attendance`, `/api/v/${w.slug}/attendance/${w.aid}`]) {
      const r = await w.h.call("GET", url); expect(r.status).toBe(200);
      expect(check(SCHEMA_VIEW, r.json), url).toEqual([]);
      const s = r.json.session ?? r.json.sessions[0];
      expect(s).not.toHaveProperty("title"); expect(s).not.toHaveProperty("place");
      expect(s.counts).toEqual({ eligible: 2, present: 1 });
      for (const bad of ["Asha", "Bharat", "A-1", "B-2", "sample.example", "Annual", "Club"]) expect(r.text, bad).not.toContain(bad);
    }
  });
  test("the schema itself refuses an extra field and a missing one (it is not vacuous)", async () => {
    const w = await world(); const r = await w.h.call("GET", `/api/v/${w.slug}/attendance/${w.aid}`);
    expect(check(SCHEMA_VIEW, { ...r.json, extra: 1 })).not.toEqual([]);
    expect(check(SCHEMA_VIEW, { list: "x", session: { ...r.json.session, email: "a@sample.example" } })).not.toEqual([]);
    const { counts: _c, ...noCounts } = r.json.session; expect(check(SCHEMA_VIEW, { list: "x", session: noCounts })).not.toEqual([]);
  });
});

describe("2. the signed counts file", () => {
  test("the live file fits the pinned schema, says what the public view says, and verifies with the pinned key", async () => {
    const w = await world(); await w.mark("A-1");
    const f = await w.file(); expect(f.status).toBe(200);
    expect(check(SCHEMA_FILE, f.json)).toEqual([]); expect(isCountsFile(f.json)).toBe(true);
    const view = (await w.h.call("GET", `/api/v/${w.slug}/attendance/${w.aid}`)).json.session;
    expect(f.json.body).toMatchObject({ listSlug: w.slug, sessionId: w.aid, startsAt: view.startsAt, mode: view.mode, status: "open", closedAt: null, counts: view.counts, issuedAt: w.h.clock.now });
    const pub = await publicKey(w.h);
    expect(await verifyCountsFile(f.json, pub, { listSlug: w.slug, sessionId: w.aid }, { now: w.h.clock.now })).toMatchObject({ ok: true });
    expect(await verifyMessage(pub, COUNTS_DOMAIN + canonical(f.json.body), f.json.signature.sig)).toBe(true);
  });
  test("no name, address, flat, title or place, and no key, in the file", async () => {
    const w = await world(); await w.mark("A-1");
    const t = (await w.file()).text;
    for (const bad of ["Asha", "Bharat", "A-1", "B-2", "@", "sample.example", "Annual", "Club", "publicKey", "keyId", "Seed"]) expect(t, bad).not.toContain(bad);
  });
  test("a closed session's file is final: closed, closedAt set, and the counts do not move after a later request", async () => {
    const w = await world(); await w.mark("A-1");
    await w.h.call("POST", `/api/lists/${w.sid}/attendance/sessions/${w.aid}/close`, {}, w.jar);
    const a = (await w.file()).json, b = (await w.file()).json;
    expect(a.body.status).toBe("closed"); expect(a.body.closedAt).toBeNumber(); expect(a.body.counts).toEqual(b.body.counts);
    const pub = await publicKey(w.h);
    expect(await verifyCountsFile(a, pub, { listSlug: w.slug, sessionId: w.aid }, { now: w.h.clock.now + 86_400_000, requireClosed: true })).toMatchObject({ ok: true });
  });
  test("the example in docs/ is the exact output of the pinned format, verifies with its published key, and fits the schema", async () => {
    const onDisk = JSON.parse(readFileSync("docs/counts-file-v1.example.json", "utf8"));
    expect(onDisk).toEqual(await exampleFile());
    expect(check(SCHEMA_FILE, onDisk)).toEqual([]);
    const k = await exampleKey(); expect(readFileSync("docs/OUTBOUND.md", "utf8")).toContain(k.pub);
    expect(await verifyCountsFile(onDisk, k.pub, { listSlug: EXAMPLE_BODY.listSlug, sessionId: EXAMPLE_BODY.sessionId }, { now: EXAMPLE_BODY.issuedAt + 1000 })).toMatchObject({ ok: true });
  });
  test("the schema and the reader agree on what is a file (the same mutations are refused by both)", async () => {
    const good = await exampleFile(); const muts: Array<(f: any) => void> = [
      (f) => { f.extra = 1; }, (f) => { f.body.publicKey = "x"; }, (f) => { delete f.body.counts; }, (f) => { f.body.counts.eligible = -1; }, (f) => { f.body.counts.present = 1.5; },
      (f) => { f.body.mode = "phone"; }, (f) => { f.body.listSlug = "XYZ"; }, (f) => { f.body.sessionId = "x"; }, (f) => { f.signature.alg = "RS256"; }, (f) => { f.signature.sig = "short"; },
      (f) => { f.body.format = "attendance-counts/2"; }, (f) => { f.signature.keyId = "k"; }, (f) => { f.body.startsAt = "tomorrow"; },
    ];
    for (const [i, m] of muts.entries()) { const f = structuredClone(good); m(f); expect(check(SCHEMA_FILE, f), "schema " + i).not.toEqual([]); expect(isCountsFile(f), "reader " + i).toBe(false); }
    const bad = structuredClone(good) as any; bad.body.status = "closed"; expect(isCountsFile(bad)).toBe(false);   // closed with no closedAt
  });
  test("the reader refuses: a changed number, another key, a key put inside the file, another list or session, an old file, a file from the future, an open file when closed is required, and the domain of an audit line", async () => {
    const k = await exampleKey(); const good = await exampleFile(); const exp = { listSlug: EXAMPLE_BODY.listSlug, sessionId: EXAMPLE_BODY.sessionId }; const now = EXAMPLE_BODY.issuedAt + 1000;
    const v = (f: unknown, o: Partial<{ now: number; maxAgeMs: number; requireClosed: boolean }> = {}, e = exp, pub = k.pub) => verifyCountsFile(f, pub, e, { now, ...o });
    const t = structuredClone(good) as any; t.body.counts.present = 119; expect(await v(t)).toEqual({ ok: false, reason: "signature" });
    expect(await v(good, {}, exp, await publicKeyOther())).toEqual({ ok: false, reason: "signature" });
    const withKey = { ...structuredClone(good), publicKey: k.pub }; expect(await v(withKey)).toEqual({ ok: false, reason: "shape" });
    expect(await v(good, {}, { ...exp, listSlug: "ffffffffffffffff" })).toEqual({ ok: false, reason: "wrong_list" });
    expect(await v(good, {}, { ...exp, sessionId: "att_ffffffffffffffffff" })).toEqual({ ok: false, reason: "wrong_session" });
    expect(await v(good, { now: EXAMPLE_BODY.issuedAt + 6 * 60_000 })).toEqual({ ok: false, reason: "too_old" });
    expect(await v(good, { now: EXAMPLE_BODY.issuedAt - 6 * 60_000 })).toEqual({ ok: false, reason: "from_the_future" });
    expect(await v(good, { requireClosed: true })).toEqual({ ok: false, reason: "not_closed" });
    for (const junk of [null, 5, "x", [], {}]) expect(await v(junk)).toEqual({ ok: false, reason: "shape" });
    // a signature made over the bare canonical text (no domain line) is not accepted
    const { signMessage } = await import("../src/vendor/crypto");
    const bare = structuredClone(good) as any; bare.signature.sig = await signMessage(k.priv, canonical(good.body)); expect(await v(bare)).toEqual({ ok: false, reason: "signature" });
    const audit = structuredClone(good) as any; audit.signature.sig = await signMessage(k.priv, `attendance/sig/v1\n${EXAMPLE_BODY.sessionId}\n1\n` + canonical(good.body)); expect(await v(audit)).toEqual({ ok: false, reason: "signature" });
  });
  test("a file for one session is refused by the reader as another session's; the route gives 404 for another list's session id and for junk, 410 for an erased list", async () => {
    const w = await world(); const other = await newList(w.h, { email: "second@sample.example" });
    expect((await w.h.call("GET", `/api/v/${other.slug}/attendance/${w.aid}/counts.json`)).status).toBe(404);
    expect((await w.h.call("GET", `/api/v/${w.slug}/attendance/att_nope/counts.json`)).status).toBe(404);
    expect((await w.h.call("GET", `/api/v/ffffffffffffffff/attendance/${w.aid}/counts.json`)).status).toBe(404);
    const f = (await w.file()).json; const pub = await publicKey(w.h);
    expect(await verifyCountsFile(f, pub, { listSlug: other.slug, sessionId: w.aid }, { now: w.h.clock.now })).toEqual({ ok: false, reason: "wrong_list" });
    await commit(w.h.env, w.sid, eraseListStatements(w.h.env, w.sid, w.h.clock.now), "attendance.list_erased", await staffActor(w.h.env, "organizer@sample.example", "organizer"), { people: 3 }, w.h.clock.now);
    const x = await w.file(); expect([x.status, x.json.code]).toEqual([410, "erased"]);
  });
});
async function publicKeyOther() { const { generateSigningKey } = await import("../src/vendor/crypto"); return (await generateSigningKey()).publicKeyRaw; }

describe("3. the public key", () => {
  test("GET /api/public-key gives this product's key and its id; it is not the Voter List key, and it verifies the live file", async () => {
    const w = await world(); const r = await w.h.call("GET", "/api/public-key");
    expect(r.status).toBe(200); expect(r.json).toMatchObject({ algorithm: "Ed25519" });
    expect(r.json.publicKey).toMatch(/^[A-Za-z0-9_-]{43}$/); expect(r.json.keyId).toMatch(/^[0-9a-f]{16}$/);
    expect(r.json.publicKey).not.toBe(w.h.k.pub);
    expect(Object.keys(r.json).sort()).toEqual(["algorithm", "keyId", "publicKey"]);
    expect(r.text).not.toMatch(/PRIVATE|pkcs8/i); expect(r.text).not.toContain(w.h.env.SIGNING_KEY);
  });
  test("a server with no usable signing key says 503, not 500 and not an unsigned file", async () => {
    const w = await world(); w.h.env.SIGNING_KEY = "not-a-key";
    expect((await w.h.call("GET", "/api/public-key")).status).toBe(503);
    const f = await w.file(); expect([f.status, f.json.code]).toEqual([503, "signing_unavailable"]); expect(f.text).not.toContain("signature");
  });
});

describe("4. cache rules of the public view (ported from attendance-round8 block 3, assertions kept; the file follows the same rule)", () => {
  const cacheOf = (r: { headers: Headers }) => String(r.headers.get("cache-control"));
  test("no cookie: public for 30 seconds; any cookie, a voter on the list, a staff cookie: private, no-store; always Vary: Cookie; the cookie-less answer afterwards is public again", async () => {
    const w = await world(); const urls = [`/api/v/${w.slug}/attendance`, `/api/v/${w.slug}/attendance/${w.aid}`, `/api/v/${w.slug}/attendance/${w.aid}/counts.json`];
    for (const u of urls) { const r = await w.h.call("GET", u); expect(cacheOf(r), u).toBe("public, max-age=30"); expect(String(r.headers.get("vary")).toLowerCase()).toContain("cookie"); }
    const stranger = await w.h.member(w.slug, "asha@sample.example");
    const askers: Array<[string, any, Record<string, string>]> = [["unrelated cookie", {}, { cookie: "theme=dark" }], ["wrong code cookie", { attm: "00ff" }, {}], ["staff", w.jar, {}], ["voter", stranger, {}]];
    for (const [who, jar, hd] of askers) for (const u of urls) { const r = await w.h.call("GET", u, undefined, jar, hd); expect(r.status, who + u).toBe(200); expect(cacheOf(r), who + u).toBe("private, no-store"); expect(String(r.headers.get("vary")).toLowerCase()).toContain("cookie"); }
    expect(cacheOf(await w.h.call("GET", urls[0]!))).toBe("public, max-age=30");
  });
  test("a voter's answer with the title and place is never the cacheable one; the cacheable one never holds them", async () => {
    const w = await world(); const v = await w.h.member(w.slug, "asha@sample.example"); const u = `/api/v/${w.slug}/attendance/${w.aid}`;
    const mine = await w.h.call("GET", u, undefined, v); expect(mine.json.session.title).toBe("Annual meeting"); expect(cacheOf(mine)).toBe("private, no-store");
    const open = await w.h.call("GET", u); expect(cacheOf(open)).toBe("public, max-age=30"); expect(open.text).not.toContain("Annual");
  });
  test("other answers stay no-store: the key route, errors, the erased list", async () => {
    const w = await world(); expect(cacheOf(await w.h.call("GET", `/api/v/${w.slug}/attendance/att_nope`))).toBe("no-store");
    expect(cacheOf(await w.ask("A-1", "asha@sample.example"))).toBe("no-store");
  });
});

describe("5. is this person present (service key)", () => {
  test("right key: true for a marked person, false for a person with no mark; the flat and address are matched the way the list matches them", async () => {
    const w = await world(); await w.mark("A-1");
    expect((await w.ask("A-1", "asha@sample.example")).json).toEqual({ present: true });
    expect((await w.ask("a 1", "  ASHA@Sample.Example ")).json).toEqual({ present: true });
    expect((await w.ask("B-2", "bharat@sample.example")).json).toEqual({ present: false });
  });
  test("a person who is not on the list gets exactly the answer of a person with no mark (no enumeration of the list), and so do bad addresses and flats", async () => {
    const w = await world(); await w.mark("A-1");
    const a = await w.ask("B-2", "bharat@sample.example");
    for (const [u, e] of [["Z-9", "nobody@sample.example"], ["A-1", "bharat@sample.example"], ["", "asha@sample.example"], ["A-1", "not an address"], ["A-1", ""]] as const) { const x = await w.ask(u, e); expect([u, e, x.status, x.text]).toEqual([u, e, a.status, a.text]); }
    // the person is on the list but may not attend (the seed) and nobody is marked: false, not a different answer
    expect((await w.ask("SEED-0", "list.seed@sample.example")).json).toEqual({ present: false });
  });
  test("the route does not exist unless a key of at least 32 characters is set: 404 for every kind of call, also with the right header", async () => {
    for (const extra of [{}, { SERVICE_KEY: "" }, { SERVICE_KEY: "short-key" }, { SERVICE_KEY: "x".repeat(31) }]) {
      const w = await world(extra as Record<string, string>);
      for (const hd of [AUTH, { authorization: "Bearer " + ((extra as any).SERVICE_KEY ?? "") }, {}]) { const r = await w.present({ listSlug: w.slug, sessionId: w.aid, unit: "A-1", email: "asha@sample.example" }, hd as any); expect([r.status, r.json.code]).toEqual([404, "not_found"]); }
      expect(w.h.raw.query("SELECT COUNT(*) AS n FROM audit_entries WHERE type = 'attendance.present_checked'").get()).toEqual({ n: 0 });
    }
  });
  test("POST only: GET, PUT, DELETE, HEAD answer 404; no write without x-att; a cookie is not a key", async () => {
    const w = await world();
    expect((await w.h.call("GET", "/api/service/present", undefined, undefined, AUTH)).status).toBe(404);
    expect((await w.h.call("PUT", "/api/service/present", {}, undefined, AUTH)).status).toBe(404);
    expect((await w.h.call("POST", "/api/service/present", { listSlug: w.slug }, undefined, { ...AUTH, "x-att": "0" })).status).toBe(403);
    expect((await w.present({ listSlug: w.slug, sessionId: w.aid, unit: "A-1", email: "asha@sample.example" }, {}, w.jar)).status).toBe(401);   // organizer cookie, no key
    expect(routeTable().filter((r) => r.re.test("/api/service/present")).map((r) => r.method)).toEqual(["POST"]);
  });
  test("a wrong, missing, malformed, near-miss or longer key is 401 and writes nothing", async () => {
    const w = await world();
    const bads: Array<Record<string, string>> = [{}, { authorization: "" }, { authorization: "Bearer " }, { authorization: "Bearer wrong" }, { authorization: "Bearer " + KEY + "x" }, { authorization: "Bearer " + KEY.slice(0, -1) },
      { authorization: KEY }, { authorization: "Basic " + KEY }, { authorization: "bearer " + KEY }, { authorization: "Bearer  " + KEY }, { "x-service-key": KEY }, { authorization: "Bearer " + "A".repeat(10_000) }];
    for (const hd of bads) { const r = await w.present({ listSlug: w.slug, sessionId: w.aid, unit: "A-1", email: "asha@sample.example" }, hd); expect([JSON.stringify(hd).slice(0, 40), r.status, r.json?.code]).toEqual([JSON.stringify(hd).slice(0, 40), 401, "service_key"]); }
    expect(w.h.raw.query("SELECT COUNT(*) AS n FROM audit_entries WHERE type = 'attendance.present_checked'").get()).toEqual({ n: 0 });
  });
  test("wrong keys are counted before they are judged: 10 from one place, then even the right key is refused from that place for the hour; another place and the next hour are fine; a right key gives nothing back to a thief", async () => {
    const w = await world(); const body = { listSlug: w.slug, sessionId: w.aid, unit: "A-1", email: "asha@sample.example" }; const ip = (n: string) => ({ "cf-connecting-ip": n });
    for (let i = 0; i < BAD_KEY_PER_HOUR; i++) expect((await w.present(body, { authorization: "Bearer bad" + i, ...ip("203.0.113.5") })).status).toBe(401);
    for (const hd of [{ authorization: "Bearer bad", ...ip("203.0.113.5") }, { ...AUTH, ...ip("203.0.113.5") }]) { const r = await w.present(body, hd); expect([r.status, r.json.code]).toEqual([429, "rate_limited"]); }
    expect((await w.present(body, { ...AUTH, ...ip("203.0.113.6") })).status).toBe(200);
    w.h.clock.now += 3_600_001; expect((await w.present(body, { ...AUTH, ...ip("203.0.113.5") })).status).toBe(200);
    // good calls do not use up the wrong-key allowance
    for (let i = 0; i < 12; i++) expect((await w.present(body, { ...AUTH, ...ip("203.0.113.7") })).status).toBe(200);
    expect((await w.present(body, { authorization: "Bearer bad", ...ip("203.0.113.7") })).status).toBe(401);
  });
  test("one place may make 600 calls an hour, the 601st is 429 (the counter is set to 599 first, so the test stays fast)", async () => {
    const w = await world(); const body = { listSlug: w.slug, sessionId: w.aid, unit: "A-1", email: "asha@sample.example" }; const ip = "203.0.113.50";
    const key = (await (await import("../src/auth")).ipKey(w.h.env, ip));
    for (let i = 0; i < PRESENT_PER_HOUR - 1; i++) w.h.raw.query("INSERT INTO rate_hits (k, ts) VALUES (?, ?)").run(`svc:${key}`, w.h.clock.now);
    expect((await w.present(body, { ...AUTH, "cf-connecting-ip": ip })).status).toBe(200);
    const r = await w.present(body, { ...AUTH, "cf-connecting-ip": ip }); expect([r.status, r.json.code]).toEqual([429, "rate_limited"]);
    expect(w.h.raw.query("SELECT COUNT(*) AS n FROM rate_hits WHERE k LIKE 'svc%' AND k LIKE '%@%'").get()).toEqual({ n: 0 });
  });
  test("bad input: unknown, other-list and malformed ids are 404 or 400; an erased list is 410; a large body is 413; nothing from the request is echoed", async () => {
    const w = await world(); const other = await newList(w.h, { email: "second@sample.example" });
    const ok = { listSlug: w.slug, sessionId: w.aid, unit: "A-1", email: "asha@sample.example" };
    expect((await w.present({ ...ok, listSlug: other.slug })).status).toBe(404);          // this session is not in that list
    expect((await w.present({ ...ok, sessionId: "att_ffffffffffffffffff" })).status).toBe(404);
    expect((await w.present({ ...ok, listSlug: "ffffffffffffffff" })).status).toBe(404);
    for (const bad of [{ ...ok, listSlug: 5 }, { ...ok, sessionId: "x' OR 1=1" }, { ...ok, unit: 7 }, { ...ok, email: { a: 1 } }, { ...ok, unit: "x".repeat(201) }, { ...ok, listSlug: undefined }]) { const r = await w.present(bad); expect([r.status, r.json.code]).toEqual([400, "bad_request"]); }
    expect((await w.h.call("POST", "/api/service/present", "[1]", undefined, AUTH)).status).toBe(400);
    expect((await w.h.call("POST", "/api/service/present", "{not json", undefined, AUTH)).status).toBe(400);
    expect((await w.present({ ...ok, unit: "x".repeat(5000) })).status).toBe(413);
    const r = await w.present({ ...ok, sessionId: "att_ffffffffffffffffff" }); expect(r.text).not.toContain("asha"); expect(r.text).not.toContain("ffff");
    await commit(w.h.env, w.sid, eraseListStatements(w.h.env, w.sid, w.h.clock.now), "attendance.list_erased", await staffActor(w.h.env, "organizer@sample.example", "organizer"), { people: 3 }, w.h.clock.now);
    const e = await w.present(ok); expect([e.status, e.json.code]).toEqual([410, "erased"]);
  });
  test("every answered call is one signed audit line with private codes only (no address, name, flat, title or place); the chain verifies; nothing is mailed", async () => {
    const w = await world(); await w.mark("A-1"); const mails = sent.length; const outbox = w.h.raw.query("SELECT COUNT(*) AS n FROM mail_outbox").get() as { n: number };
    await w.ask("A-1", "asha@sample.example"); await w.ask("Z-9", "nobody@sample.example");
    const entries = (await auditAll(w.h.env, w.sid)).filter((e) => e.entry.type === "attendance.present_checked");
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => (e.entry.payload as any).present)).toEqual([true, false]);
    for (const e of entries) { expect(e.entry.actor).toEqual({ system: true }); expect((e.entry.payload as any).asked).toMatch(/^p_[0-9a-f]{12}$/); expect(Object.keys(e.entry.payload).sort()).toEqual(["asked", "present", "session"]); }
    const text = entryText(entries); for (const bad of ["@", "sample.example", "Asha", "Bharat", "A-1", "Z-9", "nobody", "Annual", "Club"]) expect(text, bad).not.toContain(bad);
    expect(w.h.raw.query("SELECT COUNT(*) AS n FROM audit_entries WHERE entry_json LIKE '%@%' OR type LIKE '%@%'").get()).toEqual({ n: 0 });
    expect((await verifyAudit(w.h.env, w.sid)).ok).toBe(true);
    expect(sent.length).toBe(mails); expect(w.h.raw.query("SELECT COUNT(*) AS n FROM mail_outbox").get()).toEqual(outbox);
  });
  test("the key is read nowhere else: it is not in an answer, a header or the audit chain; the route writes no mark and changes no count", async () => {
    const w = await world(); const before = (await w.h.call("GET", `/api/v/${w.slug}/attendance/${w.aid}`)).json.session.counts;
    const r = await w.ask("A-1", "asha@sample.example");
    expect(r.text).not.toContain(KEY); expect(JSON.stringify([...r.headers])).not.toContain(KEY);
    expect((await w.h.call("GET", `/api/v/${w.slug}/attendance/${w.aid}`)).json.session.counts).toEqual(before);
    expect(entryText(await auditAll(w.h.env, w.sid))).not.toContain(KEY);
  });
});
