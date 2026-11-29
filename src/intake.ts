// A5: the snapshot intake. A signed-in person hands over a Voter List snapshot file; we verify it against the PINNED key
// (env.SNAPSHOT_PUBLIC_KEY), and make or extend ONE att_lists row, one att_snapshots row and its att_people rows, with one signed audit line
// `snapshot.imported` (fingerprint and count; never an address or a name), all in one batch (src/audit.ts `commit`).
//
// Rules (PLAN-AT1 section 4, decisions D3 and D5):
//   * Only version 3 is taken. Versions 1 and 2 verify (src/snapshot.ts) but carry no `issuedTo`, so nothing says the signed-in person is the
//     Organizer the file was issued to (whoever held the file could claim the list), and they carry no list name or time zone either. REFUSED, with a plain message.
//   * The signed-in e-mail (an argument: the router, A6, supplies the e-mail of the person it signed in) must equal `issuedTo`, both in the one normal form (`addressOf`: trim all white space, NFC, Unicode lower case).
//   * A later snapshot of the same listId must come from the current Organizer of that list (memberships), nobody else.
//   * Same fingerprint again: nothing is written, the answer says it was already held (idempotent).
//   * Newer = a later (frozenList.cutoffAt, asOf) than the newest held. Older: refused (it would silently become the current one). Same freeze and date but a
//     different fingerprint (a re-issue: issuedAt is signed): refused too, nothing changes.
//   * A newer snapshot is a NEW att_snapshots row with its own people; old sessions keep their snapshot_id and so their own people.
//   * An erased list takes nothing.
//   * FIRST import of a list (N1 of the A5 audit): the file's signed `issuedAt` must be at most MAX_FIRST_IMPORT_AGE_MS (7 days) old and at most
//     CLOCK_ALLOWANCE_MS (5 minutes) ahead of this server's clock. Why: after a hand-over in Voter List the former Organizer still holds a genuine file issued
//     to them, and Attendance cannot ask who the Organizer is today; without a limit that old file could claim a list nobody here holds yet. A list already held is
//     not affected (its Organizer is already settled here). The limit does not replace a hand-over in Attendance, which does not exist yet.
//   * The same freeze (frozenList.fingerprint equal to the newest held one) is never taken again, whatever its asOf (N2): it has the same people, so a copy would only fill the database.
//   * Import collisions (N3): re-read up to MAX_ATTEMPTS times; if two imports still collide the answer is 503 "busy", never a raw database message.
// The guarded tables abort on a duplicate, so INSERT OR IGNORE is never used: we read first, and re-read if two imports collide (UNIQUE), up to MAX_ATTEMPTS times.
// Foreign keys are never switched off here.
import { HttpError } from "./errors";
import { commit, pseudonym, staffActor } from "./audit";
import { uid, type D1Stmt, type Env } from "./db";
import { addressOf, personKey } from "./person";
import { MAX_SNAPSHOT_BYTES, readSnapshotV3, verifySnapshot, type ImportSnapshotV3 } from "./snapshot";
import { randomHex } from "./vendor/crypto";

export const FROM_SNAPSHOT_PATH = "/api/attendance/lists/from-snapshot";
/** N1: how old a file may be when it makes a NEW list, and how far ahead of our clock its issue time may be (clock difference between the two services). */
export const MAX_FIRST_IMPORT_AGE_MS = 7 * 86_400_000;
export const CLOCK_ALLOWANCE_MS = 5 * 60_000;
/** N3: how many times a colliding import reads again before it answers "busy". */
export const MAX_ATTEMPTS = 8;

export interface IntakeBody {
  ok: boolean;
  imported?: boolean;       // false when the same file was already held
  newList?: boolean;
  listId?: string;
  verifySlug?: string;
  snapshotId?: string;
  seq?: number;
  fingerprint?: string;
  people?: number;
  asOf?: string;
  message: string;
  error?: { code: string; message: string };
}
export interface IntakeResult { status: number; body: IntakeBody }

