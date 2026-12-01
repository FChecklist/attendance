// A7: the attendance core, ported from voter-list src/attendance.ts (sessions, marks, counts, the sheet, a voter's own rows). Not vendored: this file is Attendance's own.
// The source read the live `voters` table of a Voter List. This reads `att_people`, the people of a frozen snapshot (PLAN-AT1 sections 2a and 5, decisions D3 and D4):
//   * A session is made on the NEWEST snapshot of its list and keeps that snapshot (`att_sessions.snapshot_id`). A newer file never changes an old session's people (M7).
//   * Who can be marked, and who can mark themselves, in a session still open: a person of the session's snapshot who may attend AND is still on the NEWEST snapshot of the list
//     (same person_key, may attend there too). A person a newer file left out (or moved to another flat: a new person_key, PLAN-AT1 M2) cannot mark and cannot be marked. The same check
//     runs again inside the batch that writes the mark, so a file that lands at the same moment still wins. Marks already made stay (append-only, schema).
//   * What a session counts as `eligible`: the people of its snapshot who may attend, minus (while it is OPEN) those a newer file left out and who have no mark. A closed session counts
//     everyone of its snapshot, so its sheet and counts no longer move.
//   * Roles: `organizer` (everything) and `co-organizer` (view, mark). No role: the list is not shown to them (404). An erased list answers 410 to everyone, before any role check
//     (its id is a random 72-bit value, so this tells a stranger nothing they can use).
//   * One address normal form: `addressOf` (src/person.ts). Every e-mail ID read from a request or a session goes through it before it is compared or turned into a private code.
//   * Marks are INSERTed (never OR REPLACE or OR IGNORE: the schema triggers abort on a duplicate anyway); a second mark is refused by guards inside the same batch, so two requests at the same
//     moment give one mark and the plain answer.
//   * The signed audit lines hold private codes and ids only: no address, no name, and (changed from the source) no flat. `closed_at` is set in the same UPDATE that closes a session.
//   * The sheet: every exported cell that could start a spreadsheet formula (also after white space or an invisible character) is written with a leading apostrophe.
// Not here: the roster upload and the template (A8: src/roster.ts, src/template.ts), the public cache rules (A12), the erase route.
import { commit, guardChanged, guardExists, guardMissing, pseudonym, staffActor } from "./audit";
import { uid, type D1Stmt, type Env } from "./db";
import { ERR, MODE_WORDS, tooEarlyText, tooLateText } from "./error-messages";
import { HttpError } from "./errors";
import { addressOf } from "./person";
import { roleOf, type Role } from "./team";
import { localToMs, msToLocal, noContactDetails } from "./time";
import { toCsv } from "./vendor/csv";
import { maskEmail, maskName } from "./vendor/masking";
import { squeeze } from "./vendor/text";

export const MODES = ["in_person", "online", "offline"] as const;
export type Mode = (typeof MODES)[number];
// AT-4: the self-mark window is a setting. These are today's values, used when neither the session nor the list has one: from 15 minutes before the start until 720 minutes (12 hours) after it.
export const WINDOW_DEFAULT = { earlyMin: 15, lateMin: 720 } as const;
/** The bounds the server checks (whole minutes, both ends included). The database CHECKs in migrations/0003 say the same. */
export const WINDOW_BOUNDS = { earlyMin: [0, 1440], lateMin: [15, 2880] } as const;
const SEARCH_PAGE = 50;   // people per page on the team screen

export interface ListRow { id: string; name: string; tz_offset_min: number; erased_at: number | null }
export interface StaffCtx { env: Env; now: number; email: string; role: Role; list: ListRow }
interface SessionRow { id: string; list_id: string; snapshot_id: string; title: string; starts_at: number; place: string; mode: Mode; status: "open" | "closed"; created_by: string; created_at: number; closed_at: number | null; self_early_min: number | null; self_late_min: number | null }
interface PersonRow { person_key: string; unit: string; name: string; email_id: string }

