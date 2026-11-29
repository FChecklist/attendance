// Ported from voter-list test/attendance-round8.test.ts (A7, A8, A12): blocks 1, 2 and 3.
//   1 the public session list shows no title or place for any kind of list     (a Voter List here (A7) and a list made from an uploaded sheet (A8))
//   2 an e-mail ID is one person however it is typed
// Block 4 (version and commits) is rewritten by A11. See TEST-MAP.md.
// Block 2 changed in one way that is a decision, not an accident: ONE address normal form (`addressOf`, src/person.ts) is used everywhere. White space and capitals are tidied, as before; a typed
// "mailto:" or a trailing comma is NOT turned into an address (the source's cleanEmail did): it is refused, so it is no person at all. The sign-in already refuses such text (A6).
// The vendored sheet reader still mends those in an UPLOADED sheet (it is the Voter List's reader), and the upload then keeps only what `addressOf` accepts: see the last test of block 2.
import { describe, expect, test } from "bun:test";
import { pseudonym } from "../src/audit";
import * as attendance from "../src/attendance";
import { enrolVoter, keyOf, makeHarness, newList, SEED, waiting, type Harness, type Jar } from "./harness";

const START = Date.UTC(2026, 11, 5, 12, 30); // 2026-12-05T18:00 in India
const SELF_MARK_TIME = START - 10 * 60_000;

/** A Voter List with one approved voter (Asha, flat A-1) and one online session. */
async function voterList(h: Harness) {
  const { jar, sid, slug } = await newList(h);
  await enrolVoter(h, slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample", mobile: "9000000201" });
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  const made = await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode: "online" }, jar);
  expect(made.status).toBe(201);
  return { jar, sid, slug, aid: made.json.session.id as string };
}
const SHEET = "Flat / House / Member ID,Name,E-mail ID\nA-1,Asha Sample,asha@sample.example\nB-2,Bharat Sample,bharat@sample.example\n";
/** A list made from an uploaded sheet, with one online session. */
async function sheetList(h: Harness) {
  const jar = await h.staff("solo@sample.example");
  const up = await h.call("POST", "/api/attendance/rosters", { title: "Spring list", format: "paste", text: SHEET }, jar);
  expect(up.status).toBe(201);
  const sid = up.json.list.id as string, slug = (up.json.list.link as string).split("/").pop()!;
  const made = await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Spring meeting", startsAt: "2026-12-05T18:00", place: "Hall", mode: "online" }, jar);
  expect(made.status).toBe(201);
  return { jar, sid, slug, aid: made.json.session.id as string };
}
const publicUrls = (slug: string, aid: string) => [`/api/v/${slug}/attendance`, `/api/v/${slug}/attendance/${aid}`];
const oneOf = (r: { json: any }) => (r.json.sessions ? r.json.sessions[0] : r.json.session);

