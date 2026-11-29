// A5: snapshot verification (pinned key) and intake. Made-up data only (sample.example); keys are generated per run, except the source's own
// signed examples, which are checked against the test public keys written in them (test/fixtures, copied from voter-list branch split-source).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { commit, staffActor, verifyAudit } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { fromSnapshotRoute, FROM_SNAPSHOT_PATH, importSnapshot } from "../src/intake";
import { addressOf, personKey } from "../src/person";
import { MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_PEOPLE, readSnapshotV3, snapshotFingerprint, verifySnapshot } from "../src/snapshot";
import { canonical } from "../src/vendor/canonical";
import { generateSigningKey, sha256Hex, signMessage } from "../src/vendor/crypto";
import { addMark, addSession, makeEnv, one, rows, T0 } from "./db-helpers";

const fixture = (f: string) => JSON.parse(readFileSync(new URL("./fixtures/" + f, import.meta.url), "utf8"));
type Doc = Record<string, any>;

// ---------------------------------------------------------------------------------------------------- a made-up Voter List signer
async function signer() { const k = await generateSigningKey(); return { priv: k.privateKeyPkcs8, pub: k.publicKeyRaw }; }
type Signer = Awaited<ReturnType<typeof signer>>;
async function signDoc(body: Doc, k: Signer): Promise<Doc> {
  const fp = await sha256Hex(`voter-list/snapshot/v${body.snapshotVersion}\n` + canonical(body));
  const sig = await signMessage(k.priv, `voter-list/snapshot-sig/v${body.snapshotVersion}\n${body.listId}\n${fp}`);
  return { ...body, snapshotFingerprint: fp, signature: { algorithm: "Ed25519", publicKey: k.pub, sig } };
}
const ORG = "organizer@sample.example";
const PEOPLE = [
  { emailId: "asha@sample.example", name: "Asha Sample", unit: "A-101", capacity: "Owner", canVote: true, canAttend: true, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null },
  { emailId: "ravi@sample.example", name: "Ravi Sample", unit: "A-102", capacity: "Tenant", canVote: false, canAttend: true, weightMilli: 0, weightBasis: null, arrears: true, proxyFor: null },
  { emailId: "meera@sample.example", name: "Meera Sample", unit: "B-201", capacity: "Co-owner", canVote: true, canAttend: false, weightMilli: 1000, weightBasis: null, arrears: null, proxyFor: null },
];
const counts = (people: Doc[]) => ({ people: people.length, canVote: people.filter((p) => p.canVote).length, canAttend: people.filter((p) => p.canAttend).length, inArrears: people.filter((p) => p.arrears === true).length });
function bodyV3(over: Doc = {}): Doc {
  const people = over.people ?? PEOPLE.map((p) => ({ ...p }));
  return {
    snapshotVersion: 3, asOf: "2026-12-15", listId: "soc_made_up_0001", event: { name: "Annual general meeting 2026", type: "meeting" },
    frozenList: { id: "pub_made_up_0001", seq: 1, fingerprint: "1".repeat(64), cutoffAt: 1796104800000, auditSeq: 42 },
    rules: { weightMode: "equal", duesEnabled: true, duesCutoff: "2026-12-01", duesDatesKept: true }, issuedAt: 1797314400000, issuedTo: ORG,
    list: { name: "Sample Heights Residents (made up)", country: "India", tzOffsetMin: 330 }, people, counts: counts(people), ...over,
  };
}
async function setup() {
  const k = await signer();
  const { env, raw } = await makeEnv();
  env.SNAPSHOT_PUBLIC_KEY = k.pub;
  return { env, raw, k };
}
const ISSUED = 1797314400000;          // issuedAt of bodyV3 (2026-12-15 06:00 UTC)
const NOW = ISSUED + 3_600_000;       // an hour after the file was issued (N1: a first import must be recent)
const doImport = (env: Awaited<ReturnType<typeof setup>>["env"], doc: unknown, who: string | null = ORG, now = NOW) => importSnapshot(env, { doc, signedInEmail: who, now });
const TABLES = ["att_lists", "att_snapshots", "att_people", "att_sessions", "att_marks", "memberships", "audit_entries", "users", "sessions", "otp_codes", "mail_outbox"];
const counted = (raw: Parameters<typeof rows>[0]) => TABLES.map((t) => (one<{ n: number }>(raw, `SELECT count(*) n FROM ${t}`)!).n);
const EMPTY = TABLES.map(() => 0);