/** What each role may do. The Organizer may do everything. A co-organizer sees the session and marks people, with names and e-mail IDs partly hidden (the rule of the Voter List). */
export const CAN = { view: ["organizer", "co-organizer"], attendSetup: ["organizer"], attendMark: ["organizer", "co-organizer"], fullExport: ["organizer"] } as const satisfies Record<string, readonly Role[]>;
export function need(ctx: Pick<StaffCtx, "role">, action: keyof typeof CAN): void {
  if (!(CAN[action] as readonly Role[]).includes(ctx.role)) throw new HttpError(403, ERR.forbidden, "forbidden");
}
/** Only the Organizer sees names and e-mail IDs unmasked. */
export const seesFull = (ctx: Pick<StaffCtx, "role">): boolean => (CAN.fullExport as readonly Role[]).includes(ctx.role);
const viewOf = (ctx: Pick<StaffCtx, "role">): "full" | "limited" => (seesFull(ctx) ? "full" : "limited");

const erasedError = () => new HttpError(410, ERR.erased, "erased");
const isErased = (e: unknown) => /this list was erased/i.test(String((e as Error)?.message ?? e));
const notErased = (l: ListRow) => { if (l.erased_at !== null) throw erasedError(); };

export const getList = (env: Env, id: string): Promise<ListRow | null> => env.DB.prepare("SELECT id, name, tz_offset_min, erased_at FROM att_lists WHERE id = ?").bind(id).first<ListRow>();

/** The signed-in staff member's role in a list. An erased list is 410 for everyone; a person who is not on the list's team gets 404 (the list is not confirmed to them); `email` is in the normal form (the session gives it so). */
export async function staffCtx(env: Env, now: number, email: string, listId: string): Promise<StaffCtx> {
  const list = await getList(env, listId);
  if (list) notErased(list);
  const who = addressOf(email);
  const role = list && who ? await roleOf(env, list.id, who) : null;
  if (!list || !role || !who) throw new HttpError(404, ERR.notFound, "not_found");
  return { env, now, email: who, role, list };
}

// ------------------------------------------------------------------------------------------------------------------ who is on the list for a session
/** The id of the newest snapshot of a list (highest seq), or null. */
const newestSnapshot = async (env: Env, listId: string): Promise<string | null> => (await env.DB.prepare("SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC LIMIT 1").bind(listId).first<{ id: string }>())?.id ?? null;

const NEWEST = "(SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC LIMIT 1)";
/** The person is on the newest snapshot of the list and may attend there (binds: list id once). `p` is the person row of the session's snapshot. */
const STILL_THERE = `EXISTS (SELECT 1 FROM att_people n WHERE n.list_id = p.list_id AND n.snapshot_id = ${NEWEST} AND n.person_key = p.person_key AND n.can_attend = 1)`;

/**
 * The people of a session. `markable`: only those who can be marked or mark themselves now (on the newest snapshot too). Otherwise the people the sheet and the counts show: an open session
 * drops those a newer file left out unless they have a mark; a closed session shows everyone of its snapshot.
 */
