// A6 test helpers: the real router over the real migrations, a fake clock, cookie jars, a stand-in for the mail provider (no network), and signed made-up snapshot files.
// Everything is made up: addresses end in sample.example, names are invented, keys are generated per run. NO REAL MAIL IS SENT: global fetch is replaced and refuses every address but the two it knows.
import type { Database } from "bun:sqlite";
import { makeD1 } from "../src/db-sqlite";
import type { Env } from "../src/db";
import { handle } from "../src/router";
import { canonical } from "../src/vendor/canonical";
import { generateSigningKey, randomHex, sha256Hex, signMessage } from "../src/vendor/crypto";

export const ISSUED = 1797314400000;            // 2026-12-15 06:00 UTC
export const START = ISSUED + 3_600_000;        // the fake clock starts an hour after the made-up files were issued
export const ORG = "organizer@sample.example";
export const CF_ACCOUNT = "0123456789abcdef0123456789abcdef";   // made up: 32 hex

// ---------------------------------------------------------------------------------------------------- the provider stand-in
export interface Sent { url: string; to: string; subject: string; text: string }
export const sent: Sent[] = [];
export const turnstileCalls: string[] = [];
const realFetch = globalThis.fetch;
export function stubFetch() {
  sent.length = 0; turnstileCalls.length = 0;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith("https://api.cloudflare.com/client/v4/accounts/") && u.endsWith("/email/sending/send")) {
      const b = JSON.parse(String(init?.body));
      sent.push({ url: u, to: b.to[0], subject: b.subject, text: b.text });
      return new Response(JSON.stringify({ success: true, result: { delivered: [b.to[0]], queued: [] } }), { status: 200 });
    }
    if (u === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      const token = new URLSearchParams(String(init?.body)).get("response") ?? ""; turnstileCalls.push(token);
      return new Response(JSON.stringify({ success: token === "good-token" }), { status: 200 });
    }
    throw new Error("a test tried to reach the network: " + u);
  }) as typeof fetch;
}
export const restoreFetch = () => { globalThis.fetch = realFetch; };

// ---------------------------------------------------------------------------------------------------- a made-up Voter List signer
export async function signer() { const k = await generateSigningKey(); return { priv: k.privateKeyPkcs8, pub: k.publicKeyRaw }; }
export type Signer = Awaited<ReturnType<typeof signer>>;
type Doc = Record<string, any>;
export async function signDoc(body: Doc, k: Signer): Promise<Doc> {
  const fp = await sha256Hex(`voter-list/snapshot/v${body.snapshotVersion}\n` + canonical(body));
  const sig = await signMessage(k.priv, `voter-list/snapshot-sig/v${body.snapshotVersion}\n${body.listId}\n${fp}`);
  return { ...body, snapshotFingerprint: fp, signature: { algorithm: "Ed25519", publicKey: k.pub, sig } };
}
export const PEOPLE = [
  { emailId: "asha@sample.example", name: "Asha Sample", unit: "A-101", capacity: "Owner", canVote: true, canAttend: true, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null },
  { emailId: "ravi@sample.example", name: "Ravi Sample", unit: "A-102", capacity: "Tenant", canVote: false, canAttend: true, weightMilli: 0, weightBasis: null, arrears: true, proxyFor: null },
  { emailId: "kiran@sample.example", name: "Kiran Sample", unit: "B-201", capacity: "Co-owner", canVote: true, canAttend: false, weightMilli: 1000, weightBasis: null, arrears: null, proxyFor: null },
];
export function bodyV3(over: Doc = {}): Doc {
  const people = over.people ?? PEOPLE.map((p) => ({ ...p }));
  return {
    snapshotVersion: 3, asOf: "2026-12-15", listId: "soc_made_up_0001", event: { name: "Annual general meeting 2026", type: "meeting" },
    frozenList: { id: "pub_made_up_0001", seq: 1, fingerprint: "1".repeat(64), cutoffAt: 1796104800000, auditSeq: 42 },
    rules: { weightMode: "equal", duesEnabled: true, duesCutoff: "2026-12-01", duesDatesKept: true }, issuedAt: ISSUED, issuedTo: ORG,
    list: { name: "Sample Heights Residents (made up)", country: "India", tzOffsetMin: 330 }, people,
    counts: { people: people.length, canVote: people.filter((p: Doc) => p.canVote).length, canAttend: people.filter((p: Doc) => p.canAttend).length, inArrears: people.filter((p: Doc) => p.arrears === true).length }, ...over,
  };
}

// ---------------------------------------------------------------------------------------------------- the harness
export type Jar = { att?: string | undefined; attm?: string | undefined; vl?: string | undefined; vlm?: string | undefined };
export interface R { status: number; json: any; headers: Headers; text: string }
export interface World {
  env: Env; raw: Database; clock: { now: number }; k: Signer; https: boolean;
  call: (method: string, path: string, body?: unknown, jar?: Jar, headers?: Record<string, string>) => Promise<R>;
  /** the six digits in the newest mail to this address (from the provider stand-in, or the outbox in test mode) */
  code: (email: string) => string;
  /** A6-A11: a six-digit code that is NOT any code mailed to this address so far, so a test that wants a wrong code can never hit the real one by chance (the real codes are random: 1 in a million would otherwise match). */
  wrong: (email: string) => string;
  staff: (email: string) => Promise<Jar>;
  member: (slug: string, email: string) => Promise<Jar>;
  /** sign the Organizer in and import a made-up file; returns the list id and its voter link */
  makeList: (over?: Doc, who?: string) => Promise<{ listId: string; slug: string; jar: Jar }>;
}

