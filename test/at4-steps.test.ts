// AT-4 (first slice): the stepwise screen for the team, and the self-mark window as a setting.
// What existed before this slice (so it is not rebuilt): sessions, marks by the team in every mode, marks by e-mail code in online sessions, the count, close, the sheet, roles, and a
// three-step page (list, sessions, mark and close). What this slice adds: the window as a setting (a migration, three routes), a paged and searchable list, a second step on the page before a
// mark and before a close, the live count, the five steps, and the rules of the screen (stale answers, reads that bypass the cache, saved-but-reload-failed, 401).
// Everything runs through the real handler (src/router.ts) on the real migrations with a fixed clock; the page tests run the REAL page scripts on the fake document (test/page-dom.ts).
// All people are made up (sample.example).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { auditAll, verifyAudit } from "../src/audit";
import { ERR } from "../src/error-messages";
import { enrolVoter, keyOf, makeHarness, newList, waiting, type Harness } from "./harness";
import { FEl, openPage, type Page } from "./page-dom";
import { bodyV3, signDoc } from "./signin-helpers";

const read = (p: string) => readFileSync(p, "utf8");
const ORG = "organizer@sample.example";
const START = Date.UTC(2026, 11, 5, 12, 30);   // "2026-12-05T18:00" in India
const MIN = 60_000, HOUR = 3_600_000;

// ------------------------------------------------------------------------------------------------ the server
async function society(extra = 0) {
  const h = await makeHarness(); const { jar, sid, slug } = await newList(h);
  await enrolVoter(h, slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample" });
  await enrolVoter(h, slug, "bharat@sample.example", { unit: "B-2", name: "Bharat Sample" });
  for (let i = 0; i < extra; i++) await enrolVoter(h, slug, `member${String(i).padStart(3, "0")}@sample.example`, { unit: `M-${String(i).padStart(3, "0")}`, name: `Member ${String(i).padStart(3, "0")} Sample` });
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, jar);
  const coJar = await h.staff("co@sample.example");
  return { h, jar, coJar, sid, slug, asha: keyOf(h, sid, { email: "asha@sample.example" }), bharat: keyOf(h, sid, { email: "bharat@sample.example" }) };
}
type S = Awaited<ReturnType<typeof society>>;
const mk = async (s: S, mode = "online", extra: Record<string, unknown> = {}) => (await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode, ...extra }, s.jar)).json.session.id as string;
const here = async (s: S, id: string, email = "asha@sample.example") => s.h.call("POST", `/api/v/${s.slug}/attendance/${id}/here`, {}, await s.h.member(s.slug, email));
const sessionWin = (s: S, id: string, body: Record<string, unknown>, jar = s.jar) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/window`, body, jar);
const listWin = (s: S, body: Record<string, unknown>, jar = s.jar) => s.h.call("POST", `/api/lists/${s.sid}/attendance/window`, body, jar);
const detail = (s: S, id: string, q = "", jar = s.jar) => s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${id}${q}`, undefined, jar);
const cols = (s: S, id: string) => s.h.raw.query("SELECT self_early_min AS e, self_late_min AS l FROM att_sessions WHERE id = ?").get(id) as { e: number | null; l: number | null };
const listCols = (s: S) => s.h.raw.query("SELECT self_early_min AS e, self_late_min AS l FROM att_lists WHERE id = ?").get(s.sid) as { e: number | null; l: number | null };
/** The clock of a test jumps by days; a staff session lasts hours, so the people sign in again after a jump. */
const relog = async (s: S) => { s.jar = await s.h.staff(ORG); s.coJar = await s.h.staff("co@sample.example"); };
const marks = (s: S) => (s.h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get() as { n: number }).n;

describe("the window with today's values (nothing typed): the self-mark time is unchanged", () => {
  test("a session made with no window uses 15 minutes before and 12 hours after, to the millisecond, with the old words", async () => {
    const s = await society(); const id = await mk(s);
    expect(cols(s, id)).toEqual({ e: null, l: null }); expect(listCols(s)).toEqual({ e: null, l: null });
    s.h.clock.now = START - 15 * MIN - 1;
    let r = await here(s, id); expect(r.status).toBe(403); expect(r.json.code).toBe("too_early"); expect(r.json.error).toBe(ERR.tooEarly);
    expect(r.json.error).toBe("This session has not started yet. Please try again 15 minutes before it starts.");
    expect(marks(s)).toBe(0);
    s.h.clock.now = START - 15 * MIN; r = await here(s, id); expect(r.status).toBe(200); expect(marks(s)).toBe(1);
    s.h.clock.now = START + 12 * HOUR; r = await here(s, id, "bharat@sample.example"); expect(r.status).toBe(200);
    const s2 = await society(); const id2 = await mk(s2); s2.h.clock.now = START + 12 * HOUR + 1;
    r = await here(s2, id2); expect(r.status).toBe(403); expect(r.json.code).toBe("too_late"); expect(r.json.error).toBe(ERR.tooLate);
    expect(r.json.error).toBe("This session ended more than 12 hours ago. Please ask the Organizer or a co-organizer to mark you present.");
  });
  test("the team sees which window a session has and where each number comes from, with the bounds the server checks", async () => {
    const s = await society(); const id = await mk(s); const d = (await detail(s, id)).json;
    expect(d.window).toEqual({ earlyMin: 15, lateMin: 720, earlyFrom: "default", lateFrom: "default" });
    expect(d.windowRules).toEqual({ defaults: { earlyMin: 15, lateMin: 720 }, bounds: { earlyMin: [0, 1440], lateMin: [15, 2880] } });
    expect((await s.h.call("GET", `/api/lists/${s.sid}/attendance/window`, undefined, s.coJar)).json.window).toEqual({ earlyMin: null, lateMin: null });   // a co-organizer may look
  });
  test("the public view, the public list and the signed counts file carry no window (nothing new leaves the team's screen)", async () => {
    const s = await society(); const id = await mk(s, "online", { selfMarkEarlyMin: 30, selfMarkLateMin: 90 });
    const pub = await s.h.call("GET", `/api/v/${s.slug}/attendance/${id}`); const lst = await s.h.call("GET", `/api/v/${s.slug}/attendance`); const cf = await s.h.call("GET", `/api/v/${s.slug}/attendance/${id}/counts.json`);
    for (const r of [pub, lst, cf]) { expect(r.status).toBe(200); expect(r.text).not.toMatch(/window|earlyMin|lateMin|self_/i); }
  });
});