function rollQuery(select: string, s: SessionRow, markable: boolean, extra = "", extraBinds: unknown[] = []): { sql: string; binds: unknown[] } {
  let where = "p.list_id = ? AND p.snapshot_id = ? AND p.can_attend = 1"; const binds: unknown[] = [s.list_id, s.snapshot_id];
  if (markable) { where += ` AND ${STILL_THERE}`; binds.push(s.list_id); }
  else if (s.status === "open") { where += ` AND (${STILL_THERE} OR EXISTS (SELECT 1 FROM att_marks m WHERE m.session_id = ? AND m.person_key = p.person_key))`; binds.push(s.list_id, s.id); }
  return { sql: `SELECT ${select} FROM att_people p WHERE ${where}${extra}`, binds: [...binds, ...extraBinds] };
}
const ORDER = " ORDER BY p.unit_key, p.name, p.person_key";
async function roll(env: Env, s: SessionRow): Promise<PersonRow[]> {
  const q = rollQuery("p.person_key, p.unit, p.name, p.email_id", s, false, ORDER);
  return (await env.DB.prepare(q.sql).bind(...q.binds).all<PersonRow>()).results;
}
async function countRoll(env: Env, s: SessionRow): Promise<number> {
  // 0.19.0: when the session's own file IS the newest one, everybody of it who may attend is "still there" by definition, so the second look at each row (STILL_THERE, one more read per person)
  // is not needed and the number is the same. A newer file, or a closed session, takes the full rule as before.
  if (s.status === "open" && (await newestSnapshot(env, s.list_id)) === s.snapshot_id) return (await env.DB.prepare("SELECT COUNT(*) AS n FROM att_people p WHERE p.list_id = ? AND p.snapshot_id = ? AND p.can_attend = 1").bind(s.list_id, s.snapshot_id).first<{ n: number }>())?.n ?? 0;
  const q = rollQuery("COUNT(*) AS n", s, false);
  return (await env.DB.prepare(q.sql).bind(...q.binds).first<{ n: number }>())?.n ?? 0;
}
async function markable(env: Env, s: SessionRow, key: string): Promise<PersonRow | null> {
  const q = rollQuery("p.person_key, p.unit, p.name, p.email_id", s, true, " AND p.person_key = ?", [key]);
  return env.DB.prepare(q.sql).bind(...q.binds).first<PersonRow>();
}
async function markableByEmail(env: Env, s: SessionRow, email: string): Promise<PersonRow[]> {
  const q = rollQuery("p.person_key, p.unit, p.name, p.email_id", s, true, " AND p.email_id = ?" + ORDER, [email]);
  return (await env.DB.prepare(q.sql).bind(...q.binds).all<PersonRow>()).results;
}
const presentCount = async (env: Env, sessionId: string): Promise<number> => (await env.DB.prepare("SELECT COUNT(*) AS n FROM att_marks WHERE session_id = ?").bind(sessionId).first<{ n: number }>())?.n ?? 0;
async function counts(env: Env, s: SessionRow) { return { eligible: await countRoll(env, s), present: await presentCount(env, s.id) }; }

/** One session as a page reads it. The title and the place are free text typed by the Organizer, so `withText` false leaves both out (the time, how, state and counts stay). */
const viewSession = (s: SessionRow, tz: number, c: { eligible: number; present: number }, withText = true) => ({
  id: s.id, ...(withText ? { title: s.title } : {}), startsAt: msToLocal(s.starts_at, tz), ...(withText ? { place: s.place } : {}), mode: s.mode, modeText: MODE_WORDS[s.mode], status: s.status, closedAt: s.closed_at, counts: c,
});

/** A number of whole minutes inside the bounds, or null for "not set here" (missing, null or an empty box). Anything else is refused in the plain words, never rounded. */
function minutesOrNull(v: unknown, [lo, hi]: readonly [number, number]): number | null {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return null;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,5}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (!Number.isInteger(n) || n < lo || n > hi) throw new HttpError(400, ERR.badWindow, "bad_window");
  return n;
}
export interface WindowInput { selfMarkEarlyMin?: unknown; selfMarkLateMin?: unknown }
const windowInput = (i: WindowInput) => ({ early: minutesOrNull(i.selfMarkEarlyMin, WINDOW_BOUNDS.earlyMin), late: minutesOrNull(i.selfMarkLateMin, WINDOW_BOUNDS.lateMin) });
type From = "session" | "list" | "default";
/** The window a session has right now: the session's own value, else the list's, else today's value. `from` says which one each number came from. */
async function windowOf(env: Env, s: SessionRow) {
  const l = await env.DB.prepare("SELECT self_early_min, self_late_min FROM att_lists WHERE id = ?").bind(s.list_id).first<{ self_early_min: number | null; self_late_min: number | null }>();
  const pick = (own: number | null, list: number | null | undefined, d: number): { v: number; from: From } => (own !== null ? { v: own, from: "session" } : list !== null && list !== undefined ? { v: list, from: "list" } : { v: d, from: "default" });
  const e = pick(s.self_early_min, l?.self_early_min, WINDOW_DEFAULT.earlyMin), t = pick(s.self_late_min, l?.self_late_min, WINDOW_DEFAULT.lateMin);
  return { earlyMin: e.v, lateMin: t.v, earlyFrom: e.from, lateFrom: t.from };
}
const windowRules = () => ({ defaults: WINDOW_DEFAULT, bounds: WINDOW_BOUNDS });

async function sessionOf(env: Env, listId: string, id: string): Promise<SessionRow> {
  const s = await env.DB.prepare("SELECT * FROM att_sessions WHERE list_id = ? AND id = ?").bind(listId, id).first<SessionRow>();
  if (!s) throw new HttpError(404, ERR.notFound, "not_found");
  return s;
}

