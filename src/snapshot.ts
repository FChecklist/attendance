// Reads an eligibility snapshot (v1 or v2) and checks its SHAPE and internal consistency.
// It does NOT check the Ed25519 signature or the fingerprint: it has no trusted public key. The caller must do that (see README).
import type { Problem } from "./types";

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