// ------------------------------------------------------------------------------------------------------------------ 1
describe("1. the public session list shows no title or place for any kind of list", () => {
  test("a list made from an uploaded sheet: a stranger sees no title and no place, on both routes; time, how, state and counts stay", async () => {
    const h = await makeHarness(); const s = await sheetList(h);
    for (const url of publicUrls(s.slug, s.aid)) {
      const r = await h.call("GET", url); expect(r.status, url).toBe(200);
      for (const word of ["Spring meeting", "Hall"]) expect(r.text, url).not.toContain(word);
      expect(oneOf(r), url).toMatchObject({ id: s.aid, startsAt: "2026-12-05T18:00", mode: "online", modeText: "Online", status: "open", counts: { eligible: 2, present: 0 } });
      expect(oneOf(r)).not.toHaveProperty("title"); expect(oneOf(r)).not.toHaveProperty("place");
    }
  });

  test("a list made from an uploaded sheet: signed in with a code but not on the list still sees neither", async () => {
    // changed (A6): a person who is not on the list cannot sign in at all (no code is sent), so the person here is on the list but may not attend: the sheet says No under "Allowed to attend"
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const withCol = await h.call("POST", "/api/attendance/rosters", { title: "Spring list two", format: "paste", text: "Flat / House / Member ID,Name,E-mail ID,Allowed to attend\nA-1,Asha Sample,asha@sample.example,Yes\nC-3,Chitra Nope,chitra@sample.example,No\n" }, jar); expect(withCol.status).toBe(201);
    expect(withCol.json).toMatchObject({ added: 2, cannotAttend: 1 });
    const sid = withCol.json.list.id as string, slug = (withCol.json.list.link as string).split("/").pop()!;
    const aid = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Spring meeting", startsAt: "2026-12-05T18:00", place: "Hall", mode: "online" }, jar)).json.session.id as string;
    const stranger = await h.member(slug, "chitra@sample.example");
    for (const url of publicUrls(slug, aid)) { const r = await h.call("GET", url, undefined, stranger); expect(r.status).toBe(200); expect(r.text, url).not.toContain("Spring meeting"); expect(r.text, url).not.toContain("Hall"); }
  });

  test("a list made from an uploaded sheet: a voter who is on it and signed in for its link sees the title and place, and that answer is never cached", async () => {
    const h = await makeHarness(); const s = await sheetList(h);
    const asha = await h.member(s.slug, "asha@sample.example");
    for (const url of publicUrls(s.slug, s.aid)) {
      const r = await h.call("GET", url, undefined, asha);
      expect(oneOf(r), url).toMatchObject({ id: s.aid, title: "Spring meeting", place: "Hall" });
      const cc = String(r.headers.get("cache-control")); expect(cc).toContain("no-store"); expect(cc).not.toContain("public"); expect(String(r.headers.get("vary")).toLowerCase()).toContain("cookie");
    }
  });

  test("the team's own page of a list made from an uploaded sheet still shows the title and the place", async () => {
    const h = await makeHarness(); const s = await sheetList(h);
    const r = await h.call("GET", `/api/lists/${s.sid}/attendance/sessions`, undefined, s.jar);
    expect(r.json.sessions[0]).toMatchObject({ title: "Spring meeting", place: "Hall" });
  });

  test("a Voter List is unchanged: a stranger sees neither, a voter who is on it and signed in sees both, the team sees both", async () => {
    const h = await makeHarness(); const s = await voterList(h);
    for (const url of publicUrls(s.slug, s.aid)) { const r = await h.call("GET", url); expect(r.text, url).not.toContain("Annual meeting"); expect(r.text, url).not.toContain("Club house"); }
    const asha = await h.member(s.slug, "asha@sample.example");
    for (const url of publicUrls(s.slug, s.aid)) expect(oneOf(await h.call("GET", url, undefined, asha)), url).toMatchObject({ title: "Annual meeting", place: "Club house" });
    expect((await h.call("GET", `/api/lists/${s.sid}/attendance/sessions`, undefined, s.jar)).json.sessions[0]).toMatchObject({ title: "Annual meeting", place: "Club house" });
  });

  test("signed in with a code but not allowed to attend: still sees neither (the stranger of the source cannot sign in at all, A6)", async () => {
    const h = await makeHarness(); const s = await voterList(h);
    const seed = await h.member(s.slug, SEED.emailId);
    for (const url of publicUrls(s.slug, s.aid)) { const r = await h.call("GET", url, undefined, seed); expect(r.status).toBe(200); expect(r.text, url).not.toContain("Annual meeting"); expect(r.text, url).not.toContain("Club house"); }
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2
describe("2. an e-mail ID is one person however it is typed", () => {
  /** A list where one e-mail ID (with a +tag) is on two flats, and another is on one flat. The harness gives the addresses in the one normal form, as the signed snapshot does. */
  async function family() {
    const h = await makeHarness(); const s = await voterList(h);
    await enrolVoter(h, s.slug, "family+tag@sample.example", { unit: "C-3", name: "Chitra Family" });
    await enrolVoter(h, s.slug, "family+tag@sample.example", { unit: "D-4", name: "Dev Family" });
    await h.call("POST", `/api/lists/${s.sid}/records/decide`, { items: await waiting(h, s.sid, s.jar), decision: "approve" }, s.jar);
    // the session of the source was made after the people were on the list: make a session on this newest snapshot
    const aid = (await h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode: "online" }, s.jar)).json.session.id as string;
    const list = (await attendance.getList(h.env, s.sid))!;
    return { h, ...s, aid, list, c3: keyOf(h, s.sid, { unit: "C-3" }), d4: keyOf(h, s.sid, { unit: "D-4" }), a1: keyOf(h, s.sid, { unit: "A-1" }) };
  }
  type F = Awaited<ReturnType<typeof family>>;
  const marked = (f: F) => f.h.raw.query("SELECT person_key, marked_by FROM att_marks").all() as { person_key: string; marked_by: string }[];

  test("the e-mail ID is stored in one normal form: the snapshot import writes lower case and nothing around it, and the database refuses anything else", async () => {
    const f = await family();
    expect(f.h.raw.query("SELECT email_id FROM att_people WHERE unit IN ('C-3', 'D-4') AND snapshot_id = (SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC LIMIT 1) ORDER BY unit").all(f.sid)).toEqual([{ email_id: "family+tag@sample.example" }, { email_id: "family+tag@sample.example" }]);
    // the older rows of the source, saved with spaces and capitals, cannot exist here: the database refuses them (migrations/0001_core.sql)
    const snap = f.h.raw.query("SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC").get(f.sid) as { id: string };
    const ins = (email: string) => f.h.raw.query("INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, name, capacity, mobile, can_attend) VALUES (?, ?, ?, 'snapshot', 'Z-9', 'Z9', ?, 'Zed', 'Owner', '', 1)").run(f.sid, snap.id, "a".repeat(64), email);
    expect(() => ins(" FAMILY+Tag@Sample.Example ")).toThrow(); expect(() => ins("FAMILY+Tag@Sample.Example")).toThrow();
  });

  test("however the e-mail ID is typed (spaces, capitals, a +tag), it finds both of its flats; typing mailto: or a trailing comma finds nobody", async () => {
    const f = await family();
    for (const typed of ["family+tag@sample.example", "  Family+Tag@Sample.Example ", "FAMILY+TAG@SAMPLE.EXAMPLE"]) {
      const mine = await attendance.myRows(f.h.env, f.list, typed);
      expect(mine.rows.map((r) => r.unit).sort(), typed).toEqual(["C-3", "D-4"]);
    }
    for (const typed of ["mailto:family+tag@sample.example", "family+tag@sample.example,"]) expect((await attendance.myRows(f.h.env, f.list, typed)).rows, typed).toEqual([]);   // changed: one normal form
    // another e-mail ID is another person
    expect((await attendance.myRows(f.h.env, f.list, " ASHA@sample.example ")).rows.map((r) => r.unit)).toEqual(["A-1"]);
  });

  test("a +tag is part of the e-mail ID: the same address without it is another person and is not on the list", async () => {
    const f = await family();
    expect((await attendance.myRows(f.h.env, f.list, "family@sample.example")).rows).toEqual([]);
    await expect(attendance.markSelf(f.h.env, SELF_MARK_TIME, f.list, "family@sample.example", f.aid, f.c3)).rejects.toMatchObject({ status: 403, code: "not_on_list" });
    expect(marked(f)).toEqual([]);
  });

  test("one e-mail ID marks one person in a session, however each try is typed; the same flat again is 'already present'; nothing is counted twice", async () => {
    const f = await family();
    const first = await attendance.markSelf(f.h.env, SELF_MARK_TIME, f.list, "  FAMILY+Tag@Sample.Example ", f.aid, f.c3);
    expect(first).toMatchObject({ ok: true, present: true, unit: "C-3", method: "email" });
    await expect(attendance.markSelf(f.h.env, SELF_MARK_TIME, f.list, "FAMILY+TAG@sample.example", f.aid, f.d4)).rejects.toMatchObject({ status: 409, code: "one_per_email" });
    await expect(attendance.markSelf(f.h.env, SELF_MARK_TIME, f.list, " Family+Tag@Sample.Example ", f.aid, f.c3)).rejects.toMatchObject({ status: 409, code: "already_present" });
    // changed: a typed "mailto:" or trailing comma is no address here, so it marks nobody and is refused as "not on the list" (the source tidied it)
    await expect(attendance.markSelf(f.h.env, SELF_MARK_TIME, f.list, "mailto:family+tag@sample.example", f.aid, f.d4)).rejects.toMatchObject({ status: 403, code: "not_on_list" });
    await expect(attendance.markSelf(f.h.env, SELF_MARK_TIME, f.list, "Family+Tag@Sample.Example,", f.aid, f.c3)).rejects.toMatchObject({ status: 403, code: "not_on_list" });
    const rows = marked(f);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ person_key: f.c3, marked_by: await pseudonym(f.h.env, "family+tag@sample.example") }); // the private code is the same whichever way the e-mail ID was typed
    expect((await attendance.publicSession(f.h.env, f.list, f.aid)).body.session.counts).toEqual({ eligible: 3, present: 1 });
    // a second session starts again
    const two = (await f.h.call("POST", `/api/lists/${f.sid}/attendance/sessions`, { title: "Second", startsAt: "2026-12-05T18:00", place: "Hall", mode: "online" }, f.jar)).json.session.id as string;
    expect((await attendance.markSelf(f.h.env, SELF_MARK_TIME, f.list, "FAMILY+TAG@sample.example", two, f.d4)).unit).toBe("D-4");
  });

  test("a voter signed in for the link: both flats show, and the second flat is refused (the case of an older row with spaces and capitals cannot exist, see the first test)", async () => {
    const f = await family();
    f.h.clock.now = SELF_MARK_TIME;
    const jar = await f.h.member(f.slug, "family+tag@sample.example");
    const me = await f.h.call("GET", `/api/v/${f.slug}/attend/me`, undefined, jar);
    expect(me.json.rows.map((r: { unit: string }) => r.unit).sort()).toEqual(["C-3", "D-4"]);
    const here = (voterId: string) => f.h.call("POST", `/api/v/${f.slug}/attendance/${f.aid}/here`, { voterId }, jar);
    expect((await here(f.c3)).status).toBe(200);
    const second = await here(f.d4); expect(second.status).toBe(409); expect(second.json.code).toBe("one_per_email");
    expect(marked(f)).toHaveLength(1);
  });

  test("the team marks by flat: a team member's own e-mail ID is tidied for the private code too", async () => {
    const f = await family();
    expect((await f.h.call("POST", `/api/lists/${f.sid}/attendance/sessions/${f.aid}/mark`, { voterId: f.c3 }, f.jar)).status).toBe(200);
    expect(marked(f)).toEqual([{ person_key: f.c3, marked_by: await pseudonym(f.h.env, "organizer@sample.example") }]);
  });

  // The sheet-upload part of the source's "stored tidied by the enrol and upload paths" test (A7 kept only the snapshot part).
  test("a sheet upload stores the e-mail ID tidied (spaces, capitals, a +tag, mailto: and a trailing comma are mended by the sheet reader), in the one normal form, and finds both flats", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const text = "Flat / House / Member ID,Name,E-mail ID\nF-6,Fatima Sheet, FATIMA+Tag@Sample.Example \nG-7,Gita Sheet,mailto:fatima+tag@sample.example,\nH-8,Hari Sheet,hari@sample.example\n";
    const up = await h.call("POST", "/api/attendance/rosters", { title: "Another list", format: "paste", text }, jar); expect(up.status).toBe(201);
    expect(h.raw.query("SELECT unit, email_id FROM att_people ORDER BY unit").all()).toEqual([{ unit: "F-6", email_id: "fatima+tag@sample.example" }, { unit: "G-7", email_id: "fatima+tag@sample.example" }, { unit: "H-8", email_id: "hari@sample.example" }]);
    const list = (await attendance.getList(h.env, up.json.list.id))!;
    for (const typed of ["fatima+tag@sample.example", "  Fatima+Tag@Sample.Example ", "FATIMA+TAG@SAMPLE.EXAMPLE"]) expect((await attendance.myRows(h.env, list, typed)).rows.map((r) => r.unit).sort(), typed).toEqual(["F-6", "G-7"]);
    expect((await attendance.myRows(h.env, list, "fatima@sample.example")).rows).toEqual([]);   // a +tag is part of the e-mail ID
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe("3. the public session list is cached only for a request with no cookie", () => {
  const cacheOf = (r: { headers: Headers }) => String(r.headers.get("cache-control"));
  const lists = async (h: Harness) => [{ kind: "Voter List", ...(await voterList(h)) }, { kind: "list made from a sheet", ...(await sheetList(h)) }];

  test("a request with no cookie at all may be cached for 30 seconds, and the answer varies by cookie", async () => {
    const h = await makeHarness();
    for (const l of await lists(h)) for (const url of publicUrls(l.slug, l.aid)) {
      const r = await h.call("GET", url); expect(r.status, l.kind + " " + url).toBe(200);
      expect(cacheOf(r), l.kind + " " + url).toBe("public, max-age=30"); expect(String(r.headers.get("vary")).toLowerCase()).toContain("cookie");
    }
  });

  test("a request that carries any cookie is answered private, no-store (an unrelated cookie, an old or wrong code cookie, a staff cookie, a voter who is not on the list)", async () => {
    const h = await makeHarness();
    for (const l of await lists(h)) {
      const stranger = await h.member(l.slug, "stranger@sample.example").catch(() => ({}) as Jar);
      const askers: [string, Jar, Record<string, string>][] = [["an unrelated cookie", {}, { cookie: "theme=dark" }], ["a wrong code cookie", { attm: "00ff" }, {}], ["a staff cookie", l.jar, {}], ["a voter not on the list", stranger, {}]];
      for (const [who, jar, headers] of askers) for (const url of publicUrls(l.slug, l.aid)) {
        if (who === "a voter not on the list" && !Object.keys(jar).length) continue;   // changed (A6): a stranger cannot sign in at all, so there is no such cookie to send
        const r = await h.call("GET", url, undefined, jar, headers); expect(r.status, `${l.kind} ${who} ${url}`).toBe(200);
        expect(cacheOf(r), `${l.kind} ${who} ${url}`).toBe("private, no-store"); expect(String(r.headers.get("vary")).toLowerCase()).toContain("cookie");
      }
    }
  });

  test("a voter on the list, signed in, is answered private, no-store as before, and the cookie-less answer after it is still the public one", async () => {
    const h = await makeHarness(); const s = await voterList(h);
    const asha = await h.member(s.slug, "asha@sample.example");
    expect(cacheOf(await h.call("GET", `/api/v/${s.slug}/attendance`, undefined, asha))).toBe("private, no-store");
    expect(cacheOf(await h.call("GET", `/api/v/${s.slug}/attendance`))).toBe("public, max-age=30");
  });
});