/** Free text shown on public pages: control characters are removed before anything else. */
export const noControls = (v: unknown) => String(v ?? "").replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "");

export interface SessionInput extends WindowInput { title?: unknown; startsAt?: unknown; place?: unknown; mode?: unknown }

export async function createSession(ctx: StaffCtx, input: SessionInput) {
  need(ctx, "attendSetup");
  const title = squeeze(noControls(input.title)); if (title.length < 2 || title.length > 80) throw new HttpError(400, ERR.badTitle, "bad_title");
  const place = squeeze(noControls(input.place)).slice(0, 120);
  noContactDetails(title, "the title"); noContactDetails(place, "the place");
  if (!(MODES as readonly string[]).includes(String(input.mode))) throw new HttpError(400, ERR.badMode, "bad_mode");
  const at = localToMs(String(input.startsAt ?? ""), ctx.list.tz_offset_min); if (at === null) throw new HttpError(400, ERR.badTime, "bad_time");
  const win = windowInput(input);   // AT-4: optional; none given = the session follows the list's value, or today's
  const snapshotId = await newestSnapshot(ctx.env, ctx.list.id);   // a session runs on a frozen list only (decision D3)
  if (!snapshotId) throw new HttpError(409, ERR.noFrozenList, "no_snapshot");
  const id = uid("att");
  let seq: number;
  try {
    seq = await commit(ctx.env, ctx.list.id, [
      ctx.env.DB.prepare("INSERT INTO att_sessions (id, list_id, snapshot_id, title, starts_at, place, mode, status, created_by, created_at, self_early_min, self_late_min) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)").bind(id, ctx.list.id, snapshotId, title, at, place, String(input.mode), await pseudonym(ctx.env, ctx.email), ctx.now, win.early, win.late),
    ], "attendance.session_created", await staffActor(ctx.env, ctx.email, ctx.role), { session: id, mode: String(input.mode), ...(win.early !== null ? { earlyMin: win.early } : {}), ...(win.late !== null ? { lateMin: win.late } : {}) }, ctx.now);
  } catch (e) { if (isErased(e)) throw erasedError(); throw e; }
  const s = await sessionOf(ctx.env, ctx.list.id, id);
  return { session: viewSession(s, ctx.list.tz_offset_min, await counts(ctx.env, s)), audit: seq };
}

export async function listSessions(ctx: StaffCtx) {
  need(ctx, "view");
  const rs = await ctx.env.DB.prepare("SELECT * FROM att_sessions WHERE list_id = ? ORDER BY starts_at DESC, id LIMIT 200").bind(ctx.list.id).all<SessionRow>();
  const out = []; for (const s of rs.results) out.push(viewSession(s, ctx.list.tz_offset_min, await counts(ctx.env, s)));
  return { sessions: out };
}

type MarkRow = { person_key: string; method: string; marked_at: number; unit_at_mark: string };
const marksOf = async (env: Env, sessionId: string) => new Map((await env.DB.prepare("SELECT person_key, method, marked_at, unit_at_mark FROM att_marks WHERE session_id = ?").bind(sessionId).all<MarkRow>()).results.map((m) => [m.person_key, m]));

/** One session for the team: counts, who is present (masked for a co-organizer), which view this is, and a find box. The Organizer finds a person by flat / member ID or name; a co-organizer by flat / member ID only, because a name typed into the box must not show which row holds it. */
export async function openSession(ctx: StaffCtx, id: string, find = "", offset = 0) {
  need(ctx, "view");
  const s = await sessionOf(ctx.env, ctx.list.id, id);
  const full = seesFull(ctx);
  const marks = await marksOf(ctx.env, id);
  const q = squeeze(find).toLowerCase();
  const lines = await roll(ctx.env, s);
  // AT-4: only the Organizer finds by name or e-mail ID (a co-organizer sees both masked, so a match on them would tell which row holds a typed name or address). The list is paged: `page` says where this page is.
  const matches = lines.filter((l) => !q || l.unit.toLowerCase().includes(q) || (full && (l.name.toLowerCase().includes(q) || l.email_id.toLowerCase().includes(q))));
  const at = Number.isInteger(offset) && offset > 0 ? Math.min(offset, matches.length) : 0;
  const shown = matches.slice(at, at + SEARCH_PAGE)
    .map((l) => ({ voterId: l.person_key, unit: marks.get(l.person_key)?.unit_at_mark ?? l.unit, name: full ? l.name : maskName(l.name), email: full ? l.email_id : maskEmail(l.email_id), present: marks.has(l.person_key), method: marks.get(l.person_key)?.method ?? null, markedAt: marks.get(l.person_key)?.marked_at ?? null }));
  return { session: viewSession(s, ctx.list.tz_offset_min, { eligible: lines.length, present: marks.size }), people: shown, view: viewOf(ctx), page: { offset: at, size: SEARCH_PAGE, total: matches.length, hasMore: at + SEARCH_PAGE < matches.length }, window: await windowOf(ctx.env, s), windowRules: windowRules() };
}