describe("the window typed by the Organizer", () => {
  test("a session window: the typed numbers are the boundaries, inclusive, and the refusals say the typed numbers", async () => {
    const s = await society(); const id = await mk(s, "online", { selfMarkEarlyMin: 60, selfMarkLateMin: 30 });
    expect(cols(s, id)).toEqual({ e: 60, l: 30 });
    s.h.clock.now = START - 60 * MIN - 1;   // today's 15 minutes would also refuse; the next lines would pass at today's values and fail at the typed ones
    let r = await here(s, id); expect(r.status).toBe(403); expect(r.json.code).toBe("too_early"); expect(r.json.error).toBe("This session has not started yet. Please try again 1 hour before it starts.");
    s.h.clock.now = START - 60 * MIN; r = await here(s, id); expect(r.status).toBe(200);   // 45 minutes outside today's window, inside the typed one
    s.h.clock.now = START + 30 * MIN; r = await here(s, id, "bharat@sample.example"); expect(r.status).toBe(200);   // 11 hours 30 minutes before today's end
    const t = await society(); const id2 = await mk(t, "online", { selfMarkEarlyMin: 60, selfMarkLateMin: 30 });
    t.h.clock.now = START + 30 * MIN + 1; r = await here(t, id2); expect(r.status).toBe(403); expect(r.json.code).toBe("too_late");
    expect(r.json.error).toBe("This session started more than 30 minutes ago. Please ask the Organizer or a co-organizer to mark you present."); expect(marks(t)).toBe(0);
  });
  test("a longer window than today's: 24 hours after still lets a voter mark, the team's own marking never depended on it", async () => {
    const s = await society(); const id = await mk(s, "online", { selfMarkLateMin: "1440" });   // a number typed in a box arrives as text
    expect(cols(s, id)).toEqual({ e: null, l: 1440 });
    s.h.clock.now = START + 24 * HOUR; expect((await here(s, id)).status).toBe(200);
    s.h.clock.now = START + 24 * HOUR + 1; const r = await here(s, id, "bharat@sample.example"); expect(r.status).toBe(403); expect(r.json.error).toBe("This session started more than 24 hours ago. Please ask the Organizer or a co-organizer to mark you present.");
  });
  test("zero minutes before the start is allowed: marking opens exactly at the start", async () => {
    const s = await society(); const id = await mk(s, "online", { selfMarkEarlyMin: 0 });
    s.h.clock.now = START - 1; let r = await here(s, id); expect(r.status).toBe(403); expect(r.json.error).toBe("This session has not started yet. Please try again when it starts.");
    s.h.clock.now = START; r = await here(s, id); expect(r.status).toBe(200);
  });
  test("a list window applies to every session of the list without its own; a session's own value wins; an empty value goes back", async () => {
    const s = await society(); const a = await mk(s), b = await mk(s, "online", { selfMarkEarlyMin: 5 });
    let r = await listWin(s, { selfMarkEarlyMin: 120, selfMarkLateMin: 60 }); expect(r.status).toBe(200); expect(r.json.window).toEqual({ earlyMin: 120, lateMin: 60 });
    expect(listCols(s)).toEqual({ e: 120, l: 60 });
    expect((await detail(s, a)).json.window).toEqual({ earlyMin: 120, lateMin: 60, earlyFrom: "list", lateFrom: "list" });
    expect((await detail(s, b)).json.window).toEqual({ earlyMin: 5, lateMin: 60, earlyFrom: "session", lateFrom: "list" });
    s.h.clock.now = START - 2 * HOUR; await relog(s); expect((await here(s, a)).status).toBe(200);   // inside the list's 120
    expect((await here(s, b, "bharat@sample.example")).status).toBe(403);   // the session's own 5 wins over the list's 120
    r = await listWin(s, {}); expect(r.status).toBe(200); expect(listCols(s)).toEqual({ e: null, l: null });
    expect((await detail(s, a)).json.window.earlyFrom).toBe("default");
  });
  test("an open session's window can be changed, takes effect at the next mark, and a closed session keeps what it had", async () => {
    const s = await society(); const id = await mk(s);
    s.h.clock.now = START - 30 * MIN; await relog(s); expect((await here(s, id)).status).toBe(403);   // 30 minutes before: outside today's 15
    const r = await sessionWin(s, id, { selfMarkEarlyMin: 45, selfMarkLateMin: 100 }); expect(r.status).toBe(200); expect(r.json.window).toEqual({ earlyMin: 45, lateMin: 100, earlyFrom: "session", lateFrom: "session" });
    expect((await here(s, id)).status).toBe(200);
    expect((await sessionWin(s, id, {})).json.window.earlyFrom).toBe("default");   // emptied: back to following the list
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/close`, {}, s.jar)).status).toBe(200);
    const before = cols(s, id);
    const c = await sessionWin(s, id, { selfMarkEarlyMin: 10 }); expect(c.status).toBe(409); expect(c.json.error).toBe(ERR.closed); expect(cols(s, id)).toEqual(before);
  });
  test("the bounds are checked on the server: every number outside them, and everything that is not whole minutes, is refused in the plain words and nothing is stored", async () => {
    const s = await society(); const id = await mk(s);
    const audits = () => (s.h.raw.query("SELECT COUNT(*) AS n FROM audit_entries").get() as { n: number }).n; const n0 = audits();
    const bad: Array<Record<string, unknown>> = [
      { selfMarkEarlyMin: -1 }, { selfMarkEarlyMin: 1441 }, { selfMarkLateMin: 14 }, { selfMarkLateMin: 2881 }, { selfMarkLateMin: 0 }, { selfMarkEarlyMin: 1.5 }, { selfMarkEarlyMin: "abc" }, { selfMarkEarlyMin: "1e3" },
      { selfMarkEarlyMin: "-5" }, { selfMarkEarlyMin: "12.5" }, { selfMarkEarlyMin: true }, { selfMarkLateMin: [30] }, { selfMarkLateMin: { a: 1 } }, { selfMarkEarlyMin: 1e9 }, { selfMarkLateMin: "99999999" },
    ];
    for (const b of bad) {
      for (const r of [await sessionWin(s, id, b), await listWin(s, b)]) { expect(r.status, JSON.stringify(b)).toBe(400); expect(r.json.code).toBe("bad_window"); expect(r.json.error).toBe("Please type whole minutes: from 0 to 1440 before the start, and from 15 to 2880 after it."); }
      const c = await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Another meeting", startsAt: "2026-12-05T18:00", mode: "online", ...b }, s.jar); expect(c.status, JSON.stringify(b)).toBe(400); expect(c.json.code).toBe("bad_window");
    }
    expect(cols(s, id)).toEqual({ e: null, l: null }); expect(listCols(s)).toEqual({ e: null, l: null }); expect(audits()).toBe(n0);
    expect(s.h.raw.query("SELECT COUNT(*) AS n FROM att_sessions").get()).toEqual({ n: 1 });   // none of the refused creates left a session
    for (const ok of [{ selfMarkEarlyMin: 0, selfMarkLateMin: 15 }, { selfMarkEarlyMin: 1440, selfMarkLateMin: 2880 }, { selfMarkEarlyMin: " 7 ", selfMarkLateMin: "20" }]) expect((await sessionWin(s, id, ok)).status, JSON.stringify(ok)).toBe(200);
  });
  test("the database holds the same bounds: a row written another way cannot hold a value the server refuses", async () => {
    const s = await society(); const id = await mk(s);
    for (const [col, v] of [["self_early_min", -1], ["self_early_min", 1441], ["self_late_min", 14], ["self_late_min", 2881]] as const) {
      expect(() => s.h.raw.query(`UPDATE att_sessions SET ${col} = ? WHERE id = ?`).run(v, id), col + v).toThrow();
      expect(() => s.h.raw.query(`UPDATE att_lists SET ${col} = ? WHERE id = ?`).run(v, s.sid), col + v).toThrow();
    }
  });
  test("the role decides: a co-organizer cannot set either window (403, the server's words), a stranger gets 404, signed out 401, another list is untouched", async () => {
    const s = await society(); const id = await mk(s); const other = await society(); const oid = await mk(other);
    for (const r of [await sessionWin(s, id, { selfMarkEarlyMin: 5 }, s.coJar), await listWin(s, { selfMarkEarlyMin: 5 }, s.coJar)]) { expect(r.status).toBe(403); expect(r.json.error).toBe(ERR.forbidden); }
    const stranger = await s.h.staff("someone.else@sample.example");   // signed in, but on no team of this list
    for (const r of [await sessionWin(s, id, { selfMarkEarlyMin: 5 }, stranger), await listWin(s, { selfMarkEarlyMin: 5 }, stranger), await s.h.call("GET", `/api/lists/${s.sid}/attendance/window`, undefined, stranger)]) { expect(r.status).toBe(404); expect(r.text).not.toMatch(/earlyMin/); }
    for (const r of [await sessionWin(s, id, { selfMarkEarlyMin: 5 }, {}), await listWin(s, { selfMarkEarlyMin: 5 }, {})]) expect(r.status).toBe(401);
    expect(cols(s, id)).toEqual({ e: null, l: null }); expect(listCols(s)).toEqual({ e: null, l: null });
    // the other list's Organizer: a session of THIS list through THEIR list's address is not found, and this list's address refuses them
    expect((await other.h.call("POST", `/api/lists/${other.sid}/attendance/sessions/${id}/window`, { selfMarkEarlyMin: 5 }, other.jar)).status).toBe(404);
    expect((await other.h.call("POST", `/api/lists/${s.sid}/attendance/window`, { selfMarkEarlyMin: 5 }, other.jar)).status).toBe(404);
    // a window set on one list does not touch the other list
    await listWin(s, { selfMarkEarlyMin: 77 }); expect(listCols(other)).toEqual({ e: null, l: null }); expect((await detail(other, oid)).json.window.earlyMin).toBe(15);
    expect(cols(other, oid)).toEqual({ e: null, l: null });
  });
  test("a window set is one line of the signed log, with the numbers and no e-mail ID; the whole chain still verifies", async () => {
    const s = await society(); const id = await mk(s); await sessionWin(s, id, { selfMarkEarlyMin: 30, selfMarkLateMin: 60 }); await listWin(s, { selfMarkLateMin: 90 });
    const rows = await auditAll(s.h.env, s.sid); const w = rows.filter((e) => e.entry.type === "attendance.window_set");
    expect(w.map((e) => e.entry.payload)).toEqual([{ scope: "session", session: id, earlyMin: 30, lateMin: 60 }, { scope: "list", earlyMin: null, lateMin: 90 }]);
    expect(JSON.stringify(w)).not.toMatch(/@/); expect((await verifyAudit(s.h.env, s.sid)).ok).toBe(true);
  });
  test("an erased list takes no window (the erase rule holds)", async () => {
    const s = await society(); s.h.raw.query("UPDATE att_lists SET erased_at = 1 WHERE id = ?").run(s.sid);
    const r = await listWin(s, { selfMarkEarlyMin: 5 }); expect(r.status).toBe(410);
  });
  test("the migration is additive: four nullable columns, no table made or dropped, and sessions made before it behave as they did", async () => {
    const sql = read("migrations/0003_self_mark_window.sql");
    expect(sql.replace(/--[^\n]*/g, "")).not.toMatch(/\b(DROP|CREATE|DELETE|UPDATE|INSERT)\b/i);
    expect((sql.match(/ADD COLUMN/g) ?? []).length).toBe(4);
    const s = await society(); const info = (t: string) => (s.h.raw.query(`PRAGMA table_info(${t})`).all() as Array<{ name: string; notnull: number; dflt_value: unknown }>).filter((c) => /^self_/.test(c.name));
    for (const t of ["att_lists", "att_sessions"]) { expect(info(t).map((c) => c.name)).toEqual(["self_early_min", "self_late_min"]); for (const c of info(t)) { expect(c.notnull).toBe(0); expect(c.dflt_value).toBeNull(); } }
    // a session row written the way 0001 wrote it (no window columns named) gets NULL and the built-in values
    const snap = s.h.raw.query("SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC").get(s.sid) as { id: string };
    s.h.raw.query("INSERT INTO att_sessions (id, list_id, snapshot_id, title, starts_at, mode, created_by, created_at) VALUES ('old_one', ?, ?, 'Old meeting', ?, 'online', 'p', 1)").run(s.sid, snap.id, START);
    expect((await detail(s, "old_one")).json.window).toEqual({ earlyMin: 15, lateMin: 720, earlyFrom: "default", lateFrom: "default" });
  });
});

describe("marking in every mode, and reading the row again", () => {
  test("online: a voter marks themselves, and the team's re-read shows that row present, by e-mail code, with the count", async () => {
    const s = await society(); const id = await mk(s, "online"); s.h.clock.now = START; await relog(s);
    expect((await here(s, id)).status).toBe(200);
    const d = (await detail(s, id)).json; const row = d.people.find((p: { voterId: string }) => p.voterId === s.asha);
    expect(row).toMatchObject({ present: true, method: "email", unit: "A-1", email: "asha@sample.example" }); expect(row.markedAt).toBe(START);
    expect(d.session.counts).toEqual({ eligible: 2, present: 1 }); expect(d.people.find((p: { voterId: string }) => p.voterId === s.bharat)).toMatchObject({ present: false, method: null });
    // the co-organizer's re-read: the same row, partly hidden
    const co = (await detail(s, id, "", s.coJar)).json; const crow = co.people.find((p: { voterId: string }) => p.voterId === s.asha);
    expect(crow).toMatchObject({ present: true, method: "email" }); expect(crow.email).not.toBe("asha@sample.example"); expect(crow.name).not.toBe("Asha Sample"); expect(JSON.stringify(co)).not.toContain("asha@sample.example");
    // a second try by the same voter, and by the team for the same person: the plain answer, nothing more written
    expect((await here(s, id)).status).toBe(409);
    const t = await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: s.asha }, s.coJar); expect(t.status).toBe(409); expect(t.json.error).toBe(ERR.alreadyPresent); expect(marks(s)).toBe(1);
  });
  test("in person, offline and online: the team marks, and the row says the team did it; the Organizer and a co-organizer may; a closed session refuses with the server's words", async () => {
    const s = await society();
    for (const [mode, who, jar] of [["in_person", s.asha, s.jar], ["offline", s.bharat, s.coJar], ["online", s.asha, s.coJar]] as const) {
      const id = await mk(s, mode); const r = await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: who }, jar); expect(r.status, mode).toBe(200); expect(r.json.method).toBe("organizer");
      expect((await detail(s, id)).json.people.find((p: { voterId: string }) => p.voterId === who)).toMatchObject({ present: true, method: "organizer" });
      expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/close`, {}, s.jar)).status).toBe(200);
      const c = await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: who === s.asha ? s.bharat : s.asha }, s.jar); expect(c.status).toBe(409); expect(c.json.error).toBe(ERR.closed);
    }
    // a co-organizer cannot close (the role refusal, word for word)
    const id = await mk(s); const r = await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/close`, {}, s.coJar); expect(r.status).toBe(403); expect(r.json.error).toBe(ERR.forbidden);
  });
  test("a voter in an in person session cannot mark themselves (the window does not matter), and a person off the list cannot", async () => {
    const s = await society(); const id = await mk(s, "in_person", { selfMarkEarlyMin: 1440 }); s.h.clock.now = START;
    const r = await here(s, id); expect(r.status).toBe(403); expect(r.json.code).toBe("not_online");
  });
});

describe("a list longer than one page: paged, and searched", () => {
  test("120 people: pages of 50, the last page is short, the total is exact, and an offset past the end is an empty last page", async () => {
    const s = await society(118); const id = await mk(s);   // 118 + Asha + Bharat
    const seen: string[] = [];
    for (const [off, n, more] of [[0, 50, true], [50, 50, true], [100, 20, false]] as const) {
      const d = (await detail(s, id, `?offset=${off}`)).json; expect(d.people).toHaveLength(n); expect(d.page).toEqual({ offset: off, size: 50, total: 120, hasMore: more }); seen.push(...d.people.map((p: { voterId: string }) => p.voterId));
    }
    expect(new Set(seen).size).toBe(120);   // no person twice, none missed
    const past = (await detail(s, id, "?offset=5000")).json; expect(past.people).toHaveLength(0); expect(past.page).toMatchObject({ total: 120, hasMore: false });
    for (const bad of ["?offset=-3", "?offset=abc", "?offset=1.5"]) expect((await detail(s, id, bad)).json.page.offset).toBe(0);
    expect((await detail(s, id)).json.session.counts.eligible).toBe(120);   // the count is of everyone, not of the page
  });
  test("the Organizer finds a person beyond the first page by flat, name or e-mail ID; a co-organizer only by flat, so a typed address cannot be tested against the masked rows", async () => {
    const s = await society(118); const id = await mk(s);
    const org = async (q: string) => (await detail(s, id, "?find=" + encodeURIComponent(q))).json;
    expect((await org("member117@sample")).people.map((p: { unit: string }) => p.unit)).toEqual(["M-117"]);   // by e-mail ID
    expect((await org("MEMBER 117 sample")).people.map((p: { unit: string }) => p.unit)).toEqual(["M-117"]);   // by name, any case
    expect((await org("M-117")).people.map((p: { unit: string }) => p.unit)).toEqual(["M-117"]);   // by flat
    expect((await org("member1")).page.total).toBe(18);   // member100 to member117, counted by the server
    const co = async (q: string) => (await detail(s, id, "?find=" + encodeURIComponent(q), s.coJar)).json;
    for (const q of ["member117@sample.example", "member117@sample", "Member 117 Sample"]) { const r = await co(q); expect(r.people, q).toHaveLength(0); expect(r.page.total, q).toBe(0); }
    expect((await co("M-117")).people).toHaveLength(1);
    // a find with offset: the page of the matches
    const m = (await detail(s, id, "?find=member&offset=50")).json; expect(m.page).toMatchObject({ offset: 50, total: 118 }); expect(m.people).toHaveLength(50);
  });
});

// ------------------------------------------------------------------------------------------------ the screen
const open = (h: Harness, ip = "10.9.9.9") => openPage({ script: "attendance.js", env: h.env, now: () => h.clock.now, ip });
const form = (pg: Page) => pg.find((x) => x.tag === "form")[0]!;
async function signIn(h: Harness, pg: Page, email: string) { await pg.settle(); pg.type(pg.byId("em"), email); await pg.submit(form(pg)); pg.type(pg.byId("cd"), h.code(email)); await pg.submit(form(pg)); }
const byLabel = (pg: Page, label: string) => pg.find((x) => x.tag === "button" && x.attrs["aria-label"] === label)[0];
const buttonText = (pg: Page, t: string) => pg.find((x) => x.tag === "button" && x.textContent.trim() === t);
const step = async (pg: Page, n: number) => { const b = pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Open: Step " + n))[0]; if (b) await pg.click(b); };
const writes = (pg: Page) => pg.requests.filter((r) => r.method !== "GET");
const PEOPLE = [
  { emailId: "asha@sample.example", name: "Asha Sample", unit: "A-1", capacity: "Owner", canVote: true, canAttend: true, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null },
  { emailId: "bharat@sample.example", name: "Bharat Sample", unit: "B-2", capacity: "Owner", canVote: true, canAttend: true, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null },
];
/** The page of the Organizer with a list of the two made-up people and one online session open on screen (step 3). */
async function screen(mode = "online", startsAt = "2026-12-05T18:00") {
  const h = await makeHarness(); const pg = open(h); await signIn(h, pg, ORG);
  pg.byId("sf").files = [{ name: "list.json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE }), h.k)) }];
  await pg.click(pg.button("Check and use this file"));
  const sid = (h.raw.query("SELECT id FROM att_lists").get() as { id: string }).id;
  const made = await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt, place: "Club house", mode }, await h.staff(ORG));
  const id = made.json.session.id as string;
  await reload(pg);   // the page reads the list of sessions again, now that there is one
  return { h, pg, sid, id };
}
/** Choose the one list again (step 1), which reads its sessions. */
async function reload(pg: Page) {
  const change = pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Change: Step 1"))[0]; if (change) await pg.click(change);   // step 1 may be open already
  await pg.click(pg.find((x) => x.tag === "button" && x.textContent.trim() === "Sample Heights Residents (made up)")[0]!);
}
async function openIt(pg: Page) { await pg.click(pg.find((x) => x.tag === "button" && x.textContent.trim() === "Open" && !x.attrs["aria-label"])[0]!); }

describe("the screen: five steps, each with a status", () => {
  test("the steps are List, Sessions, Show and mark, Count, Close; each open step starts with a status line; the others are locked until a session is chosen", async () => {
    const h = await makeHarness(); const pg = open(h); await signIn(h, pg, ORG);
    expect(pg.text()).toContain("There is no list yet");
    pg.byId("sf").files = [{ name: "list.json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE }), h.k)) }]; await pg.click(pg.button("Check and use this file"));
    for (const t of ["Step 1. Choose or make the list", "Step 2. Sessions", "Step 3. Show the list and mark attendance", "Step 4. See the count live", "Step 5. Close the attendance and download"]) expect(pg.text(), t).toContain(t);
    expect(pg.text()).toContain("Opens after a session is chosen"); expect(pg.text()).toContain("0 sessions");   // step 2's status
    await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Change: Step 1"))[0]!); expect(pg.text()).toContain("Chosen: Sample Heights Residents (made up)");
    const sid = (h.raw.query("SELECT id FROM att_lists").get() as { id: string }).id;
    await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", mode: "online" }, await h.staff(ORG));
    await reload(pg);
    await openIt(pg); expect(pg.text()).toContain("Showing 1 to 2 of 2 people."); expect(pg.text()).toContain("Open for marking");
    await step(pg, 4); expect(pg.byId("live").textContent).toBe("0 of 2 present."); expect(pg.text()).toContain("This is a count of marks only. It does not say whether any meeting rule is met.");
    await step(pg, 5); expect(pg.text()).toContain("Close the session");
  });
});

describe("a second step before a mark and before a close (on the page, no browser dialog, no tick box)", () => {
  test("a press on Mark present only asks: nothing is sent, the question names the person, focus goes to No, and No sends nothing and gives focus back", async () => {
    const { h, pg, id } = await screen(); void id; await openIt(pg);
    const before = writes(pg).length; await pg.click(byLabel(pg, "Mark present: A-1")!);
    expect(writes(pg).length).toBe(before); expect((h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get() as { n: number }).n).toBe(0);
    expect(pg.text()).toContain("Mark this person present?"); expect(pg.byId("pend").textContent).toContain("asha@sample.example"); expect(pg.byId("pend").textContent).toContain("A-1");
    expect(pg.byId("pend").attrs.role).toBe("group"); expect(pg.byId("pend").attrs["aria-labelledby"]).toBe("pend-h");
    expect(FEl.focused?.attrs.id).toBe("pend-no");   // focus is on No, so a held Enter lands there
    await pg.click(pg.button("No, go back"));
    expect(writes(pg).length).toBe(before); expect(pg.text()).not.toContain("Mark this person present?"); expect(FEl.focused?.attrs.id).toMatch(/^mk-/);   // back on the button that asked
  });
  test("a held key cannot press Yes: a repeated key on Yes is cancelled, and Escape is No", async () => {
    const { h, pg } = await screen(); await openIt(pg); await pg.click(byLabel(pg, "Mark present: A-1")!);
    const yes = pg.byId("pend-yes"); let prevented = 0;
    for (const f of yes.listeners.keydown ?? []) f({ key: "Enter", repeat: true, preventDefault: () => { prevented++; } });
    expect(prevented).toBe(1);
    let fresh = 0; for (const f of yes.listeners.keydown ?? []) f({ key: "Enter", repeat: false, preventDefault: () => { fresh++; } }); expect(fresh).toBe(0);   // a first press is left alone
    expect((h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get() as { n: number }).n).toBe(0);
    for (const f of pg.byId("pend").listeners.keydown ?? []) f({ keyCode: 27, preventDefault() {} });
    await pg.settle(); expect(pg.text()).not.toContain("Mark this person present?");
  });
  test("Yes marks once; the row shows Present and how, the count moves, the persistent status says so, and no second question stays", async () => {
    const { h, pg } = await screen(); await openIt(pg); await pg.click(byLabel(pg, "Mark present: A-1")!); await pg.click(pg.button("Yes, mark present"));
    expect(h.raw.query("SELECT method FROM att_marks").all()).toEqual([{ method: "organizer" }]);
    expect(pg.text()).toContain("Present"); expect(pg.text()).toContain("By the team"); expect(byLabel(pg, "Mark present: A-1")).toBeUndefined(); expect(pg.text()).not.toContain("Mark this person present?");
    expect(pg.toasts).toContain("Marked present."); expect(pg.status.textContent).toBe("Marked present."); expect(pg.status.attrs.role).toBe("status");
    for (const r of writes(pg)) expect(r.headers["x-att"]).toBe("1");
  });
  test("a press on Close only asks; No keeps the session open; Yes closes it; a second press of Yes sends nothing", async () => {
    const { h, pg } = await screen(); await openIt(pg); await step(pg, 5);
    await pg.click(pg.button("Close the session")); const status = () => (h.raw.query("SELECT status FROM att_sessions").get() as { status: string }).status;
    expect(status()).toBe("open"); expect(pg.text()).toContain("Close this session?"); expect(FEl.focused?.attrs.id).toBe("pend-no");
    await pg.click(pg.button("No, go back")); expect(status()).toBe("open"); expect(FEl.focused?.attrs.id).toBe("close-btn"); expect(writes(pg).filter((r) => r.path.endsWith("/close"))).toHaveLength(0);
    await pg.click(pg.button("Close the session")); await pg.click(pg.button("Yes, close it")); expect(status()).toBe("closed");
    expect(writes(pg).filter((r) => r.path.endsWith("/close"))).toHaveLength(1); expect(pg.status.textContent).toBe("Session closed."); expect(buttonText(pg, "Close the session")).toHaveLength(0);
  });
  test("the page has no browser dialog, no tick box, no stored data and no new third party", () => {
    const js = read("public/assets/attendance.js").split("\n").map((l) => l.replace(/^\s*\/\/.*$/, "")).join("\n");   // the comments say what the page does not do; the code is what is scanned
    expect(js).not.toMatch(/\b(?:window\.)?(alert|prompt)\s*\(|\bconfirm\s*\(|VL\.confirm|VL\.ask|<dialog|showModal/);
    expect(js).not.toMatch(/checkbox|type:\s*"radio"|localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|insertAdjacentHTML|eval\(|new Function|import\(/);
    expect(js).not.toMatch(/https?:\/\//);   // no address of another site
    expect(read("public/attendance/index.html")).not.toMatch(/<script(?![^>]*\bsrc=)|\son[a-z]+=/i);
    const csp = /Content-Security-Policy: (.*)/.exec(read("public/_headers"))![1]!; expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com;"); expect(csp).toContain("default-src 'self'"); expect(csp).not.toContain("unsafe-eval");
  });
});

describe("the rules of the screen", () => {
  test("every read and write the page sends bypasses the browser cache", async () => {
    const { pg } = await screen(); await openIt(pg); await pg.click(byLabel(pg, "Mark present: A-1")!); await pg.click(pg.button("Yes, mark present"));
    expect(pg.requests.length).toBeGreaterThan(6); for (const r of pg.requests) expect(r.cache, r.method + " " + r.path).toBe("no-store");
  });
  test("a mark that was saved but whose re-read failed says saved, shows the person as present, offers no button to mark again, and Refresh brings the list back", async () => {
    const h = await makeHarness(); let breakReads = false;
    const pg = openPage({ script: "attendance.js", env: h.env, now: () => h.clock.now, after: (r) => { if (breakReads && r.method === "GET") throw new Error("offline"); } });
    await signIn(h, pg, ORG);
    pg.byId("sf").files = [{ name: "list.json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE }), h.k)) }]; await pg.click(pg.button("Check and use this file"));
    const sid = (h.raw.query("SELECT id FROM att_lists").get() as { id: string }).id;
    await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", mode: "in_person" }, await h.staff(ORG));
    await reload(pg);
    await openIt(pg); await pg.click(byLabel(pg, "Mark present: A-1")!);
    breakReads = true; await pg.click(pg.button("Yes, mark present"));
    const SAVED = "Marked present. The list could not be refreshed just now; please press Refresh.";
    expect((h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get() as { n: number }).n).toBe(1);
    expect(pg.toasts).toContain(SAVED); expect(pg.status.textContent).toBe(SAVED); expect(pg.toasts).not.toContain("Marked present.");
    expect(pg.text()).toContain("This list may be out of date. Please press Refresh."); expect(pg.byId("stale").attrs.role).toBe("alert");
    expect(byLabel(pg, "Mark present: A-1")).toBeUndefined();   // no form that could send the same mark again
    expect(pg.text()).toContain("By the team"); expect(pg.byId("fd")).toBeTruthy();   // the list is still on the screen
    expect(writes(pg).filter((r) => r.path.endsWith("/mark"))).toHaveLength(1);
    breakReads = false; await pg.click(pg.button("Refresh")); expect(pg.text()).not.toContain("This list may be out of date."); expect(pg.text()).toContain("1 of 2 present") ;
  });
  test("a sign-out by the server (401) clears everything of the person: the names, the e-mail IDs, the typed address, the open question; the sign-in page is shown", async () => {
    const { h, pg } = await screen(); await openIt(pg); await pg.click(byLabel(pg, "Mark present: A-1")!);
    expect(pg.text()).toContain("asha@sample.example");
    h.raw.query("DELETE FROM sessions").run();   // the server no longer knows this person
    await pg.click(pg.button("Refresh"));
    expect(pg.text()).toContain("Send a code"); for (const t of ["Asha Sample", "asha@sample.example", "Bharat Sample", "Annual meeting", "Mark this person present?", "Sample Heights"]) expect(pg.text(), t).not.toContain(t);
    expect(pg.byId("em").value).toBe(""); expect(pg.status.textContent).toBe("Please sign in.");
    // and a write that meets a 401 does the same, without a toast that holds a name
    const { h: h2, pg: p2 } = await screen(); await openIt(p2); await p2.click(byLabel(p2, "Mark present: B-2")!); h2.raw.query("DELETE FROM sessions").run(); await p2.click(p2.button("Yes, mark present"));
    expect(p2.text()).toContain("Send a code"); expect(p2.text()).not.toContain("Bharat"); expect((h2.raw.query("SELECT COUNT(*) AS n FROM att_marks").get() as { n: number }).n).toBe(0);
  });
  test("a co-organizer's screen never holds an e-mail ID in full or a name in full, whatever is typed in the find box", async () => {
    const { h, pg, sid } = await screen("in_person"); await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, await h.staff(ORG));
    const co = open(h, "10.9.9.8"); await signIn(h, co, "co@sample.example"); await openIt(co);
    expect(co.text()).toContain("Limited view"); co.type(co.byId("fd"), "asha@sample.example"); await co.submit(co.find((x) => x.tag === "form" && x.textContent.includes("Find a person"))[0]!);
    expect(co.text()).toContain("Nobody matches."); expect(co.text()).not.toContain("asha@sample.example"); expect(co.text()).not.toContain("Asha Sample");
    co.type(co.byId("fd"), ""); await co.submit(co.find((x) => x.tag === "form" && x.textContent.includes("Find a person"))[0]!);
    for (const t of ["asha@sample.example", "bharat@sample.example", "Asha Sample", "Bharat Sample"]) expect(co.text() + JSON.stringify(co.requests), t).not.toContain(t);
    expect(co.byId("fd").attrs.placeholder).toBe("Flat / House / Member ID");
    void pg;
  });
  test("paging on the screen: 120 people, 50 at a time, Previous and Next, a find that resets the page, and the Organizer's find by e-mail ID", async () => {
    const s = await society(118); await mk(s); const pg = open(s.h); await signIn(s.h, pg, ORG); await openIt(pg);
    expect(pg.text()).toContain("Showing 1 to 50 of 120 people."); expect(pg.find((x) => x.tag === "tr").length).toBe(51);   // 50 rows and the head
    expect(pg.button("Previous page").disabled).toBe(true); await pg.click(pg.button("Next page")); expect(pg.text()).toContain("Showing 51 to 100 of 120 people."); expect(pg.button("Previous page").disabled).toBe(false);
    await pg.click(pg.button("Next page")); expect(pg.text()).toContain("Showing 101 to 120 of 120 people."); expect(pg.button("Next page").disabled).toBe(true);
    pg.type(pg.byId("fd"), "member117@sample"); await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("Find a person"))[0]!);
    expect(pg.text()).toContain("Showing 1 to 1 of 1 person."); expect(pg.text()).toContain("M-117"); expect(pg.find((x) => x.tag === "button" && x.textContent.trim() === "Next page")).toHaveLength(0);
    expect(pg.byId("fd").attrs.placeholder).toBe("Flat / House / Member ID, Name or E-mail ID");
  });
  test("a switch resets the view: the question, the find box and the page do not follow the person to another session or list", async () => {
    const s = await society(118); await mk(s); await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Second meeting", startsAt: "2026-12-06T18:00", place: "Hall", mode: "online" }, s.jar);
    const pg = open(s.h); await signIn(s.h, pg, ORG); const opens = () => pg.find((x) => x.tag === "button" && x.textContent.trim() === "Open" && !x.attrs["aria-label"]);
    await pg.click(opens()[0]!); pg.type(pg.byId("fd"), "member"); await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("Find a person"))[0]!);
    await pg.click(pg.button("Next page")); await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Mark present"))[0]!); expect(pg.text()).toContain("Mark this person present?");
    await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Change: Step 2"))[0] ?? pg.button("Sessions")); await pg.click(opens()[1]!);
    expect(pg.text()).not.toContain("Mark this person present?"); expect(pg.byId("fd").value).toBe(""); expect(pg.text()).toContain("Showing 1 to 50 of 120 people.");
  });
});

describe("the count, live", () => {
  /** Hold the page's 20-second timer so the test can fire it: only that timer is held, every other one runs. */
  async function withTimers<T>(fn: (fired: Array<() => unknown>) => Promise<T>): Promise<T> {
    const real = globalThis.setTimeout; const held: Array<() => unknown> = [];
    (globalThis as any).setTimeout = (f: () => unknown, ms?: number, ...a: unknown[]) => (ms === 20000 ? (held.push(f), 0) : (real as any)(f, ms, ...a));
    try { return await fn(held); } finally { globalThis.setTimeout = real; }
  }
  test("while a session that is open is on the screen the count refreshes by itself without redrawing: the rows, the find box and the focus stay the same objects, and the status line is spoken", async () => {
    await withTimers(async (held) => {
      const { h, pg, id, sid } = await screen("online", "2026-11-11T11:30"); await openIt(pg); await step(pg, 4);   // the session starts now, so a voter can mark expect(held.length).toBeGreaterThan(0);
      const findBox = pg.byId("fd"); pg.type(findBox, "b"); const liveNode = pg.byId("live"); const row = byLabel(pg, "Mark present: B-2")!.parent!;
      expect(liveNode.textContent).toBe("0 of 2 present."); const rowsBefore = pg.find((x) => x.tag === "tr").length;
      const v = await h.member((h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s, "asha@sample.example");   // a voter marks themselves
      expect((await h.call("POST", `/api/v/${(h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s}/attendance/${id}/here`, {}, v)).status).toBe(200);
      expect(sid).toBeTruthy(); const fire = held.pop()!; await fire(); await pg.settle();
      expect(pg.byId("live")).toBe(liveNode); expect(liveNode.textContent).toBe("1 of 2 present."); expect(pg.status.textContent).toBe("1 of 2 present.");   // changed in place and spoken
      expect(pg.byId("fd")).toBe(findBox); expect(findBox.value).toBe("b");   // what was typed is still there
      expect(pg.find((x) => x.tag === "tr").length).toBe(rowsBefore); expect(row.parent).toBeTruthy();
      expect(pg.find((x) => x.tag === "td" && x.textContent === "By e-mail code")).toHaveLength(1); expect(byLabel(pg, "Mark present: A-1")).toBeUndefined(); expect(byLabel(pg, "Mark present: B-2")).toBeTruthy();   // Asha's row changed where it stands; Bharat's is as it was
      expect(held.length).toBeGreaterThan(0);   // the next refresh is already planned
    });
  });
  test("a row on the screen that another person marked changes in place (Present, how, no button)", async () => {
    await withTimers(async (held) => {
      const { h, pg, id, sid } = await screen("in_person"); await openIt(pg); const btn = byLabel(pg, "Mark present: B-2")!;
      await h.call("POST", `/api/lists/${sid}/attendance/sessions/${id}/mark`, { voterId: (h.raw.query("SELECT person_key AS k FROM att_people WHERE unit = 'B-2'").get() as { k: string }).k }, await h.staff(ORG));
      await (held.pop()!)(); await pg.settle();
      expect(btn.parent!.kids).toHaveLength(0); const cells = btn.parent!.parent!.kids.map((k) => (k as FEl).textContent); expect(cells).toContain("Present"); expect(cells).toContain("By the team");
      expect(pg.status.textContent).toBe("1 of 2 present.");
    });
  });
  test("an answer that arrives after another list or session was chosen, or after sign-out, is dropped; and the timer stops when the session is closed or the person signs out", async () => {
    await withTimers(async (held) => {
      const { h, pg, id } = await screen("online"); await openIt(pg); const fire = held.pop()!; const n0 = held.length;
      await pg.click(pg.button("Sign out")); await fire(); await pg.settle(); expect(pg.text()).toContain("Send a code"); expect(pg.text()).not.toContain("Annual meeting"); expect(held.length).toBe(n0);   // nothing new planned
      void h; void id;
    });
    await withTimers(async (held) => {
      const { h, pg, sid, id } = await screen("online"); await openIt(pg);
      await h.call("POST", `/api/lists/${sid}/attendance/sessions/${id}/close`, {}, await h.staff(ORG)); const n = held.length; await (held.pop()!)(); await pg.settle();
      expect(pg.text()).toContain("Closed"); expect(pg.status.textContent).toBe("Closed"); expect(held.length).toBe(n - 1);   // closed: no further refresh is planned
    });
  });
  test("a refresh that fails keeps what is on the screen and says it may be out of date", async () => {
    await withTimers(async (held) => {
      const h = await makeHarness(); let down = false; const pg = openPage({ script: "attendance.js", env: h.env, now: () => h.clock.now, after: (r) => { if (down && r.method === "GET") throw new Error("offline"); } });
      await signIn(h, pg, ORG); pg.byId("sf").files = [{ name: "list.json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE }), h.k)) }]; await pg.click(pg.button("Check and use this file"));
      const sid = (h.raw.query("SELECT id FROM att_lists").get() as { id: string }).id; await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", mode: "online" }, await h.staff(ORG));
      await reload(pg);
      await openIt(pg); down = true; await (held.pop()!)(); await pg.settle();
      expect(pg.text()).toContain("Asha Sample"); expect(pg.status.textContent).toBe("This list may be out of date. Please press Refresh."); expect(held.length).toBeGreaterThan(0);
    });
  });
});

describe("the window on the screen", () => {
  test("the Organizer types the window into the new session form; the page sends the typed text, the server stores it, and a refusal is shown word for word", async () => {
    const h = await makeHarness(); const pg = open(h); await signIn(h, pg, ORG);
    pg.byId("sf").files = [{ name: "list.json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE }), h.k)) }]; await pg.click(pg.button("Check and use this file"));
    expect(pg.byId("nwe").attrs.placeholder).toBe("0-1440"); expect(pg.byId("nwl").attrs.placeholder).toBe("15-2880");   // the bounds come from the server
    const create = async () => pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("New session"))[0]!);
    pg.type(pg.byId("st"), "Annual meeting"); pg.type(pg.byId("sa"), "2026-12-05T18:00"); pg.byId("sm").value = "online"; pg.type(pg.byId("nwe"), "5000"); await create();
    expect(pg.text()).toContain("Please type whole minutes: from 0 to 1440 before the start, and from 15 to 2880 after it."); expect(h.raw.query("SELECT COUNT(*) AS n FROM att_sessions").get()).toEqual({ n: 0 });
    pg.type(pg.byId("nwe"), "30"); pg.type(pg.byId("nwl"), "90"); await create();
    expect(h.raw.query("SELECT self_early_min AS e, self_late_min AS l FROM att_sessions").get()).toEqual({ e: 30, l: 90 });
    expect(JSON.parse(writes(pg).filter((r) => r.path.endsWith("/attendance/sessions")).at(-1)!.body!)).toMatchObject({ selfMarkEarlyMin: "30", selfMarkLateMin: "90" });
  });
  test("the list's window and one session's window are set from the screen; what the server answered is what is shown afterwards", async () => {
    const { h, pg, sid } = await screen("online");
    await step(pg, 2);
    pg.type(pg.byId("lwe"), "120"); pg.type(pg.byId("lwl"), "60"); await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("Save for the list"))[0]!);
    expect(h.raw.query("SELECT self_early_min AS e, self_late_min AS l FROM att_lists WHERE id = ?").get(sid)).toEqual({ e: 120, l: 60 }); expect(pg.toasts).toContain("The window is saved."); expect(pg.text()).toContain("Set for the list.");
    await openIt(pg); expect(pg.text()).toContain("Set for the list."); expect(pg.text()).toContain("Minutes before the start: 120");
    pg.type(pg.byId("swe"), "10"); await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("Save for this session"))[0]!);
    expect(pg.text()).toContain("Minutes before the start: 10"); expect(pg.text()).toContain("Minutes after the start: 60"); expect(pg.text()).toContain("Set for this session.");
    pg.type(pg.byId("swe"), "9999"); await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("Save for this session"))[0]!);
    expect(pg.text()).toContain("Please type whole minutes: from 0 to 1440 before the start, and from 15 to 2880 after it."); expect(pg.text()).toContain("Minutes before the start: 10");   // the refused number is not shown as saved
  });
  test("a co-organizer sees the window and has no form to change it", async () => {
    const { h, sid } = await screen("online"); await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, await h.staff(ORG));
    const co = open(h, "10.9.9.8"); await signIn(h, co, "co@sample.example"); await openIt(co);
    expect(co.text()).toContain("Minutes before the start: 15"); expect(co.find((x) => x.tag === "form" && x.textContent.includes("Save for this session"))).toHaveLength(0);
    expect(co.find((x) => x.tag === "input" && ["swe", "swl", "lwe", "lwl"].includes(x.attrs.id ?? ""))).toHaveLength(0);
  });
  test("every button and box of the new screen is at least 44 px high and every box has a label", () => {
    const css = read("public/assets/app.css"); expect(css).toMatch(/\.btn\{min-height:44px/); expect(css).toMatch(/input,select\{min-height:44px\}/); expect(css).toMatch(/\.sr\{position:absolute/);
    const js = read("public/assets/attendance.js"); for (const id of ["nwe", "nwl", "lwe", "lwl", "swe", "swl", "fd"]) expect(js.includes(`for: idp + "${id.slice(-1)}"`) || js.includes(`for: "${id}"`) || /idp \+ "[el]"/.test(js), id).toBe(true);
    expect(read("public/attendance/index.html")).toContain('id="status" class="sr" role="status" aria-live="polite"');
  });
});