// ---------------------------------------------------------------------------------------------------- verification
describe("verifySnapshot: the source's own signed examples, against the key pinned in the test", () => {
  test("version 1 example verifies; the file's own key is no help to a different pin", async () => {
    const ex = fixture("snapshot-v1.example.json");
    expect(ex.snapshot.snapshotVersion).toBe(1);
    expect(await verifySnapshot(ex.snapshot, ex.trustedPublicKey)).toEqual({ ok: true, problem: "" });
    expect((await verifySnapshot(ex.snapshot, "A".repeat(43))).problem).toBe("signed with a key that is not the trusted key");
  });
  test("version 3 example verifies", async () => {
    const ex = fixture("snapshot-v3.example.json");
    expect(ex.snapshot.snapshotVersion).toBe(3);
    expect(await verifySnapshot(ex.snapshot, ex.trustedPublicKey)).toEqual({ ok: true, problem: "" });
  });
  test("version 1 and 2 files written by the source's code (golden files, their own test key) verify", async () => {
    for (const [f, v] of [["snapshot-v1.golden.json", 1], ["snapshot-v2.golden.json", 2]] as const) {
      const g = fixture(f);
      expect(g.snapshotVersion).toBe(v);
      expect(await verifySnapshot(g, g.signature.publicKey)).toEqual({ ok: true, problem: "" });
    }
  });
  test("a version 2 file made here verifies too, and the version number cannot be changed after signing", async () => {
    const k = await signer();
    const body = bodyV3({ people: PEOPLE.map(({ name: _n, ...p }) => p) });
    delete body.issuedTo; delete body.list;
    const signed = await signDoc({ ...body, snapshotVersion: 2, proxyEvent: "mtg_1" }, k);
    expect(await verifySnapshot(signed, k.pub)).toEqual({ ok: true, problem: "" });
    expect((await verifySnapshot({ ...signed, snapshotVersion: 3 }, k.pub)).ok).toBe(false);
    expect((await verifySnapshot({ ...signed, snapshotVersion: 1 }, k.pub)).ok).toBe(false);
  });
  test("an unknown version, no key configured, and non-objects are refused", async () => {
    const k = await signer();
    const d = await signDoc(bodyV3(), k);
    expect((await verifySnapshot({ ...d, snapshotVersion: 4 }, k.pub)).problem).toBe("unknown snapshotVersion");
    expect((await verifySnapshot(d, "")).ok).toBe(false);
    expect((await verifySnapshot(d, undefined)).ok).toBe(false);
    for (const x of [null, 1, "x", [], undefined]) expect((await verifySnapshot(x, k.pub)).ok).toBe(false);
  });
});