/** 0.19.0: the count-only read the page polls. The same checks as `openSession` (`need(view)` here, the list and the team in `staffCtx`), and only the counts, the status and the self-mark window (four small values) come back: no names, e-mail IDs, flats, title or place. */
export async function sessionCount(ctx: StaffCtx, id: string) {
  need(ctx, "view");
  const s = await sessionOf(ctx.env, ctx.list.id, id);
  return { id: s.id, status: s.status, counts: await counts(ctx.env, s), window: await windowOf(ctx.env, s) };   // the window (minutes and where each came from) is what the full read says; it can change from another device, so the poll must see it
}

/** A cell that a spreadsheet could read as a formula (after white space or an invisible character too) is written as text, with a leading apostrophe. The vendored CSV writer does the same for the plain case; this is the wider rule, applied first to every cell. */
const FORMULA = /^[\s\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]*[=+\-@]/u;
export const safeCell = (v: unknown): string => { const s = v === null || v === undefined ? "" : String(v); return FORMULA.test(s) ? "'" + s : s; };

/** A simple attendance sheet for one session, as CSV: everyone who may attend, present or not. A co-organizer gets the limited view: names and e-mail IDs partly hidden, said in the column names and in the file name. Every download leaves a row in the signed log. */
export async function sheetCsv(ctx: StaffCtx, id: string) {
  need(ctx, "view");
  const s = await sessionOf(ctx.env, ctx.list.id, id);
  const full = seesFull(ctx);
  const marks = await marksOf(ctx.env, id);
  const lines = await roll(ctx.env, s);
  const rows: unknown[][] = [["Flat / House / Member ID", full ? "Name" : "Name (partly hidden)", full ? "E-mail ID" : "E-mail ID (partly hidden)", "Present", "Marked how", "Marked at"]];
  for (const l of lines) {
    const m = marks.get(l.person_key);
    rows.push([m?.unit_at_mark ?? l.unit, full ? l.name : maskName(l.name), full ? l.email_id : maskEmail(l.email_id), m ? "Yes" : "No", m ? (m.method === "email" ? "E-mail code" : "Organizer or co-organizer") : "", m ? msToLocal(m.marked_at, ctx.list.tz_offset_min) : ""]);
  }
  try { await commit(ctx.env, ctx.list.id, [], "attendance.sheet_exported", await staffActor(ctx.env, ctx.email, ctx.role), { session: s.id, lines: lines.length, full }, ctx.now); }
  catch (e) { if (isErased(e)) throw erasedError(); throw e; }
  return { body: toCsv(rows.map((r) => r.map(safeCell))), type: "text/csv; charset=utf-8", filename: full ? "attendance-sheet.csv" : "attendance-sheet-limited.csv", view: viewOf(ctx) };
}

/** For a signed-in voter: where this e-mail ID is on the list now (flat / member ID only), so the page can ask which one when there is more than one. Only the rows of this e-mail ID, on the newest snapshot. */
export async function myRows(env: Env, list: ListRow, email: string) {
  notErased(list);
  const who = addressOf(email);
  const mine = who ? (await env.DB.prepare(`SELECT p.person_key, p.unit FROM att_people p WHERE p.list_id = ? AND p.snapshot_id = ${NEWEST} AND p.can_attend = 1 AND p.email_id = ?${ORDER}`).bind(list.id, list.id, who).all<{ person_key: string; unit: string }>()).results : [];
  return { email: who ?? "", list: list.name, rows: mine.map((l) => ({ voterId: l.person_key, unit: l.unit })) };
}