/** "live": looks like a real server (a provider is set, signup is closed, https). "test": TEST_MODE on a developer machine (http, nothing is sent). */
export async function makeWorld(kind: "live" | "test" = "live", extra: Partial<Env> = {}, opts: { http?: boolean } = {}): Promise<World> {
  stubFetch();
  const { db, raw } = makeD1();
  const key = await generateSigningKey();
  const k = await signer();
  const base: Env = { DB: db, SIGNING_KEY: key.privateKeyPkcs8, PEPPER: randomHex(32), SNAPSHOT_PUBLIC_KEY: k.pub };
  const env: Env = kind === "live"
    ? { ...base, CF_EMAIL_TOKEN: "test-token-not-real", CF_ACCOUNT_ID: CF_ACCOUNT, MAIL_FROM: "Attendance <no-reply@sample.example>", ORGANIZERS: ORG, ...extra }
    : { ...base, TEST_MODE: "1", ...extra };
  const https = kind === "live" && !opts.http;
  const clock = { now: START };
  let ipN = 0;
  const call: World["call"] = async (method, path, body, jar, headers = {}) => {
    const h: Record<string, string> = { "x-att": "1", "cf-connecting-ip": `10.0.${Math.floor(ipN / 250)}.${ipN % 250}`, ...headers };
    ipN++;
    if (body !== undefined) h["content-type"] = "application/json";
    const ck = Object.entries(jar ?? {}).filter(([, v]) => v).map(([n, v]) => `${n}=${v}`).join("; "); if (ck) h.cookie = ck;
    const res = await handle(new Request((https ? "https://t.local" : "http://t.local") + path, { method, headers: h, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) }), env, clock.now);
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    const sc = res.headers.get("set-cookie");
    if (sc && jar) { const m = /^(att|attm)=([0-9a-f]*);/.exec(sc); if (m) { if (m[2]) (jar as any)[m[1]!] = m[2]; else delete (jar as any)[m[1]!]; } }
    return { status: res.status, json, headers: res.headers, text };
  };
  const code = (email: string) => {
    const mails = kind === "live"
      ? [...sent].reverse().filter((m) => m.to === email).map((m) => m.text)
      : (raw.query("SELECT body FROM mail_outbox WHERE to_addr = ? AND kind LIKE 'otp-%' ORDER BY id DESC").all(email) as { body: string }[]).map((r) => r.body);
    const m = mails.map((t) => /\b(\d{6})\b/.exec(t)).find(Boolean); if (!m) throw new Error("no code mailed to " + email); return m[1]!;
  };
  const wrong = (email: string) => {
    const mails = kind === "live" ? sent.filter((m) => m.to === email).map((m) => m.text)
      : (raw.query("SELECT body FROM mail_outbox WHERE to_addr = ? AND kind LIKE 'otp-%'").all(email) as { body: string }[]).map((r) => r.body);
    const used = new Set(mails.flatMap((t) => t.match(/\b\d{6}\b/g) ?? []));
    return ["123456", "000000", "111111", "654321", "999999"].find((c) => !used.has(c))!;
  };
  const staff: World["staff"] = async (email) => {
    const jar: Jar = {};
    let r = await call("POST", "/api/auth/start", { email }, jar); if (r.status !== 200) throw new Error("start failed " + r.text);
    r = await call("POST", "/api/auth/verify", { email, code: code(email) }, jar); if (r.status !== 200) throw new Error("verify failed " + r.text);
    return jar;
  };
  const member: World["member"] = async (slug, email) => {
    const jar: Jar = {};
    let r = await call("POST", `/api/v/${slug}/start`, { email }, jar); if (r.status !== 200) throw new Error("member start failed " + r.text);
    r = await call("POST", `/api/v/${slug}/verify`, { email, code: code(email) }, jar); if (r.status !== 200) throw new Error("member verify failed " + r.text);
    return jar;
  };
  const makeList: World["makeList"] = async (over = {}, who = ORG) => {
    const jar = await staff(who);
    const r = await call("POST", "/api/attendance/lists/from-snapshot", await signDoc(bodyV3({ issuedTo: who, ...over }), k), jar);
    if (r.status !== 201) throw new Error("import failed " + r.text);
    return { listId: r.json.listId as string, slug: r.json.verifySlug as string, jar };
  };
  return { env, raw, clock, k, https, call, code, wrong, staff, member, makeList };
}

/** A mail pool and place share far above what the request-limit tests use, so those tests measure the request limits (per address and place, ceiling) and not the mail pools (test/signin-b4.test.ts measures those at their defaults). */
export const BIG_POOL: Partial<Env> = { MAIL_DAILY_CAP: "1000", MAIL_STAFF_RESERVE: "500", MAIL_PLACE_STAFF_DAY: "500", MAIL_PLACE_MEMBER_DAY: "500" };
