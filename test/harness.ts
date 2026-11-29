// A7 test harness. The same exports as the Voter List harness the old attendance tests used (makeHarness, newList, enrolVoter, waiting, Jar), built on THIS repo:
// the real router (src/router.ts), the real migrations on SQLite, a fake clock, cookie jars (A6 sign-in, test/signin-helpers.ts) and the real snapshot intake (A5).
//
// What is different, said plainly: Attendance has no Voter List behind it, so there are no enrolments and no `decide` route. This file STANDS IN for the Voter List side, in the test only:
//   newList      signs the Organizer in and imports a first made-up, signed snapshot (through POST /api/attendance/lists/from-snapshot). A snapshot needs at least one person, so the file
//                holds one SEED person who may not attend (`list.seed@sample.example`, flat SEED-0): the list exists at once, and no count, sheet or find box ever shows the seed.
//   enrolVoter   adds a person to the Voter List fixture (staged, "waiting"). Nothing reaches Attendance yet. The returned `rec.id` is the person's key (src/person.ts), which is the id the API uses.
//   waiting      the staged people, as `decide` items.
//   h.call("POST", "/api/lists/<sid>/records/decide", { items, decision: "approve" })   is answered HERE (not by the router: it has no such route, a test pins that). It approves the items
//                and re-freezes: a new signed snapshot of everybody approved so far is imported by the real intake, as the Organizer. Every other call goes to the real router.
//   moveVoter, removeVoter, setCanAttend   the other things an Organizer does in the Voter List that matter to Attendance; each ends in a new freeze and a new signed snapshot.
// Everything is made up: addresses end in sample.example, names are invented, keys are generated per run. No real mail is sent (test mode; the provider stand-in refuses the network).
import { addressOf, personKey } from "../src/person";
import { bodyV3, makeWorld, signDoc, type Jar as WorldJar, type R, type World } from "./signin-helpers";
import type { Env } from "../src/db";

export type Jar = WorldJar;
export type { R };
export interface Harness extends World { vl: Map<string, VlList> }

export const LIST = { name: "Sample Heights Residents Welfare Association (made up)", country: "India", tzOffsetMin: 330 };
export const SEED = { emailId: "list.seed@sample.example", unit: "SEED-0", name: "Seed Person" };
const FIRST_CLOCK = Date.UTC(2026, 10, 11, 6, 0, 0);   // 11 Nov 2026, 11:30 IST, as in the Voter List harness
const FREEZE_BASE = Date.UTC(2026, 9, 1);

interface Person { emailId: string; unit: string; name: string; capacity: string; canAttend: boolean; key: string }
export interface VlList { vlId: string; org: string; sid: string; slug: string; seq: number; staged: Map<string, Person>; approved: Map<string, Person> }

export async function makeHarness(opts: Partial<Env> = {}): Promise<Harness> {
  const w = await makeWorld("test", opts);
  w.clock.now = FIRST_CLOCK;
  const h: Harness = { ...w, vl: new Map(), call: w.call };
  h.call = async (method, path, body, jar, headers) => {
    const m = method === "POST" ? /^\/api\/lists\/([^/]+)\/records\/decide$/.exec(path) : null;
    const st = m ? h.vl.get(decodeURIComponent(m[1]!)) : undefined;
    if (!m || !st) return w.call(method, path, body, jar, headers);
    const b = (body ?? {}) as { items?: Array<{ id: string }>; decision?: string };
    if (b.decision !== "approve") return { status: 400, json: { error: "only approve is stood in for", code: "harness" }, headers: new Headers(), text: "" };
    let n = 0;
    for (const it of b.items ?? []) { const p = st.staged.get(it.id); if (p) { st.staged.delete(it.id); st.approved.set(p.key, p); n++; } }
    if (n) await freeze(h, st);
    return { status: 200, json: { ok: true, decided: n }, headers: new Headers(), text: JSON.stringify({ ok: true, decided: n }) };
  };
  return h;
}

async function person(emailId: string, unit: string, name: string, capacity = "Owner", canAttend = true): Promise<Person> {
  const email = addressOf(emailId); if (!email) throw new Error("harness: not an address: " + emailId);
  return { emailId: email, unit, name, capacity, canAttend, key: await personKey(unit, email) };
}