const KEY = /^[0-9a-f]{64}$/;
const SQL_SAME_MARK = "SELECT 1 FROM att_marks WHERE session_id = ? AND person_key = ?";
// An e-mail ID counts as one person, even when it is on more than one flat: it can mark one person in a session. (The team marks by flat and is not held to this;
// the database holds the same rule for every mark made by e-mail code, so two requests at the same moment still give one mark.)
const SQL_BY_THIS_EMAIL = "SELECT 1 FROM att_marks WHERE session_id = ? AND method = 'email' AND marked_by = ? AND person_key <> ?";   // another person: the same one twice is "already marked present"

async function mark(env: Env, list: ListRow, s: SessionRow, personKey: string, method: "email" | "organizer", actorEmail: string, actorRole: string, now: number) {
  notErased(list);
  if (s.status !== "open") throw new HttpError(409, ERR.closed, "closed");
  const actor = addressOf(actorEmail); if (!actor) throw new HttpError(401, ERR.signedOut, "signed_out");
  const person = KEY.test(personKey) ? await markable(env, s, personKey) : null;
  if (!person) throw new HttpError(404, ERR.personNotOnList, "not_on_list");   // not on the session's snapshot, may not attend, or left out by a newer file
  if (await env.DB.prepare(SQL_SAME_MARK).bind(s.id, personKey).first()) throw new HttpError(409, ERR.alreadyPresent, "already_present");
  const pid = await pseudonym(env, actor);
  if (method === "email" && (await env.DB.prepare(SQL_BY_THIS_EMAIL).bind(s.id, pid, personKey).first())) throw new HttpError(409, ERR.onePerEmail, "one_per_email");
  const stillThere = rollQuery("1", s, true, " AND p.person_key = ?", [personKey]);
  const stmts: D1Stmt[] = [
    guardExists(env, ERR.closedMeanwhile, "SELECT 1 FROM att_sessions WHERE id = ? AND status = 'open'", s.id),
    guardExists(env, ERR.personNotOnList, stillThere.sql, ...stillThere.binds),   // a newer file that lands at the same moment still wins
    guardMissing(env, ERR.alreadyPresent, SQL_SAME_MARK, s.id, personKey),
    ...(method === "email" ? [guardMissing(env, ERR.onePerEmail, SQL_BY_THIS_EMAIL, s.id, pid, personKey)] : []),
    env.DB.prepare("INSERT INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(s.id, s.list_id, s.snapshot_id, personKey, method, pid, now, person.unit),
  ];
  // the signed log names the person and the marker only by private codes; no flat, no name, no address
  const voter = await pseudonym(env, person.email_id + "|" + personKey);
  try { await commit(env, list.id, stmts, "attendance.marked", { pid, role: actorRole }, { session: s.id, voter, method, mode: s.mode }, now); }
  catch (e) {
    if (isErased(e)) throw erasedError();
    // A second mark that lands between the reads above and the batch: the database says so as a guard message or as a UNIQUE failure. The plain answers: the same person again is
    // "already marked present"; another person by the same e-mail ID is "one person".
    const text = String((e as Error)?.message ?? e);
    if (e instanceof HttpError && e.status === 409 && e.message === ERR.onePerEmail) throw new HttpError(409, ERR.onePerEmail, "one_per_email");
    if (e instanceof HttpError && e.status === 409 && e.message === ERR.alreadyPresent) throw new HttpError(409, ERR.alreadyPresent, "already_present");
    if (/UNIQUE constraint failed:.*att_marks/i.test(text)) {
      if (await env.DB.prepare(SQL_SAME_MARK).bind(s.id, personKey).first()) throw new HttpError(409, ERR.alreadyPresent, "already_present");
      if (method === "email" && /marked_by|ux_att_marks_one_self_mark/i.test(text)) throw new HttpError(409, ERR.onePerEmail, "one_per_email");
    }
    throw e;
  }
  return { ok: true, present: true, unit: person.unit, method };
}

/** The Organizer or a co-organizer marks a person present (the way for in person and offline sessions). */
export async function markByTeam(ctx: StaffCtx, sessionId: string, voterId: unknown) {
  need(ctx, "attendMark");
  const s = await sessionOf(ctx.env, ctx.list.id, sessionId);
  const r = await mark(ctx.env, ctx.list, s, String(voterId ?? "").slice(0, 64), "organizer", ctx.email, ctx.role, ctx.now);
  return { ...r, counts: await counts(ctx.env, s) };
}

/** A voter who signed in with the code sent to their e-mail ID marks themselves, only in an online session. `email` is the signed-in address. */
export async function markSelf(env: Env, now: number, list: ListRow, email: string, sessionId: string, voterId?: unknown) {
  notErased(list);
  const s = await sessionOf(env, list.id, sessionId);
  if (s.mode !== "online") throw new HttpError(403, ERR.notOnline, "not_online");
  const win = await windowOf(env, s);   // read at the moment of the mark, so a changed window counts from the next press
  if (now < s.starts_at - win.earlyMin * 60_000) throw new HttpError(403, tooEarlyText(win.earlyMin), "too_early");
  if (now > s.starts_at + win.lateMin * 60_000) throw new HttpError(403, tooLateText(win.lateMin), "too_late");
  const who = addressOf(email);
  const mine = who ? await markableByEmail(env, s, who) : [];
  if (!mine.length) throw new HttpError(403, ERR.emailNotOnList, "not_on_list");
  const want = voterId === undefined ? "" : String(voterId).slice(0, 64);
  const line = want ? mine.find((l) => l.person_key === want) : mine.length === 1 ? mine[0] : undefined;
  if (!line) throw new HttpError(400, ERR.whichOne, "which_one");
  const r = await mark(env, list, s, line.person_key, "email", who!, "voter", now);
  return { ...r, counts: await counts(env, s) };
}

/** AT-4: what the list's own window setting says (the Organizer or a co-organizer may look). `earlyMin` and `lateMin` are null where the list has none and today's value is used. */
export async function listWindow(ctx: StaffCtx) {
  need(ctx, "view");
  const l = await ctx.env.DB.prepare("SELECT self_early_min, self_late_min FROM att_lists WHERE id = ?").bind(ctx.list.id).first<{ self_early_min: number | null; self_late_min: number | null }>();
  return { window: { earlyMin: l?.self_early_min ?? null, lateMin: l?.self_late_min ?? null }, ...windowRules() };
}
/** AT-4: the Organizer sets the list's window (both numbers are replaced together; an empty one goes back to today's value). It applies to every session of the list that has no value of its own, from the next mark. */
export async function setListWindow(ctx: StaffCtx, input: WindowInput) {
  need(ctx, "attendSetup");
  const w = windowInput(input);
  try {
    await commit(ctx.env, ctx.list.id, [
      ctx.env.DB.prepare("UPDATE att_lists SET self_early_min = ?, self_late_min = ? WHERE id = ? AND erased_at IS NULL").bind(w.early, w.late, ctx.list.id), guardChanged(ctx.env, ERR.erased),
    ], "attendance.window_set", await staffActor(ctx.env, ctx.email, ctx.role), { scope: "list", earlyMin: w.early, lateMin: w.late }, ctx.now);
  } catch (e) { if (isErased(e)) throw erasedError(); throw e; }
  return { window: { earlyMin: w.early, lateMin: w.late }, ...windowRules() };
}
/** AT-4: the Organizer sets the window of one session that is still open (both numbers replaced together; an empty one follows the list). A closed session keeps what it had. */
export async function setSessionWindow(ctx: StaffCtx, sessionId: string, input: WindowInput) {
  need(ctx, "attendSetup");
  const w = windowInput(input);
  const s = await sessionOf(ctx.env, ctx.list.id, sessionId);
  if (s.status !== "open") throw new HttpError(409, ERR.closed, "closed");
  try {
    await commit(ctx.env, ctx.list.id, [
      ctx.env.DB.prepare("UPDATE att_sessions SET self_early_min = ?, self_late_min = ? WHERE id = ? AND status = 'open'").bind(w.early, w.late, s.id), guardChanged(ctx.env, ERR.closedMeanwhile),
    ], "attendance.window_set", await staffActor(ctx.env, ctx.email, ctx.role), { scope: "session", session: s.id, earlyMin: w.early, lateMin: w.late }, ctx.now);
  } catch (e) { if (isErased(e)) throw erasedError(); throw e; }
  return { window: await windowOf(ctx.env, await sessionOf(ctx.env, ctx.list.id, s.id)), ...windowRules() };
}

export async function closeSession(ctx: StaffCtx, sessionId: string) {
  need(ctx, "attendSetup");
  const s = await sessionOf(ctx.env, ctx.list.id, sessionId);
  try {
    await commit(ctx.env, ctx.list.id, [
      ctx.env.DB.prepare("UPDATE att_sessions SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'").bind(ctx.now, s.id), guardChanged(ctx.env, ERR.alreadyClosed),
    ], "attendance.session_closed", await staffActor(ctx.env, ctx.email, ctx.role), { session: s.id }, ctx.now);
  } catch (e) { if (isErased(e)) throw erasedError(); throw e; }
  const done = await sessionOf(ctx.env, ctx.list.id, s.id);
  return { session: viewSession(done, ctx.list.tz_offset_min, await counts(ctx.env, done)) };
}

/** Is this e-mail ID one of the people on the newest snapshot who may attend? */
async function onTheList(env: Env, listId: string, email: string | null): Promise<boolean> {
  const who = addressOf(email);
  return !!who && !!(await env.DB.prepare(`SELECT 1 AS x FROM att_people p WHERE p.list_id = ? AND p.snapshot_id = ${NEWEST} AND p.can_attend = 1 AND p.email_id = ? LIMIT 1`).bind(listId, listId, who).first());
}

/**
 * Public: times, how, state and counts. No names, no e-mail IDs, no flat numbers.
 * The title and the place are free text typed by the Organizer. On a link that anyone can reach they are shown only to a voter who signed in with the e-mail code
 * for this link and is on its list: `viewer` is that e-mail ID, or null. `personal` says the answer holds text for this voter only, so the caller must not let it be cached or shared.
 */
export async function publicSessions(env: Env, list: ListRow, viewer: string | null = null) {
  notErased(list);
  const rs = await env.DB.prepare("SELECT * FROM att_sessions WHERE list_id = ? ORDER BY starts_at DESC, id LIMIT 100").bind(list.id).all<SessionRow>();
  const personal = await onTheList(env, list.id, viewer);
  const out = []; for (const s of rs.results) out.push(viewSession(s, list.tz_offset_min, await counts(env, s), personal));
  return { body: { list: list.name, sessions: out }, personal };
}
export async function publicSession(env: Env, list: ListRow, id: string, viewer: string | null = null) {
  notErased(list);
  const s = await sessionOf(env, list.id, id);
  const personal = await onTheList(env, list.id, viewer);
  return { body: { list: list.name, session: viewSession(s, list.tz_offset_min, await counts(env, s), personal) }, personal };
}

/**
 * A12: what the signed counts file says about one session (src/outbound.ts). No title, no place, no name, no flat, no address: the public view without the text of a signed-in voter.
 * The same numbers as `publicSession`, from the same `counts`, plus the start as a moment (`startsAtMs`).
 */
export async function sessionFacts(env: Env, list: ListRow, id: string) {
  notErased(list);
  const s = await sessionOf(env, list.id, id);
  return { id: s.id, startsAt: msToLocal(s.starts_at, list.tz_offset_min), startsAtMs: s.starts_at, mode: s.mode, status: s.status, closedAt: s.closed_at, counts: await counts(env, s) };
}

/** A12: has this person (found by flat and e-mail ID, on the session's own snapshot) a mark in this session? One query, the same for a person who is not on the list and a person with no mark. Null session = no such session in this list. */
export async function presentInSession(env: Env, list: ListRow, sessionId: string, unitKey: string, emailId: string): Promise<boolean | null> {
  notErased(list);
  const s = await env.DB.prepare("SELECT id FROM att_sessions WHERE list_id = ? AND id = ?").bind(list.id, sessionId).first<{ id: string }>();
  if (!s) return null;
  return !!(await env.DB.prepare(
    "SELECT 1 AS x FROM att_marks m JOIN att_people p ON p.snapshot_id = m.snapshot_id AND p.person_key = m.person_key WHERE m.session_id = ? AND p.list_id = ? AND p.unit_key = ? AND p.email_id = ? LIMIT 1",
  ).bind(s.id, list.id, unitKey, emailId).first());
}
