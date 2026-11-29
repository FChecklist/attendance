// Ported from voter-list test/attendance-round15.test.ts (A7): block 1 (the flat is frozen on the mark) and block 2 (removing and re-adding a person who has marks).
// Block 3 (version) is A11. In the source a person is moved or removed with Voter List records; here the Organizer does that in the Voter List, and Attendance sees a NEW snapshot
// (test/harness.ts moveVoter, removeVoter, addBack). A person who moves flat is a new person key (PLAN-AT1 M2), so the old session keeps the old flat and a new session shows the new one.
// The migration test of the source (0015 backfills a mark made before it) is dropped: `unit_at_mark` is NOT NULL from the start in migrations/0001_core.sql, and a test below proves that.
import { describe, expect, test } from "bun:test";
import { addBack, enrolVoter, makeHarness, moveVoter, newList, removeVoter, waiting } from "./harness";

const q = (h: { raw: any }, sql: string, ...a: unknown[]) => h.raw.query(sql).get(...a) as Record<string, any>;

async function setup() {
  const h = await makeHarness(); const { jar, sid, slug } = await newList(h);
  const asha = await enrolVoter(h, slug, "asha@sample.example", { unit: "A-101", name: "Asha Sample", mobile: "9000000301" });
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  const session = async (title: string) => { const m = await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title, startsAt: "2026-12-05T18:00", place: "Club house", mode: "in_person" }, jar); expect(m.status).toBe(201); return m.json.session.id as string; };
  const mark = (aid: string, key = asha.rec.id) => h.call("POST", `/api/lists/${sid}/attendance/sessions/${aid}/mark`, { voterId: key }, jar);
  const sheet = async (aid: string) => (await h.call("GET", `/api/lists/${sid}/attendance/sessions/${aid}/sheet.csv`, undefined, jar)).text;
  const people = async (aid: string) => (await h.call("GET", `/api/lists/${sid}/attendance/sessions/${aid}`, undefined, jar)).json.people as Array<{ unit: string }>;
  return { h, jar, sid, slug, asha, session, mark, sheet, people };
}

describe("1. the flat is frozen on the mark", () => {
  test("a person moved to another flat keeps the old flat on a past session; a new session shows the new flat", async () => {
    const f = await setup(); const { h } = f;
    const old = await f.session("Meeting one"); expect((await f.mark(old)).status).toBe(200);
    expect(q(h, "SELECT unit_at_mark AS u FROM att_marks WHERE session_id = ?", old).u).toBe("A-101");
    await h.call("POST", `/api/lists/${f.sid}/attendance/sessions/${old}/close`, {}, f.jar);
    const movedKey = await moveVoter(h, f.sid, f.asha.rec.id, "B-202");   // the Organizer moves her in the Voter List: the next snapshot has B-202
    expect(q(h, "SELECT unit AS u FROM att_people WHERE person_key = ?", movedKey).u).toBe("B-202");
    expect(await f.sheet(old)).toContain("A-101"); expect(await f.sheet(old)).not.toContain("B-202");
    expect((await f.people(old)).map((p) => p.unit)).toEqual(["A-101"]);
    const fresh = await f.session("Meeting two");
    expect(await f.sheet(fresh)).toContain("B-202"); // not marked yet: the current flat
    expect((await f.mark(fresh, movedKey)).status).toBe(200);
    expect(q(h, "SELECT unit_at_mark AS u FROM att_marks WHERE session_id = ?", fresh).u).toBe("B-202");
    expect(await f.sheet(fresh)).toContain("B-202");
    expect(await f.sheet(old)).toContain("A-101");
  });

  test("a mark has its flat from the start (not null), and marks stay append-only", async () => {
    const f = await setup(); const { h } = f; const aid = await f.session("Meeting"); await f.mark(aid);
    expect(q(h, "SELECT unit_at_mark AS u FROM att_marks").u).toBe("A-101");
    const snap = h.raw.query("SELECT list_id, snapshot_id FROM att_sessions").get() as { list_id: string; snapshot_id: string };
    expect(() => h.raw.query("INSERT INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (?, ?, ?, ?, 'organizer', 'p_x', 1, NULL)").run(aid, snap.list_id, snap.snapshot_id, "f".repeat(64))).toThrow();
    expect(() => h.raw.exec("UPDATE att_marks SET unit_at_mark = 'Z-9'")).toThrow();
    expect(() => h.raw.exec("UPDATE att_marks SET marked_at = 5")).toThrow();
  });

  test("no update of an existing mark is possible", async () => {
    const f = await setup(); const aid = await f.session("Meeting"); await f.mark(aid);
    expect(() => f.h.raw.query("UPDATE att_marks SET unit_at_mark = 'Z-1'").run()).toThrow();
  });
});

describe("2. removing and re-adding a person who has marks", () => {
  test("the marks stay, the flat on the marks does not change, and no second person row appears", async () => {
    const f = await setup(); const { h } = f;
    const aid = await f.session("Meeting"); await f.mark(aid);
    const gone = await removeVoter(h, f.sid, f.asha.rec.id);   // the next snapshot does not hold her
    await addBack(h, f.sid, gone);                              // and the one after that holds her again, the same person key
    expect(q(h, "SELECT COUNT(*) AS n FROM att_people WHERE email_id = 'asha@sample.example' AND snapshot_id = (SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC LIMIT 1)", f.sid).n).toBe(1);
    expect(q(h, "SELECT COUNT(*) AS n FROM att_marks WHERE person_key = ?", f.asha.rec.id).n).toBe(1);
    expect(q(h, "SELECT unit_at_mark AS u FROM att_marks WHERE person_key = ?", f.asha.rec.id).u).toBe("A-101");
    expect(await f.sheet(aid)).toContain("A-101");
  });

  test("while she is off the list she cannot be marked and her mark still shows; when the newer file brings her back she can again (a new session)", async () => {
    const f = await setup(); const { h } = f;
    const one = await f.session("Meeting one"); await f.mark(one);
    const two = await f.session("Meeting two");
    const gone = await removeVoter(h, f.sid, f.asha.rec.id);
    expect((await f.mark(two)).json.code).toBe("not_on_list");   // removed by the newer snapshot: cannot be marked in a session that is still open
    expect((await f.people(one)).map((p) => p.unit)).toEqual(["A-101"]);   // her earlier mark still shows on her session
    await addBack(h, f.sid, gone);
    expect((await f.mark(two)).status).toBe(200);
  });
});