/** Make a new signed snapshot of everybody approved so far and import it as the Organizer, through the real intake. */
async function freeze(h: Harness, st: VlList): Promise<{ status: number; json: any }> {
  st.seq++;
  const people = [...st.approved.values()].map((p) => ({ emailId: p.emailId, name: p.name, unit: p.unit, capacity: p.capacity, canVote: p.canAttend, canAttend: p.canAttend, weightMilli: p.canAttend ? 1000 : 0, weightBasis: null, arrears: null, proxyFor: null }));
  const body = bodyV3({
    listId: st.vlId, issuedTo: st.org, issuedAt: h.clock.now, asOf: "2026-11-11", list: LIST, people,
    frozenList: { id: `pub_made_up_${st.seq}`, seq: st.seq, fingerprint: st.seq.toString(16).padStart(64, "0"), cutoffAt: FREEZE_BASE + st.seq * 3_600_000, auditSeq: st.seq },
  });
  const jar = await h.staff(st.org);
  const r = await h.call("POST", "/api/attendance/lists/from-snapshot", await signDoc(body, h.k), jar);
  if (r.status !== 201 && r.status !== 200) throw new Error("harness: the snapshot import failed: " + r.text);
  return r;
}

/** Sign the Organizer in and make a list from a first made-up signed snapshot (one seed person who may not attend). Returns the Organizer's jar, the list id, the voter link and the Organizer's address. */
export async function newList(h: Harness, o: { email?: string } = {}) {
  const email = o.email ?? "organizer@sample.example";
  const st: VlList = { vlId: `soc_made_up_${h.vl.size + 1}`, org: email, sid: "", slug: "", seq: 0, staged: new Map(), approved: new Map() };
  const seed = await person(SEED.emailId, SEED.unit, SEED.name, "Owner", false);
  st.approved.set(seed.key, seed);
  const r = await freeze(h, st);
  st.sid = r.json.listId as string; st.slug = r.json.verifySlug as string;
  h.vl.set(st.sid, st); h.vl.set(st.slug, st);
  return { jar: await h.staff(email), sid: st.sid, slug: st.slug, email };
}

const listOf = (h: Harness, key: string): VlList => { const st = h.vl.get(key); if (!st) throw new Error("harness: unknown list " + key); return st; };

/** A person is added to the Voter List fixture (waiting for approval). `rec.id` is their key. The returned jar is empty: a voter can sign in only after the freeze that holds them. */
export async function enrolVoter(h: Harness, slug: string, email: string, o: { unit?: string; name?: string; capacity?: string; mobile?: string; canAttend?: boolean } = {}) {
  const st = listOf(h, slug);
  const p = await person(email, o.unit ?? "A-101", o.name ?? "Asha Sample", o.capacity ?? "Owner", o.canAttend ?? true);
  if (st.staged.has(p.key) || st.approved.has(p.key)) throw new Error("harness: this person is on the list already");
  st.staged.set(p.key, p);
  return { jar: {} as Jar, rec: { id: p.key, unit: p.unit, email: p.emailId } };
}
/** The waiting people, as `decide` items. */
export async function waiting(h: Harness, sid: string, _jar?: Jar) {
  return [...listOf(h, sid).staged.keys()].map((id) => ({ id, rev: 1 }));
}

/** The Organizer moves a person to another flat in the Voter List: the next snapshot holds a person with a new key (PLAN-AT1 M2). Returns the new key. */
export async function moveVoter(h: Harness, sid: string, recId: string, unit: string): Promise<string> {
  const st = listOf(h, sid); const old = st.approved.get(recId); if (!old) throw new Error("harness: nobody with that id");
  const moved = await person(old.emailId, unit, old.name, old.capacity, old.canAttend);
  st.approved.delete(recId); st.approved.set(moved.key, moved);
  await freeze(h, st);
  return moved.key;
}
/** The Organizer takes a person off the list: the next snapshot does not hold them. */
export async function removeVoter(h: Harness, sid: string, recId: string): Promise<Person> {
  const st = listOf(h, sid); const p = st.approved.get(recId); if (!p) throw new Error("harness: nobody with that id");
  st.approved.delete(recId); await freeze(h, st);
  return p;
}
/** A person who was taken off comes back (a new freeze with them in it). */
export async function addBack(h: Harness, sid: string, p: Person): Promise<void> { const st = listOf(h, sid); st.approved.set(p.key, p); await freeze(h, st); }
/** The next snapshot says the person may (not) attend. */
export async function setCanAttend(h: Harness, sid: string, recId: string, canAttend: boolean): Promise<void> {
  const st = listOf(h, sid); const p = st.approved.get(recId); if (!p) throw new Error("harness: nobody with that id");
  st.approved.set(recId, { ...p, canAttend }); await freeze(h, st);
}
/** The key (the id the API uses) of the approved person with this flat and/or e-mail ID. */
export function keyOf(h: Harness, sid: string, o: { unit?: string; email?: string }): string {
  const hit = [...listOf(h, sid).approved.values()].filter((p) => (o.unit === undefined || p.unit === o.unit) && (o.email === undefined || p.emailId === addressOf(o.email)));
  if (hit.length !== 1) throw new Error(`harness: ${hit.length} people match ${JSON.stringify(o)}`);
  return hit[0]!.key;
}