const refuse = (status: number, code: string, message: string): never => { throw new HttpError(status, message, code); };

const PROBLEM_TEXT: Record<string, string> = {
  "no trusted key is configured": "This service has no Voter List key set up yet, so it cannot check a file. Nothing was imported.",
  "signed with a key that is not the trusted key": "This file was not signed by the Voter List this service trusts, so we have not used it.",
  "fingerprint does not match the content": "This file has been changed since it was issued (its fingerprint does not match), so we have not used it. Please send it exactly as it was issued.",
  "bad signature": "The signature on this file does not check out, so we have not used it. Please send it exactly as it was issued.",
  "unsigned": "This file is not signed, so we have not used it.",
  "unknown algorithm": "This file is signed in a way we do not accept, so we have not used it.",
  "unknown snapshotVersion": "We can read voter list files of version 1, 2 or 3 only.",
};
const problemText = (p: string) => PROBLEM_TEXT[p] ?? "This does not look like a voter list file we can use, so we have not used it. Please send the file exactly as it was issued.";

/** Rows per INSERT into att_people: 11 columns each, and D1 allows 100 bound values in one statement. */
const ROWS_PER_INSERT = 8;

type Held = { id: string; seq: number; as_of: string; frozen_cutoff_at: number; snapshot_fingerprint: string; frozen_fingerprint: string };

type Plan = { done: IntakeResult } | { stmts: D1Stmt[]; listId: string; snapshotId: string; seq: number; slug: string; newList: boolean };

