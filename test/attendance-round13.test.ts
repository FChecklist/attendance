// Ported from voter-list test/attendance-round13.test.ts (A7): block 1 only, a second mark by the same e-mail ID that lands between the read and the batch.
// Blocks 2 to 4 are the freeze buttons (Voter List), the docs and the version (A11). See TEST-MAP.md.
import { describe, expect, test } from "bun:test";
import { pseudonym } from "../src/audit";
import * as attendance from "../src/attendance";
import { ERR } from "../src/error-messages";
import { enrolVoter, keyOf, makeHarness, newList, waiting } from "./harness";

const START = Date.UTC(2026, 11, 5, 12, 30);
const NOW = START - 10 * 60_000;

async function family() {
  const h = await makeHarness(); const { jar, sid, slug } = await newList(h);
  await enrolVoter(h, slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample", mobile: "9000000201" });
  // changed: the two flats of the family are on the list before the session is made (a session keeps the list it was made on)
  const add = (unit: string, name: string) => enrolVoter(h, slug, "family@sample.example", { unit, name });
  await add("C-3", "Chitra Family"); await add("D-4", "Dev Family");
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  const aid = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Hall", mode: "online" }, jar)).json.session.id as string;
  return { h, sid, aid, society: (await attendance.getList(h.env, sid))!, c3: keyOf(h, sid, { unit: "C-3" }), d4: keyOf(h, sid, { unit: "D-4" }) };
}
const marks = (h: { raw: any }) => h.raw.query("SELECT person_key FROM att_marks").all() as { person_key: string }[];

describe("1. a second mark by the same e-mail ID that lands between the read and the batch", () => {
  test("a rival mark inserted just before the batch gives the plain answer, code one_per_email, and exactly one mark stays", async () => {
    const f = await family(); const { h } = f; const pid = await pseudonym(h.env, "family@sample.example"); let done = false;
    const snap = (h.raw.query("SELECT snapshot_id FROM att_sessions WHERE id = ?").get(f.aid) as { snapshot_id: string }).snapshot_id;
    const env = { ...h.env, DB: { prepare: (s: string) => h.env.DB.prepare(s), batch: async (st: any[]) => { if (!done) { done = true; h.raw.run("INSERT INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (?, ?, ?, ?, 'email', ?, 1, 'C-3')", [f.aid, f.society.id, snap, f.c3, pid]); } return h.env.DB.batch(st); } } };
    await expect(attendance.markSelf(env as any, NOW, f.society, "family@sample.example", f.aid, f.d4)).rejects.toMatchObject({ status: 409, code: "one_per_email", message: ERR.onePerEmail });
    expect(marks(h)).toEqual([{ person_key: f.c3 }]);
  });
  test("a raw UNIQUE failure of the one-mark-per-e-mail index also gives the plain answer, not a 500", async () => {
    const f = await family(); const { h } = f;
    const env = { ...h.env, DB: { prepare: (s: string) => h.env.DB.prepare(s), batch: async () => { throw new Error("UNIQUE constraint failed: att_marks.session_id, att_marks.marked_by"); } } };
    await expect(attendance.markSelf(env as any, NOW, f.society, "family@sample.example", f.aid, f.d4)).rejects.toMatchObject({ status: 409, code: "one_per_email", message: ERR.onePerEmail });
    expect(marks(h)).toEqual([]);
  });
  test("other failures are not hidden", async () => {
    const f = await family(); const { h } = f;
    const env = { ...h.env, DB: { prepare: (s: string) => h.env.DB.prepare(s), batch: async () => { throw new Error("disk is full"); } } };
    await expect(attendance.markSelf(env as any, NOW, f.society, "family@sample.example", f.aid, f.d4)).rejects.toThrow("disk is full");
  });
});
