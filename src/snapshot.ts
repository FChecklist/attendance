// Reads an eligibility snapshot (v1 or v2) and checks its SHAPE and internal consistency (`readSnapshot`, for the quorum and check-in libraries).
// `readSnapshot` does NOT check the Ed25519 signature or the fingerprint: it has no trusted public key. The caller must do that: `verifySnapshot` below does it against a pinned key.
// A5 adds, at the end of this file: `verifySnapshot` (v1, v2, v3, pinned key) and `readSnapshotV3` (the strict reading the intake uses).
import type { Problem } from "./types";
import { canonical } from "./vendor/canonical";
import { sha256Hex, verifyMessage } from "./vendor/crypto";
import { squeeze, unitKey } from "./vendor/text";
import { addressOf } from "./person";

export interface SnapPerson {
  emailId: string; unit: string; canVote: boolean; canAttend: boolean; weightMilli: number;
  proxyFor: string | null; proxiesFor: string[];
}
export interface Snapshot {
  version: 1 | 2; asOf: string; listId: string; proxyEvent: string | null; fingerprint: string; frozenListFingerprint: string;
  people: SnapPerson[];
}

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const HEX64 = /^[0-9a-f]{64}$/;
export const isRealDate = (s: string): boolean => {
  if (!DATE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
/** E-mail IDs are compared trimmed and in lower case. Returns null when it does not look like an address. */
export function normaliseEmail(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const t = s.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) && t.length >= 3 ? t : null;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const TOP = ["snapshotVersion", "proxyEvent", "asOf", "listId", "event", "frozenList", "rules", "issuedAt", "people", "counts", "snapshotFingerprint", "signature"];
const PERSON = ["emailId", "unit", "capacity", "canVote", "canAttend", "weightMilli", "weightBasis", "arrears", "proxyFor", "proxiesFor"];

export function readSnapshot(data: unknown): { ok: true; snapshot: Snapshot } | { ok: false; problems: Problem[] } {
  const problems: Problem[] = [];
  const bad = (field: string, message: string) => { problems.push({ field: "snapshot." + field, message }); };
  if (!isObj(data)) return { ok: false, problems: [{ field: "snapshot", message: "The voter list file is not in the shape we expect, so we have not used it. Please send the file exactly as it was issued." }] };
  for (const k of Object.keys(data)) if (!TOP.includes(k)) bad(k, `The file has a field we do not know ("${k}"). We have not used it; please send the file as it was issued.`);
  const v = data.snapshotVersion;
  if (v !== 1 && v !== 2) { bad("snapshotVersion", "We can read voter list files of version 1 or 2 only."); return { ok: false, problems }; }
  if (v === 2 && !(typeof data.proxyEvent === "string" && data.proxyEvent.length > 0)) bad("proxyEvent", "A version 2 file must name the meeting or election it was made for.");
  if (v === 1 && "proxyEvent" in data) bad("proxyEvent", "A version 1 file does not name a meeting; this one does, so it is not a file we can trust.");
  if (typeof data.asOf !== "string" || !isRealDate(data.asOf)) bad("asOf", "The date in the file (asOf) is missing or is not a real date.");
  if (typeof data.listId !== "string" || data.listId.length === 0) bad("listId", "The file does not say which list it belongs to.");
  if (typeof data.snapshotFingerprint !== "string" || !HEX64.test(data.snapshotFingerprint)) bad("snapshotFingerprint", "The file has no valid fingerprint.");
  const sig = data.signature;
  if (!isObj(sig) || sig.algorithm !== "Ed25519" || typeof sig.publicKey !== "string" || !sig.publicKey || typeof sig.sig !== "string" || !sig.sig) bad("signature", "The file is not signed. We cannot use an unsigned voter list.");
  const fl = data.frozenList;
  if (!isObj(fl) || typeof fl.fingerprint !== "string" || !HEX64.test(fl.fingerprint)) bad("frozenList", "The file does not carry the fingerprint of the frozen list.");
  if (!Array.isArray(data.people)) { bad("people", "The file has no list of people."); return { ok: false, problems }; }

  const people: SnapPerson[] = [];
  const seen = new Set<string>();
  data.people.forEach((raw: unknown, i: number) => {
    const at = `people[${i}]`;
    if (!isObj(raw)) { bad(at, "A line in the list of people is not in the shape we expect."); return; }
    for (const k of Object.keys(raw)) if (!PERSON.includes(k)) bad(at, `A person has a field we do not know ("${k}").`);
    const email = normaliseEmail(raw.emailId);
    if (!email) { bad(at + ".emailId", "A person in the file has an e-mail ID that does not look like an address."); return; }
    if (seen.has(email)) { bad(at + ".emailId", "The same e-mail ID is on the list twice, so the list is not one we can trust."); return; }
    seen.add(email);
    if (typeof raw.unit !== "string" || !raw.unit) { bad(at + ".unit", "A person has no unit."); return; }
    if (typeof raw.canVote !== "boolean" || typeof raw.canAttend !== "boolean") { bad(at, "A person's canVote or canAttend is missing."); return; }
    const w = raw.weightMilli;
    if (typeof w !== "number" || !Number.isSafeInteger(w) || w < 0) { bad(at + ".weightMilli", "A person's weight is not a whole number of thousandths, 0 or more."); return; }
    if (!raw.canVote && w !== 0) { bad(at + ".weightMilli", "A person who may not vote carries a weight, which the list's own contract says cannot happen."); return; }
    let proxyFor: string | null = null;
    let proxiesFor: string[] = [];
    if (raw.proxyFor !== null && raw.proxyFor !== undefined) {
      const p = normaliseEmail(raw.proxyFor);
      if (!p) { bad(at + ".proxyFor", "A proxy entry does not look like an e-mail ID."); return; }
      proxyFor = p;
    }
    if ("proxiesFor" in raw) {
      if (v !== 2) { bad(at + ".proxiesFor", "A version 1 file cannot carry proxies."); return; }
      const arr = raw.proxiesFor;
      const list = Array.isArray(arr) ? arr.map(normaliseEmail) : null;
      if (!list || list.length === 0 || list.some((x) => x === null)) { bad(at + ".proxiesFor", "A person's list of proxies is not a list of e-mail IDs."); return; }
      proxiesFor = list as string[];
      if (proxyFor !== proxiesFor[0]) { bad(at + ".proxiesFor", "A person's proxyFor is not the first of their proxies, so the file disagrees with itself."); return; }
    } else if (proxyFor !== null) {
      if (v === 1) bad(at + ".proxyFor", "A version 1 file should carry no proxies, but this one does.");
      else bad(at + ".proxyFor", "A person has proxyFor but no list of proxies, so we cannot tell if they hold more than one.");
      return;
    }
    people.push({ emailId: email, unit: raw.unit, canVote: raw.canVote, canAttend: raw.canAttend, weightMilli: w, proxyFor, proxiesFor });
  });

  // counts must agree with people
  const c = data.counts;
  if (!isObj(c)) bad("counts", "The file has no counts.");
  else if (problems.length === 0) {
    const arrears = (data.people as Record<string, unknown>[]).filter((p) => p.arrears === true).length;
    const want = { people: people.length, canVote: people.filter((p) => p.canVote).length, canAttend: people.filter((p) => p.canAttend).length, inArrears: arrears };
    for (const k of Object.keys(want) as (keyof typeof want)[]) if (c[k] !== want[k]) bad("counts." + k, `The file's own count of "${k}" does not match the people in it, so it may have been changed.`);
  }
  // people of one unit who may vote must carry the same weight
  const unitW = new Map<string, number>();
  for (const p of people) if (p.canVote) {
    const prev = unitW.get(p.unit);
    if (prev !== undefined && prev !== p.weightMilli) bad("people", `People of one unit ("${p.unit}") carry different weights, so we do not know which is right.`);
    unitW.set(p.unit, p.weightMilli);
  }
  if (problems.length) return { ok: false, problems };
  return { ok: true, snapshot: { version: v, asOf: data.asOf as string, listId: data.listId as string, proxyEvent: v === 2 ? (data.proxyEvent as string) : null, fingerprint: data.snapshotFingerprint as string, frozenListFingerprint: (fl as Record<string, unknown>).fingerprint as string, people } };
}

// ====================================================================================================================================
// A5: verification against a PINNED key, and the strict reading of a version 3 file for the intake (src/intake.ts).
// `readSnapshot` above (shape check of v1 and v2 for the quorum library) is unchanged.
// ====================================================================================================================================
export const SNAPSHOT_VERSIONS = [1, 2, 3] as const;
/** Most bytes of a snapshot file we read (a person line is about 450 bytes, so this is far more than 5000 people). */
export const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;
/** Most people on one imported list. The batch to the database is chunked (src/intake.ts), so this is a cost limit, not a database limit. */
export const MAX_SNAPSHOT_PEOPLE = 5000;

const bodyOf = (d: Record<string, unknown>): Record<string, unknown> => { const { snapshotFingerprint: _f, signature: _s, ...body } = d; return body; };
// Each version has its own prefix, so a version 2 file can never be passed off as version 1 (or the other way round) by changing the number.
const fingerprintOf = (version: number, body: unknown): Promise<string> => sha256Hex(`voter-list/snapshot/v${version}\n` + canonical(body));
const sigMessage = (version: number, listId: string, fp: string) => `voter-list/snapshot-sig/v${version}\n${listId}\n${fp}`;
export const snapshotFingerprint = (doc: Record<string, unknown>): Promise<string> => fingerprintOf(doc.snapshotVersion as number, bodyOf(doc));

/**
 * What the intake runs first, for version 1, 2 and 3 alike (the same rules as `verifySnapshot` in voter-list `src/checks.ts`).
 * `pinnedPublicKey` is the Voter List public key from OUR configuration (GET /api/public-key of Voter List, copied once); the key written inside the
 * file is compared with it and never trusted on its own. No pinned key = nothing verifies.
 */
export async function verifySnapshot(doc: unknown, pinnedPublicKey: unknown): Promise<{ ok: boolean; problem: string }> {
  if (typeof pinnedPublicKey !== "string" || pinnedPublicKey.length === 0) return { ok: false, problem: "no trusted key is configured" };
  if (!isObj(doc)) return { ok: false, problem: "not a snapshot" };
  const version = doc.snapshotVersion;
  if (!(SNAPSHOT_VERSIONS as readonly unknown[]).includes(version)) return { ok: false, problem: "unknown snapshotVersion" };
  const sg = doc.signature;
  if (!isObj(sg) || typeof sg.sig !== "string" || !sg.sig || typeof doc.snapshotFingerprint !== "string") return { ok: false, problem: "unsigned" };
  if (sg.algorithm !== "Ed25519") return { ok: false, problem: "unknown algorithm" };
  if (sg.publicKey !== pinnedPublicKey) return { ok: false, problem: "signed with a key that is not the trusted key" };
  if (typeof doc.listId !== "string") return { ok: false, problem: "the snapshot cannot be read" };
  let fp: string;
  try { fp = await fingerprintOf(version as number, bodyOf(doc)); } catch { return { ok: false, problem: "the snapshot cannot be read" }; }
  if (fp !== doc.snapshotFingerprint) return { ok: false, problem: "fingerprint does not match the content" };
  if (!(await verifyMessage(pinnedPublicKey, sigMessage(version as number, doc.listId, fp), sg.sig))) return { ok: false, problem: "bad signature" };
  return { ok: true, problem: "" };
}

/** What Attendance keeps of a person in a version 3 file. Weight, dues, arrears and proxies are not read (PLAN-AT1 section 3). */
export interface ImportPerson {
  emailId: string; name: string; unit: string; unitKey: string;
  /** null when the file's capacity is "Proxy": att_people cannot hold it (A4 CHECK). */
  capacity: "Owner" | "Co-owner" | "Tenant" | "Member" | null;
  canAttend: boolean;
}
export interface ImportSnapshotV3 {
  version: 3; asOf: string; listId: string; fingerprint: string; frozenFingerprint: string; frozenCutoffAt: number;
  /** When Voter List issued the file (ms, signed). Used only to refuse a stale or future-dated file on the FIRST import of a list (src/intake.ts). */
  issuedAt: number;
  /** The e-mail ID the file was issued to, in the one normal form (`addressOf`). */
  issuedTo: string;
  list: { name: string; country: string; tzOffsetMin: number };
  people: ImportPerson[];
}

const DB_CAPACITY = new Set(["Owner", "Co-owner", "Tenant", "Member"]);
const isInt = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x);
const exact = (o: Record<string, unknown>, required: string[], optional: string[] = []): string | null => {
  for (const k of required) if (!(k in o)) return "is missing a field";
  for (const k of Object.keys(o)) if (!required.includes(k) && !optional.includes(k)) return "has a field we do not know";
  return null;
};
const STAMP = "Please send the file exactly as it was issued.";

/**
 * Strict reading of a VERIFIED version 3 file, against `docs/snapshot-v3.json` of voter-list: every object has exactly the fields of the schema (an extra
 * field is refused, even in a signed file), every type is checked, and the counts must agree with the people. The message is plain and never holds a value from the file.
 */
export function readSnapshotV3(doc: unknown): { ok: true; snapshot: ImportSnapshotV3 } | { ok: false; message: string } {
  const no = (what: string) => ({ ok: false as const, message: `The voter list file ${what}, so we have not used it. ${STAMP}` });
  if (!isObj(doc)) return no("is not in the shape we expect");
  const top = exact(doc, ["snapshotVersion", "asOf", "listId", "event", "frozenList", "rules", "issuedAt", "issuedTo", "list", "people", "counts", "snapshotFingerprint", "signature"], ["proxyEvent"]);
  if (top) return no(top);
  if (doc.snapshotVersion !== 3) return no("is not version 3");
  if ("proxyEvent" in doc && !(typeof doc.proxyEvent === "string" && doc.proxyEvent.length > 0)) return no("names a meeting in a way we cannot read");
  if (typeof doc.asOf !== "string" || !isRealDate(doc.asOf)) return no("has a date (asOf) that is missing or not a real date");
  if (typeof doc.listId !== "string" || doc.listId.length < 1 || doc.listId.length > 200) return no("does not say which list it belongs to");
  if (typeof doc.snapshotFingerprint !== "string" || !HEX64.test(doc.snapshotFingerprint)) return no("has no valid fingerprint");
  if (!isInt(doc.issuedAt)) return no("has no valid issue time");
  const issuedTo = addressOf(doc.issuedTo);
  if (!issuedTo) return no("does not say, in a way we can read, who it was issued to");

  const ev = doc.event;
  if (!isObj(ev) || exact(ev, ["name", "type"]) || typeof ev.name !== "string" || (ev.type !== "meeting" && ev.type !== "election")) return no("has a meeting or election entry we cannot read");
  const fl = doc.frozenList;
  if (!isObj(fl) || exact(fl, ["id", "seq", "fingerprint", "cutoffAt", "auditSeq"]) || typeof fl.id !== "string" || !isInt(fl.seq) || fl.seq < 1
    || typeof fl.fingerprint !== "string" || !HEX64.test(fl.fingerprint) || !isInt(fl.cutoffAt) || !isInt(fl.auditSeq) || fl.auditSeq < 1) return no("does not carry the frozen list in a way we can read");
  const ru = doc.rules;
  if (!isObj(ru) || exact(ru, ["weightMode", "duesEnabled", "duesCutoff", "duesDatesKept"]) || (ru.weightMode !== "equal" && ru.weightMode !== "unequal")
    || typeof ru.duesEnabled !== "boolean" || typeof ru.duesDatesKept !== "boolean" || !(ru.duesCutoff === null || (typeof ru.duesCutoff === "string" && DATE.test(ru.duesCutoff)))) return no("has rules we cannot read");
  const li = doc.list;
  if (!isObj(li) || exact(li, ["name", "country", "tzOffsetMin"]) || typeof li.name !== "string" || typeof li.country !== "string" || !isInt(li.tzOffsetMin)) return no("has a list entry we cannot read");
  const listName = squeeze(li.name), country = squeeze(li.country);
  if (listName.length < 2 || listName.length > 120) return no("gives a list name that is too short or too long");
  if (country.length > 100) return no("gives a country that is too long");
  if (li.tzOffsetMin < -720 || li.tzOffsetMin > 840) return no("gives a time zone that is not real");

  if (!Array.isArray(doc.people)) return no("has no list of people");
  if (doc.people.length < 1) return no("has nobody on the list");
  if (doc.people.length > MAX_SNAPSHOT_PEOPLE) return { ok: false, message: `This voter list file has more than ${MAX_SNAPSHOT_PEOPLE} people, which is more than we take in one file. Nothing was imported.` };
  const people: ImportPerson[] = [];
  const seen = new Set<string>();
  let canVote = 0, canAttend = 0, inArrears = 0;
  for (const raw of doc.people as unknown[]) {
    if (!isObj(raw) || exact(raw, ["emailId", "name", "unit", "capacity", "canVote", "canAttend", "weightMilli", "weightBasis", "arrears", "proxyFor"], ["proxiesFor"])) return no("has a person line we cannot read");
    const email = addressOf(raw.emailId);
    if (!email) return no("has a person whose e-mail ID does not look like an address");
    if (typeof raw.name !== "string" || typeof raw.unit !== "string" || typeof raw.capacity !== "string") return no("has a person line we cannot read");
    const name = squeeze(raw.name), unit = squeeze(raw.unit);
    if (name.length > 200) return no("has a name that is too long");
    if (unit.length < 1 || unit.length > 100) return no("has a person with no unit, or a unit that is too long");
    const uk = unitKey(unit);
    if (!uk) return no("has a person whose unit has no letters or digits");
    if (typeof raw.canVote !== "boolean" || typeof raw.canAttend !== "boolean") return no("has a person with no canVote or canAttend");
    if (!isInt(raw.weightMilli) || raw.weightMilli < 0) return no("has a person with a weight we cannot read");
    if (!(raw.weightBasis === null || raw.weightBasis === "head" || raw.weightBasis === "unit" || raw.weightBasis === "share")) return no("has a person with a weight basis we cannot read");
    if (!(raw.arrears === null || typeof raw.arrears === "boolean")) return no("has a person with an arrears flag we cannot read");
    if (!(raw.proxyFor === null || typeof raw.proxyFor === "string")) return no("has a proxy entry we cannot read");
    if ("proxiesFor" in raw && !(Array.isArray(raw.proxiesFor) && raw.proxiesFor.length >= 1 && raw.proxiesFor.every((x) => typeof x === "string"))) return no("has a list of proxies we cannot read");
    if (raw.capacity !== "Proxy" && !DB_CAPACITY.has(raw.capacity)) return no("has a person with a capacity we do not know");
    const dupe = uk + "\n" + email;
    if (seen.has(dupe)) return no("has the same person twice");
    seen.add(dupe);
    if (raw.canVote) canVote++;
    if (raw.canAttend) canAttend++;
    if (raw.arrears === true) inArrears++;
    people.push({ emailId: email, name, unit, unitKey: uk, capacity: raw.capacity === "Proxy" ? null : (raw.capacity as ImportPerson["capacity"]), canAttend: raw.canAttend });
  }
  const c = doc.counts;
  if (!isObj(c) || exact(c, ["people", "canVote", "canAttend", "inArrears"])) return no("has counts we cannot read");
  if (c.people !== people.length || c.canVote !== canVote || c.canAttend !== canAttend || c.inArrears !== inArrears) return no("has counts that do not match the people in it");
  const sg = doc.signature;
  if (!isObj(sg) || exact(sg, ["algorithm", "publicKey", "sig"])) return no("has a signature entry we cannot read");
  return { ok: true, snapshot: { version: 3, asOf: doc.asOf, listId: doc.listId, fingerprint: doc.snapshotFingerprint, frozenFingerprint: fl.fingerprint as string, frozenCutoffAt: fl.cutoffAt as number, issuedAt: doc.issuedAt as number, issuedTo, list: { name: listName, country, tzOffsetMin: li.tzOffsetMin }, people } };
}