async function plan(env: Env, snap: ImportSnapshotV3, email: string, now: number): Promise<Plan> {
  const list = await env.DB.prepare("SELECT id, verify_slug, erased_at FROM att_lists WHERE source_list_id = ?").bind(snap.listId).first<{ id: string; verify_slug: string; erased_at: number | null }>();
  let seq = 1;
  if (!list) {
    if (snap.issuedAt > now + CLOCK_ALLOWANCE_MS) return refuse(422, "from_the_future", "This file says it was issued later than now, so we cannot use it. Please check the clock of the Voter List, or ask it for a new file.");
    if (snap.issuedAt < now - MAX_FIRST_IMPORT_AGE_MS) return refuse(422, "too_old", "This file is more than 7 days old, so we cannot use it to start a new list here. Please ask the Voter List for a new file and send that.");
  }
  if (list) {
    if (list.erased_at !== null) return refuse(410, "erased", "This list was erased. Nothing can be added to it.");
    const org = await env.DB.prepare("SELECT email FROM memberships WHERE list_id = ? AND role = 'organizer' AND status = 'active'").bind(list.id).first<{ email: string }>();
    if (!org || org.email !== email) return refuse(403, "not_organizer", "This list already belongs to another Organizer here, so we cannot add a file for it from you. The Organizer of the list can send it.");
    const same = await env.DB.prepare("SELECT id, seq FROM att_snapshots WHERE list_id = ? AND snapshot_fingerprint = ?").bind(list.id, snap.fingerprint).first<{ id: string; seq: number }>();
    if (same) return { done: { status: 200, body: { ok: true, imported: false, newList: false, listId: list.id, verifySlug: list.verify_slug, snapshotId: same.id, seq: same.seq, fingerprint: snap.fingerprint, people: snap.people.length, asOf: snap.asOf, message: "We already hold this exact file for this list, so nothing was changed." } } };
    const held = await env.DB.prepare("SELECT id, seq, as_of, frozen_cutoff_at, snapshot_fingerprint, frozen_fingerprint FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC LIMIT 1").bind(list.id).first<Held>();
    if (held) {
      if (snap.frozenFingerprint === held.frozen_fingerprint) return refuse(409, "same_freeze", "We already hold a file for the same final list, so nothing was changed.");
      const older = snap.frozenCutoffAt < held.frozen_cutoff_at || (snap.frozenCutoffAt === held.frozen_cutoff_at && snap.asOf < held.as_of);
      if (older) return refuse(409, "older", "This file is older than the one we already hold for this list, so we have not used it. Nothing was changed. If you want the older list, ask the Voter List for a new file.");
      if (snap.frozenCutoffAt === held.frozen_cutoff_at && snap.asOf === held.as_of) return refuse(409, "same_freeze", "We already hold a file for the same final list and the same date, so nothing was changed.");
      seq = held.seq + 1;
    }
  }
  const listId = list?.id ?? uid("lst");
  const slug = list?.verify_slug ?? randomHex(8);
  const snapshotId = uid("snp");
  const code = await pseudonym(env, email);
  const keys = await Promise.all(snap.people.map((p) => personKey(p.unit, p.emailId)));
  const stmts = ((): D1Stmt[] => {
    const out: D1Stmt[] = [];
    if (!list) {
      out.push(env.DB.prepare("INSERT INTO att_lists (id, name, country, tz_offset_min, source, source_list_id, verify_slug, created_by, created_at) VALUES (?, ?, ?, ?, 'snapshot', ?, ?, ?, ?)")
        .bind(listId, snap.list.name, snap.list.country, snap.list.tzOffsetMin, snap.listId, slug, code, now));
      out.push(env.DB.prepare("INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES (?, ?, 'organizer', 'active', ?, ?)").bind(listId, email, code, now));
    }
    out.push(env.DB.prepare("INSERT INTO att_snapshots (id, list_id, seq, source, snapshot_version, as_of, snapshot_fingerprint, frozen_fingerprint, frozen_cutoff_at, people_count, imported_by, imported_at) VALUES (?, ?, ?, 'snapshot', 3, ?, ?, ?, ?, ?, ?, ?)")
      .bind(snapshotId, listId, seq, snap.asOf, snap.fingerprint, snap.frozenFingerprint, snap.frozenCutoffAt, snap.people.length, code, now));
    for (let i = 0; i < snap.people.length; i += ROWS_PER_INSERT) {
      const chunk = snap.people.slice(i, i + ROWS_PER_INSERT);
      const binds: unknown[] = [];
      chunk.forEach((p, j) => binds.push(listId, snapshotId, keys[i + j]!, "snapshot", p.unit, p.unitKey, p.emailId, p.name, p.capacity, "", p.canAttend ? 1 : 0));
      out.push(env.DB.prepare("INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, name, capacity, mobile, can_attend) VALUES " + chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")).bind(...binds));
    }
    return out;
  })();
  return { stmts, listId, snapshotId, seq, slug, newList: !list };
}

/**
 * The whole intake. `doc` is the parsed JSON of the file; `signedInEmail` is the e-mail of the signed-in person (the router supplies it; here it is an argument).
 * Never throws for a refusal: the answer carries the status and a plain message. Nothing from the file (no address, no name) is put in a message.
 */
export async function importSnapshot(env: Env, input: { doc: unknown; signedInEmail: string | null | undefined; now: number }): Promise<IntakeResult> {
  try { return await run(env, input); }
  catch (e) {
    if (e instanceof HttpError) return { status: e.status, body: { ok: false, message: e.message, error: { code: e.code, message: e.message } } };
    throw e;
  }
}

async function run(env: Env, { doc, signedInEmail, now }: { doc: unknown; signedInEmail: string | null | undefined; now: number }): Promise<IntakeResult> {
  const email = addressOf(signedInEmail);
  if (!email) return refuse(401, "sign_in", "Please sign in first.");
  if (!env.SNAPSHOT_PUBLIC_KEY) return refuse(503, "not_configured", problemText("no trusted key is configured"));

  const v = await verifySnapshot(doc, env.SNAPSHOT_PUBLIC_KEY);
  if (!v.ok) return refuse(422, "not_verified", problemText(v.problem));
  const version = (doc as { snapshotVersion: number }).snapshotVersion;
  if (version !== 3) return refuse(422, "needs_version_3", `This file is genuine, but it is an older kind (version ${version}) that does not say who it was issued to, so we cannot tell that it is for you, and it has no name for the list. Please ask the Voter List for a version 3 file and send that.`);

  const read = readSnapshotV3(doc);
  if (!read.ok) return refuse(400, "malformed", read.message);
  const snap = read.snapshot;
  if (snap.issuedTo !== email) return refuse(403, "not_issued_to_you", "This file was issued to another person, so we cannot use it for you. Only the Organizer it was issued to can send it.");

  for (let attempt = 1; ; attempt++) {
    const p = await plan(env, snap, email, now);
    if ("done" in p) return p.done;
    try {
      await commit(env, p.listId, p.stmts, "snapshot.imported", await staffActor(env, email, "organizer"),
        { fingerprint: snap.fingerprint, count: snap.people.length, version: 3, snapshotSeq: p.seq, newList: p.newList }, now);
      return { status: p.newList ? 201 : 200, body: { ok: true, imported: true, newList: p.newList, listId: p.listId, verifySlug: p.slug, snapshotId: p.snapshotId, seq: p.seq, fingerprint: snap.fingerprint, people: snap.people.length, asOf: snap.asOf,
        message: p.newList ? "The list was made from this file." : "The newer file was added. Earlier sessions keep the list they were made on." } };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const msg = String((err as Error)?.message ?? err);
      if (/this list was erased/i.test(msg)) return refuse(410, "erased", "This list was erased. Nothing can be added to it.");
      if (/UNIQUE constraint failed/i.test(msg)) {   // two imports collided: read again, the other one is now in the database
        if (attempt < MAX_ATTEMPTS) { await new Promise((r) => setTimeout(r, Math.floor(Math.random() * 5 * attempt))); continue; }
        return refuse(503, "busy", "Many people are saving at the same moment. Nothing was changed; please try again in a few seconds.");
      }
      throw err;
    }
  }
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });
const tooBig = () => json(413, { ok: false, message: `This file is too large (the most we take is ${Math.floor(MAX_SNAPSHOT_BYTES / 1024 / 1024)} MB). Nothing was imported.`, error: { code: "too_large", message: "too large" } });

/** Reads at most MAX_SNAPSHOT_BYTES of the body; null when there is more. */
async function readLimited(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_SNAPSHOT_BYTES) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_SNAPSHOT_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}