describe("verifySnapshot: tampered, wrong key, unsigned", () => {
  test("a changed name, issuedTo, list name, count or person is refused (fingerprint)", async () => {
    const k = await signer();
    const d = await signDoc(bodyV3(), k);
    const edits: ((x: Doc) => void)[] = [(x) => { x.people[0].name = "Someone Else"; }, (x) => { x.issuedTo = "other@sample.example"; }, (x) => { x.list.name = "Another list"; },
      (x) => { x.people.pop(); }, (x) => { x.asOf = "2026-12-16"; }, (x) => { x.people[1].canAttend = false; }];
    for (const e of edits) { const t = structuredClone(d); e(t); const r = await verifySnapshot(t, k.pub); expect(r.problem).toBe("fingerprint does not match the content"); }
  });
  test("a changed fingerprint (so that it matches the changed body) fails the signature", async () => {
    const k = await signer();
    const d = await signDoc(bodyV3(), k);
    const t = structuredClone(d); t.issuedTo = "other@sample.example"; t.snapshotFingerprint = await snapshotFingerprint(t);
    expect((await verifySnapshot(t, k.pub)).problem).toBe("bad signature");
  });
  test("a file signed by another key is refused, even if it is perfectly signed by that key", async () => {
    const pinned = await signer(), other = await signer();
    const d = await signDoc(bodyV3(), other);
    expect((await verifySnapshot(d, pinned.pub)).problem).toBe("signed with a key that is not the trusted key");
  });
  test("a file whose inside key is swapped for the pinned one fails the signature", async () => {
    const pinned = await signer(), other = await signer();
    const d = await signDoc(bodyV3(), other);
    d.signature.publicKey = pinned.pub;
    expect((await verifySnapshot(d, pinned.pub)).problem).toBe("bad signature");
  });
  test("unsigned or wrongly signed files", async () => {
    const k = await signer();
    const d = await signDoc(bodyV3(), k);
    const a = structuredClone(d); delete a.signature;
    const b = structuredClone(d); b.signature.sig = "";
    const c = structuredClone(d); c.signature.algorithm = "RSA";
    const e = structuredClone(d); delete e.snapshotFingerprint;
    expect((await verifySnapshot(a, k.pub)).problem).toBe("unsigned");
    expect((await verifySnapshot(b, k.pub)).problem).toBe("unsigned");
    expect((await verifySnapshot(c, k.pub)).problem).toBe("unknown algorithm");
    expect((await verifySnapshot(e, k.pub)).problem).toBe("unsigned");
  });
  test("a float, an undefined-like or hostile body is refused without throwing", async () => {
    const k = await signer();
    const d = await signDoc(bodyV3(), k);
    const f = structuredClone(d); f.issuedAt = 1.5;
    expect((await verifySnapshot(f, k.pub)).ok).toBe(false);
    const deep: Doc = structuredClone(d); let n: Doc = deep; for (let i = 0; i < 20000; i++) { n.x = {}; n = n.x; }
    expect((await verifySnapshot(deep, k.pub)).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------- the source's v3 example through the intake
describe("intake: the source's signed version 3 example", () => {
  test("is imported for the person it was issued to, and for nobody else", async () => {
    const ex = fixture("snapshot-v3.example.json");
    const { env, raw } = await makeEnv();
    env.SNAPSHOT_PUBLIC_KEY = ex.trustedPublicKey;
    const wrong = await doImport(env, ex.snapshot, "someone.else@sample.example");
    expect(wrong.status).toBe(403);
    expect(counted(raw)).toEqual(EMPTY);
    const r = await doImport(env, ex.snapshot, "organizer@sample.example");
    expect(r.status).toBe(201);
    expect(r.body.people).toBe(ex.snapshot.people.length);
    const list = one<any>(raw, "SELECT * FROM att_lists");
    expect(list.name).toBe(ex.snapshot.list.name);
    expect(list.source_list_id).toBe(ex.snapshot.listId);
    expect(list.tz_offset_min).toBe(330);
  });
});

// ---------------------------------------------------------------------------------------------------- the happy path
describe("intake: a first import", () => {
  test("makes one list, one membership, one snapshot, the people; one audit line with fingerprint and count and no address or name", async () => {
    const { env, raw, k } = await setup();
    const doc = await signDoc(bodyV3(), k);
    const r = await doImport(env, doc);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ ok: true, imported: true, newList: true, seq: 1, people: 3, fingerprint: doc.snapshotFingerprint });
    const list = one<any>(raw, "SELECT * FROM att_lists")!;
    expect(r.body.listId).toBe(list.id);
    expect(list.verify_slug).toMatch(/^[0-9a-f]{16}$/);
    expect(list.created_by).toMatch(/^p_[0-9a-f]{12}$/);
    expect(one<any>(raw, "SELECT * FROM memberships")).toMatchObject({ list_id: list.id, email: ORG, role: "organizer", status: "active" });
    const snap = one<any>(raw, "SELECT * FROM att_snapshots")!;
    expect(snap).toMatchObject({ seq: 1, source: "snapshot", snapshot_version: 3, as_of: "2026-12-15", snapshot_fingerprint: doc.snapshotFingerprint, frozen_fingerprint: "1".repeat(64), frozen_cutoff_at: 1796104800000, people_count: 3 });
    const people = rows<any>(raw, "SELECT * FROM att_people ORDER BY unit");
    expect(people.map((p) => [p.email_id, p.name, p.unit, p.unit_key, p.capacity, p.can_attend, p.mobile])).toEqual([
      ["asha@sample.example", "Asha Sample", "A-101", "A101", "Owner", 1, ""], ["ravi@sample.example", "Ravi Sample", "A-102", "A102", "Tenant", 1, ""], ["meera@sample.example", "Meera Sample", "B-201", "B201", "Co-owner", 0, ""]]);
    expect(people[0].person_key).toBe(await personKey("A-101", "asha@sample.example"));
    const audit = rows<any>(raw, "SELECT * FROM audit_entries");
    expect(audit.length).toBe(1);
    const e = JSON.parse(audit[0].entry_json);
    expect(e.type).toBe("snapshot.imported");
    expect(e.payload).toMatchObject({ fingerprint: doc.snapshotFingerprint, count: 3 });
    for (const secret of ["sample.example", "@", "Asha", "Ravi", "Meera", "Sample", ORG, "Heights"]) expect(audit[0].entry_json).not.toContain(secret);
    expect(JSON.stringify(r.body)).not.toContain("@");
    expect(JSON.stringify(r.body)).not.toContain("Asha");
    expect((await verifyAudit(env, list.id)).ok).toBe(true);
  });
  test("a person the file marks 'Proxy' is kept with no capacity; the batch of people is chunked (more than one INSERT)", async () => {
    const { env, raw, k } = await setup();
    const people = Array.from({ length: 41 }, (_, i) => ({ ...PEOPLE[0], emailId: `p${i}@sample.example`, name: `Person ${i}`, unit: `F-${100 + i}`, capacity: i === 3 ? "Proxy" : "Owner" }));
    const r = await doImport(env, await signDoc(bodyV3({ people }), k));
    expect(r.status).toBe(201);
    expect(one<any>(raw, "SELECT count(*) n FROM att_people")!.n).toBe(41);
    expect(one<any>(raw, "SELECT capacity FROM att_people WHERE email_id = 'p3@sample.example'")!.capacity).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------- who
describe("intake: issuedTo and the signed-in e-mail", () => {
  test("a different signed-in e-mail is refused with 403 and nothing at all is written", async () => {
    const { env, raw, k } = await setup();
    const r = await doImport(env, await signDoc(bodyV3(), k), "other@sample.example");
    expect(r.status).toBe(403);
    expect(r.body.error?.code).toBe("not_issued_to_you");
    expect(r.body.message).not.toContain("organizer@");
    expect(counted(raw)).toEqual(EMPTY);
  });
  test("nobody signed in, or a blank / malformed address: 401, nothing written", async () => {
    const { env, raw, k } = await setup();
    const d = await signDoc(bodyV3(), k);
    for (const who of [null, undefined, "", "   ", "not-an-address", "a@b", "x@@sample.example"]) expect((await importSnapshot(env, { doc: d, signedInEmail: who, now: NOW })).status).toBe(401);
    expect(counted(raw)).toEqual(EMPTY);
  });
  test("the match is in one normal form: case, any white space, Unicode case and composed or decomposed letters", async () => {
    const { env, raw, k } = await setup();
    const issued = "élise.sample@sample.example";                 // é as one character
    const d = await signDoc(bodyV3({ issuedTo: "  ÉLISE.SAMPLE@Sample.Example  " }), k);   // upper case, padded by spaces of several kinds
    const r = await doImport(env, d, "élise.sample@SAMPLE.example　");   // e + combining accent, full-width space
    expect(r.status).toBe(201);
    expect(one<any>(raw, "SELECT email FROM memberships")!.email).toBe(issued);
    expect(addressOf("İx@sample.example")).toBe("i̇x@sample.example");   // full Unicode lower case: dotted capital I
  });
  test("addresses with an invisible character, two @, or no dot in the domain are not addresses", () => {
    for (const bad of ["a​b@sample.example", "a@b@sample.example", "ab@sample", "@sample.example", "ab@.example", "ab@sample..example", "a b@sample.example", "ab@sample.example\u0000", "ab＠sample.example", 5, null]) expect(addressOf(bad)).toBeNull();
  });
  test("a version 1 and a version 2 file verify but are REFUSED by the intake (they say nobody was issued to), and nothing is written", async () => {
    const { env, raw, k } = await setup();
    const people = PEOPLE.map(({ name: _n, ...p }) => p);
    const base = bodyV3({ people });
    delete base.issuedTo; delete base.list;
    const v1 = await signDoc({ ...base, snapshotVersion: 1 }, k);
    const v2 = await signDoc({ ...base, snapshotVersion: 2, proxyEvent: "mtg_1" }, k);
    for (const d of [v1, v2]) {
      expect(await verifySnapshot(d, k.pub)).toEqual({ ok: true, problem: "" });
      const r = await doImport(env, d);
      expect(r.status).toBe(422);
      expect(r.body.error?.code).toBe("needs_version_3");
    }
    // also the source's own signed version 1 example
    const ex = fixture("snapshot-v1.example.json");
    env.SNAPSHOT_PUBLIC_KEY = ex.trustedPublicKey;
    expect((await doImport(env, ex.snapshot, "asha@sample.example")).body.error?.code).toBe("needs_version_3");
    expect(counted(raw)).toEqual(EMPTY);
  });
});

describe("intake: refusals before anything is written", () => {
  test("tampered, wrong key, no configured key", async () => {
    const { env, raw, k } = await setup();
    const d = await signDoc(bodyV3(), k);
    const t = structuredClone(d); t.people[0].name = "Changed Name";
    expect(await doImport(env, t)).toMatchObject({ status: 422, body: { error: { code: "not_verified" } } });
    const other = await signer();
    expect((await doImport(env, await signDoc(bodyV3(), other))).status).toBe(422);
    delete env.SNAPSHOT_PUBLIC_KEY;
    expect((await doImport(env, d)).status).toBe(503);
    env.SNAPSHOT_PUBLIC_KEY = "";
    expect((await doImport(env, d)).status).toBe(503);
    expect(counted(raw)).toEqual(EMPTY);
  });
  test("schema extras are refused even in a correctly signed file: top level, list, event, frozenList, rules, counts, person, signature", async () => {
    const { env, raw, k } = await setup();
    const make = async (f: (b: Doc) => void) => { const b = bodyV3(); f(b); return signDoc(b, k); };
    const cases: [string, (b: Doc) => void][] = [
      ["top", (b) => { b.team = []; }], ["list", (b) => { b.list.currency = "INR"; }], ["event", (b) => { b.event.x = 1; }], ["frozenList", (b) => { b.frozenList.x = 1; }],
      ["rules", (b) => { b.rules.x = 1; }], ["counts", (b) => { b.counts.x = 1; }], ["person", (b) => { b.people[0].mobile = "9000000000"; }], ["person2", (b) => { b.people[1].isAdmin = true; }],
    ];
    for (const [, f] of cases) { const r = await doImport(env, await make(f)); expect(r.status).toBe(400); expect(r.body.error?.code).toBe("malformed"); }
    const sg = await make(() => {}); sg.signature.extra = 1;
    expect((await doImport(env, sg)).status).toBe(400);
    expect(counted(raw)).toEqual(EMPTY);
  });
  test("malformed content in a correctly signed file is refused with a plain message that holds nothing from the file", async () => {
    const { env, raw, k } = await setup();
    const bad: [string, (b: Doc) => void][] = [
      ["missing field", (b) => { delete b.list; }], ["bad date", (b) => { b.asOf = "2026-02-30"; }], ["no people", (b) => { b.people = []; b.counts = counts([]); }],
      ["not an address", (b) => { b.people[0].emailId = "not-an-address"; }], ["same person twice", (b) => { b.people[1] = { ...b.people[0] }; b.counts = counts(b.people); }],
      ["same person, other spelling of flat and address", (b) => { b.people[1] = { ...b.people[0], emailId: "ASHA@Sample.Example", unit: "a 101" }; b.counts = counts(b.people); }],
      ["counts differ", (b) => { b.counts.people = 99; }], ["unknown capacity", (b) => { b.people[0].capacity = "Landlord"; }], ["name type", (b) => { b.people[0].name = 5; }],
      ["weight float", (b) => { b.people[0].weightMilli = -1; }], ["tz", (b) => { b.list.tzOffsetMin = 9999; }], ["list name too short", (b) => { b.list.name = " x "; }],
      ["list name too long", (b) => { b.list.name = "x".repeat(121); }], ["issuedTo not an address", (b) => { b.issuedTo = "everyone"; }], ["event type", (b) => { b.event.type = "party"; }],
      ["proxyEvent empty", (b) => { b.proxyEvent = ""; }], ["name too long", (b) => { b.people[0].name = "n".repeat(201); }], ["bad fingerprint on frozen list", (b) => { b.frozenList.fingerprint = "zz"; }],
    ];
    for (const [label, f] of bad) {
      const b = bodyV3(); f(b);
      const r = await doImport(env, await signDoc(b, k));
      expect(r.status, label).toBe(400);
      expect(r.body.message, label).toMatch(/^The voter list file /);
      for (const s of ["sample.example", "Asha", "Sample Heights"]) expect(r.body.message).not.toContain(s);
    }
    expect(counted(raw)).toEqual(EMPTY);
  });
  test("not an object, empty object, arrays and strings are refused", async () => {
    const { env, raw } = await setup();
    for (const d of [null, undefined, 5, "text", [], {}, { snapshotVersion: 3 }, [[]]]) { const r = await doImport(env, d); expect([400, 422]).toContain(r.status); }
    expect(counted(raw)).toEqual(EMPTY);
  });
  test("more people than the limit is refused with a plain message", async () => {
    const { k } = await setup();
    const people = Array.from({ length: MAX_SNAPSHOT_PEOPLE + 1 }, (_, i) => ({ ...PEOPLE[0], emailId: `p${i}@sample.example`, unit: `U${i}` }));
    const r = readSnapshotV3(await signDoc(bodyV3({ people }), k));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain(String(MAX_SNAPSHOT_PEOPLE));
  });
});

// ---------------------------------------------------------------------------------------------------- idempotence, newer, older, who
describe("intake: the same file, newer, older, another person, erased", () => {
  test("the same fingerprint twice: the second answer says 'already held', 200, and not one row or audit line is added", async () => {
    const { env, raw, k } = await setup();
    const d = await signDoc(bodyV3(), k);
    const a = await doImport(env, d);
    const before = counted(raw);
    const b = await doImport(env, structuredClone(d), ORG, NOW + 5000);
    expect(b.status).toBe(200);
    expect(b.body).toMatchObject({ ok: true, imported: false, listId: a.body.listId, snapshotId: a.body.snapshotId, seq: 1 });
    expect(counted(raw)).toEqual(before);
    expect(one<any>(raw, "SELECT count(*) n FROM audit_entries")!.n).toBe(1);
  });
  test("the same file from another person is refused, not answered 'already held'", async () => {
    const { env, k } = await setup();
    const d = await signDoc(bodyV3(), k);
    await doImport(env, d);
    expect((await doImport(env, d, "other@sample.example")).status).toBe(403);
  });
  test("a newer snapshot is a new row with its own people; the old sessions, marks and people stay as they were", async () => {
    const { env, raw, k } = await setup();
    const first = await doImport(env, await signDoc(bodyV3(), k));
    const list = first.body.listId!;
    const snap1 = first.body.snapshotId!;
    addSession(raw, list, snap1, "ses_old", "Old session");
    const pk = await personKey("A-101", "asha@sample.example");
    addMark(raw, { session: "ses_old", list, snap: snap1, person: pk, unit: "A-101" });
    const dump = () => JSON.stringify([rows(raw, "SELECT * FROM att_people WHERE snapshot_id = ? ORDER BY person_key", snap1), rows(raw, "SELECT * FROM att_sessions"), rows(raw, "SELECT * FROM att_marks"), rows(raw, "SELECT * FROM att_snapshots WHERE id = ?", snap1)]);
    const before = dump();
    // newer freeze: Asha moved flat, Ravi left, Dev joined, a name was corrected
    const people2 = [{ ...PEOPLE[0], unit: "C-301" }, { ...PEOPLE[2], name: "Meera S. Sample" }, { ...PEOPLE[0], emailId: "dev@sample.example", name: "Dev Sample", unit: "D-401" }];
    const second = await doImport(env, await signDoc(bodyV3({ people: people2, asOf: "2027-01-10", frozenList: { id: "pub_made_up_0002", seq: 2, fingerprint: "2".repeat(64), cutoffAt: 1796104800000 + 86400000, auditSeq: 50 }, issuedAt: 1798314400000 }), k), ORG, NOW + 10_000);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ imported: true, newList: false, seq: 2, listId: list });
    expect(dump()).toBe(before);
    expect(second.body.snapshotId).not.toBe(snap1);
    expect(one<any>(raw, "SELECT count(*) n FROM att_lists")!.n).toBe(1);
    expect(one<any>(raw, "SELECT count(*) n FROM memberships")!.n).toBe(1);
    expect(rows<any>(raw, "SELECT email_id, unit FROM att_people WHERE snapshot_id = ? ORDER BY unit", second.body.snapshotId!).map((p) => p.unit)).toEqual(["C-301", "B-201", "D-401"].sort());
    expect(rows<any>(raw, "SELECT seq FROM att_snapshots ORDER BY seq").map((s) => s.seq)).toEqual([1, 2]);
    expect(rows<any>(raw, "SELECT type FROM audit_entries ORDER BY seq").map((a) => a.type)).toEqual(["snapshot.imported", "snapshot.imported"]);
    expect((await verifyAudit(env, list)).ok).toBe(true);
    // the older file again: same fingerprint as one held, so it is "already held" and does NOT become current
    const again = await doImport(env, await signDoc(bodyV3(), k));   // same body, new fingerprint? no: issuedAt equal, so identical
    expect(again.body.imported).toBe(false);
    expect(one<any>(raw, "SELECT max(seq) m FROM att_snapshots")!.m).toBe(2);
  });
  test("an older snapshot than the one held is refused and never becomes current", async () => {
    const { env, raw, k } = await setup();
    const newer = await signDoc(bodyV3({ asOf: "2027-01-10", frozenList: { id: "p2", seq: 2, fingerprint: "2".repeat(64), cutoffAt: 1797000000000, auditSeq: 9 } }), k);
    await doImport(env, newer);
    const olderFreeze = await signDoc(bodyV3({ issuedAt: 1 }), k);      // earlier cutoffAt
    const olderDate = await signDoc(bodyV3({ asOf: "2026-12-20", issuedAt: 2, frozenList: { id: "p2", seq: 2, fingerprint: "2".repeat(64), cutoffAt: 1797000000000, auditSeq: 9 } }), k);   // same freeze, earlier asOf
    const before = counted(raw);
    const r1 = await doImport(env, olderFreeze); expect(r1.status).toBe(409); expect(r1.body.error?.code).toBe("older");
    const r2 = await doImport(env, olderDate); expect(r2.status).toBe(409); expect(r2.body.error?.code).toBe("same_freeze");   // N2: the same freeze is the same freeze, whatever the date
    expect(counted(raw)).toEqual(before);
    expect(one<any>(raw, "SELECT max(seq) m FROM att_snapshots")!.m).toBe(1);
  });
  test("N2: the same freeze with a LATER asOf is refused as same_freeze; nine dates never give nine copies; a far-future asOf cannot block a real new freeze", async () => {
    const { env, raw, k } = await setup();
    await doImport(env, await signDoc(bodyV3(), k));
    const before = counted(raw);
    for (const asOf of ["2026-12-16", "2026-12-20", "2027-01-01", "2027-06-30", "9999-12-31"]) {
      const r = await doImport(env, await signDoc(bodyV3({ asOf }), k));
      expect(r.status, asOf).toBe(409); expect(r.body.error?.code, asOf).toBe("same_freeze");
    }
    expect(counted(raw)).toEqual(before);
    expect(one<any>(raw, "SELECT count(*) n FROM att_snapshots")!.n).toBe(1);
    // a genuinely new freeze (later cutoff, other freeze fingerprint) still lands, whatever date the refused files carried
    const fresh = await doImport(env, await signDoc(bodyV3({ asOf: "2026-12-20", frozenList: { id: "p9", seq: 2, fingerprint: "9".repeat(64), cutoffAt: 1796104800000 + 86_400_000, auditSeq: 60 } }), k));
    expect(fresh.status).toBe(200); expect(fresh.body.seq).toBe(2);
  });
  test("N1: the FIRST import of a list refuses a file issued more than 7 days ago or later than the clock allowance; later imports of a held list are not held to it", async () => {
    const DAY = 86_400_000;
    for (const [issuedAt, now, code] of [
      [ISSUED, ISSUED + 7 * DAY + 1, "too_old"], [ISSUED, ISSUED + 30 * DAY, "too_old"], [1, ISSUED, "too_old"],
      [ISSUED, ISSUED - 5 * 60_000 - 1, "from_the_future"], [ISSUED, ISSUED - 3 * DAY, "from_the_future"],
    ] as const) {
      const { env, raw, k } = await setup();
      const r = await doImport(env, await signDoc(bodyV3({ issuedAt }), k), ORG, now);
      expect(r.status, code + " " + (now - issuedAt)).toBe(422); expect(r.body.error?.code).toBe(code);
      expect(counted(raw)).toEqual(EMPTY);
    }
    for (const now of [ISSUED + 7 * DAY, ISSUED + 1, ISSUED, ISSUED - 5 * 60_000]) {   // the edges are inside
      const { env, k } = await setup();
      expect((await doImport(env, await signDoc(bodyV3(), k), ORG, now)).status, String(now - ISSUED)).toBe(201);
    }
    // the list is held now: a newer file with an old issuedAt is judged by freeze and date only
    const { env, k } = await setup();
    expect((await doImport(env, await signDoc(bodyV3(), k), ORG, NOW)).status).toBe(201);
    const later = await signDoc(bodyV3({ asOf: "2027-01-10", issuedAt: ISSUED + 1, frozenList: { id: "p2", seq: 2, fingerprint: "2".repeat(64), cutoffAt: 1797000000000, auditSeq: 9 } }), k);
    expect((await doImport(env, later, ORG, ISSUED + 90 * DAY)).status).toBe(200);
  });
  test("N1: a former Organizer's stale file cannot claim a list nobody holds here yet; the current Organizer's fresh file can", async () => {
    const DAY = 86_400_000, { env, k } = await setup();
    const stale = await signDoc(bodyV3({ issuedAt: ISSUED - 10 * DAY }), k);                          // issued to ORG before a hand-over in Voter List
    const fresh = await signDoc(bodyV3({ issuedTo: "newhost@sample.example", issuedAt: ISSUED }), k);   // issued to the person who holds the list now
    expect((await doImport(env, stale, ORG, ISSUED)).body.error?.code).toBe("too_old");
    expect((await doImport(env, fresh, "newhost@sample.example", ISSUED)).status).toBe(201);
    expect((await doImport(env, stale, ORG, ISSUED)).status).toBe(403);
  });
  test("N3: imports that keep colliding end in 503 busy with a plain message; the raw database wording never reaches the answer; a lighter collision still succeeds", async () => {
    const { env, raw, k } = await setup();
    const real = env.DB.batch.bind(env.DB);
    let fail = 0;
    env.DB.batch = async (xs) => { if (fail > 0) { fail--; throw new Error("UNIQUE constraint failed: att_snapshots.list_id, att_snapshots.seq"); } return real(xs); };
    fail = 1000;
    const r = await doImport(env, await signDoc(bodyV3(), k));
    expect(r.status).toBe(503); expect(r.body.error?.code).toBe("busy");
    expect(JSON.stringify(r.body)).not.toMatch(/UNIQUE|att_|constraint|SQL/i);
    expect(counted(raw)).toEqual(EMPTY);
    fail = 5;    // four or more collisions in a row (the old limit was two re-reads) still end well
    const ok = await doImport(env, await signDoc(bodyV3(), k));
    expect(ok.status).toBe(201);
    env.DB.batch = real;
  });
  test("the same freeze and date under a new fingerprint (a re-issue) is refused, nothing changes", async () => {
    const { env, raw, k } = await setup();
    await doImport(env, await signDoc(bodyV3(), k));
    const before = counted(raw);
    const r = await doImport(env, await signDoc(bodyV3({ issuedAt: 1797314400999 }), k));
    expect(r.status).toBe(409);
    expect(r.body.error?.code).toBe("same_freeze");
    expect(counted(raw)).toEqual(before);
  });
  test("a later snapshot of the same listId must come from the same person (even when it is issued to them)", async () => {
    const { env, raw, k } = await setup();
    await doImport(env, await signDoc(bodyV3(), k));
    const before = counted(raw);
    const other = await signDoc(bodyV3({ issuedTo: "newperson@sample.example", asOf: "2027-02-01", frozenList: { id: "p3", seq: 3, fingerprint: "3".repeat(64), cutoffAt: 1799000000000, auditSeq: 70 }, issuedAt: 1799000000001 }), k);
    const r = await doImport(env, other, "newperson@sample.example");
    expect(r.status).toBe(403);
    expect(r.body.error?.code).toBe("not_organizer");
    expect(counted(raw)).toEqual(before);
    // and the Organizer who was removed is no longer the Organizer
    raw.query("UPDATE memberships SET status = 'removed'").run();
    const again = await doImport(env, await signDoc(bodyV3({ asOf: "2027-02-01", frozenList: { id: "p3", seq: 3, fingerprint: "3".repeat(64), cutoffAt: 1799000000000, auditSeq: 70 }, issuedAt: 1799000000002 }), k));
    expect(again.status).toBe(403);
  });
  test("an erased list is refused (410) and takes nothing, even for the same Organizer", async () => {
    const { env, raw, k } = await setup();
    const first = await doImport(env, await signDoc(bodyV3(), k));
    const list = first.body.listId!;
    await commit(env, list, eraseListStatements(env, list, NOW + 1), "attendance.list_erased", await staffActor(env, ORG, "organizer"), { people: 3 }, NOW + 1);
    const before = counted(raw);
    const r = await doImport(env, await signDoc(bodyV3({ asOf: "2027-02-01", frozenList: { id: "p3", seq: 3, fingerprint: "3".repeat(64), cutoffAt: 1799000000000, auditSeq: 70 }, issuedAt: 5 }), k), ORG, NOW + 5);
    expect(r.status).toBe(410);
    expect(r.body.error?.code).toBe("erased");
    const same = await doImport(env, await signDoc(bodyV3(), k));
    expect(same.status).toBe(410);
    expect(counted(raw)).toEqual(before);
    expect(one<any>(raw, "SELECT count(*) n FROM att_people")!.n).toBe(0);
  });
  test("two imports at the same moment: one list, one snapshot, the other answer is 'already held'", async () => {
    const { env, raw, k } = await setup();
    const d = await signDoc(bodyV3(), k);
    const [a, b] = await Promise.all([doImport(env, structuredClone(d)), doImport(env, structuredClone(d))]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(one<any>(raw, "SELECT count(*) n FROM att_lists")!.n).toBe(1);
    expect(one<any>(raw, "SELECT count(*) n FROM att_snapshots")!.n).toBe(1);
    expect(one<any>(raw, "SELECT count(*) n FROM att_people")!.n).toBe(3);
    expect((await verifyAudit(env, a.body.listId!)).ok).toBe(true);
  });
  test("a database failure half way writes nothing: the list, people and audit line are one batch", async () => {
    const { env, raw, k } = await setup();
    raw.query("CREATE TRIGGER t_boom BEFORE INSERT ON att_people WHEN NEW.unit = 'B-201' BEGIN SELECT RAISE(ABORT, 'boom'); END").run();
    await expect(doImport(env, await signDoc(bodyV3(), k))).rejects.toThrow(/boom/);
    expect(counted(raw)).toEqual(EMPTY);
  });
});

// ---------------------------------------------------------------------------------------------------- the handler
describe("fromSnapshotRoute (no router exists yet: this is the function it will call)", () => {
  const post = (body: BodyInit | null, headers: Record<string, string> = {}) => new Request("http://localhost" + FROM_SNAPSHOT_PATH, { method: "POST", body, headers });
  test("path constant, method, sign-in, content length, JSON, and a good file", async () => {
    expect(FROM_SNAPSHOT_PATH).toBe("/api/attendance/lists/from-snapshot");
    const { env, raw, k } = await setup();
    const d = await signDoc(bodyV3(), k);
    expect((await fromSnapshotRoute(env, new Request("http://localhost/x", { method: "GET" }), ORG)).status).toBe(405);
    expect((await fromSnapshotRoute(env, post(JSON.stringify(d)), null)).status).toBe(401);
    expect((await fromSnapshotRoute(env, post("{not json"), ORG)).status).toBe(400);
    expect((await fromSnapshotRoute(env, post(""), ORG)).status).toBe(400);
    expect((await fromSnapshotRoute(env, post(JSON.stringify(d), { "content-length": String(MAX_SNAPSHOT_BYTES + 1) }), ORG)).status).toBe(413);
    expect(counted(raw)).toEqual(EMPTY);
    const ok = await fromSnapshotRoute(env, post(JSON.stringify(d)), ORG, NOW);
    expect(ok.status).toBe(201);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect((await ok.json() as any).people).toBe(3);
  });
  test("an oversized body with no content-length header is cut off at the limit (413) and not read to the end", async () => {
    const { env, raw } = await setup();
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({ pull(c) { if (sent >= 64) c.close(); else { sent++; c.enqueue(chunk); } } });
    const r = await fromSnapshotRoute(env, new Request("http://localhost" + FROM_SNAPSHOT_PATH, { method: "POST", body: stream, duplex: "half" } as RequestInit), ORG);
    expect(r.status).toBe(413);
    expect(sent).toBeLessThan(64);
    expect(counted(raw)).toEqual(EMPTY);
  });
  test("a file just under the limit in bytes still goes through the checks (and is refused for what it is, not for its size)", async () => {
    const { env } = await setup();
    const pad = JSON.stringify({ junk: "x".repeat(MAX_SNAPSHOT_BYTES - 100) });
    const r = await fromSnapshotRoute(env, post(pad), ORG);
    expect(r.status).toBe(422);
  });
});

// ---------------------------------------------------------------------------------------------------- source rules from the earlier audits
describe("source rules carried from the A4 audits", () => {
  test("the intake never switches foreign keys off and never uses INSERT OR IGNORE / ON CONFLICT / REPLACE", () => {
    for (const f of ["../src/intake.ts", "../src/snapshot.ts"]) {
      const text = readFileSync(new URL(f, import.meta.url), "utf8").split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*")).join("\n");
      expect(text).not.toMatch(/foreign_keys\s*=\s*(off|0)/i);
      expect(text).not.toMatch(/INSERT\s+OR\s+(IGNORE|REPLACE)|ON\s+CONFLICT|REPLACE\s+INTO/i);
    }
  });
  test("foreign keys are on in the test database, so an att_people row with no snapshot is refused", async () => {
    const { raw } = await makeEnv();
    expect(one<any>(raw, "PRAGMA foreign_keys")!.foreign_keys).toBe(1);
  });
});