/**
 * The handler for `POST /api/attendance/lists/from-snapshot` (FROM_SNAPSHOT_PATH). The router (src/router.ts, A6) mounts it, after sign-in, the CSRF check and an
 * import rate limit (20 an hour for one person), and calls this with the e-mail of the person it signed in (null when nobody is). The body is the snapshot file as JSON.
 * 405 other methods, 401 not signed in, 413 too large, 400 not JSON, then the answers of `importSnapshot`.
 */
export async function fromSnapshotRoute(env: Env, req: Request, signedInEmail: string | null, now: number = Date.now()): Promise<Response> {
  if (req.method !== "POST") return json(405, { ok: false, message: "Please send the file with POST.", error: { code: "method", message: "POST only" } }, { allow: "POST" });
  if (!addressOf(signedInEmail)) return json(401, { ok: false, message: "Please sign in first.", error: { code: "sign_in", message: "sign in" } });
  const text = await readLimited(req);
  if (text === null) return tooBig();
  let doc: unknown;
  try { doc = JSON.parse(text); }
  catch { return json(400, { ok: false, message: "This is not a voter list file (we could not read it as JSON), so nothing was imported.", error: { code: "not_json", message: "not JSON" } }); }
  const r = await importSnapshot(env, { doc, signedInEmail, now });
  return json(r.status, r.body);
}
