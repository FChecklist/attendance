// Ported from voter-list test/attendance.test.ts (A7): sessions, one mark per person per session, modes, audit, public count without personal data, and the audit-fix blocks of 0.2.1 and 0.2.2.
// The assertions are the source's. What changed is only how a list is made and read (the harness stands in for the Voter List, test/harness.ts), the database column names, and the cases that A6
// or the schema made impossible. test/../TEST-MAP.md lists every source test and says what became of it. The Excel path (A8) is not in this slice.
import { describe, expect, test } from "bun:test";
import { auditAll, commit, staffActor, verifyAudit } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { enrolVoter, keyOf, makeHarness, newList, SEED, setCanAttend, waiting } from "./harness";

async function society() {
  const h = await makeHarness(); const { jar, sid, slug } = await newList(h);
  await enrolVoter(h, slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample", mobile: "9000000201" });
  await enrolVoter(h, slug, "bharat@sample.example", { unit: "B-2", name: "Bharat Sample", mobile: "9000000202" });
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, jar);
  const coJar = await h.staff("co@sample.example");
  const idOf = (e: string) => keyOf(h, sid, { email: e });
  return { h, jar, coJar, sid, slug, asha: idOf("asha@sample.example"), bharat: idOf("bharat@sample.example") };
}
const START = Date.UTC(2026, 11, 5, 12, 30); // 2026-12-05T18:00 in India
const mk = (s: Awaited<ReturnType<typeof society>>, mode: string) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode }, s.jar);
/** A mark written straight into the database (for the tests that prove the DATABASE refuses it): the session's snapshot and the person's flat are read from the rows. */
const rawMark = (s: Awaited<ReturnType<typeof society>>, session: string, key: string, method: string, by: string) => {
  const snap = (s.h.raw.query("SELECT list_id, snapshot_id FROM att_sessions WHERE id = ?").get(session) as { list_id: string; snapshot_id: string });
  const unit = (s.h.raw.query("SELECT unit FROM att_people WHERE snapshot_id = ? AND person_key = ?").get(snap.snapshot_id, key) as { unit: string }).unit;
  return s.h.raw.query("INSERT INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (?, ?, ?, ?, ?, ?, 1, ?)").run(session, snap.list_id, snap.snapshot_id, key, method, by, unit);
};

describe("attendance sessions", () => {
  test("only the Organizer creates a session; bad input is refused", async () => {
    const s = await society();
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "x", startsAt: "2026-12-05T18:00", mode: "online" }, s.jar)).status).toBe(400);
    expect((await mk(s, "mixed")).status).toBe(400);
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Call 9876543210", startsAt: "2026-12-05T18:00", mode: "online" }, s.jar)).status).toBe(400);
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "nope", mode: "online" }, s.jar)).status).toBe(400);
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", mode: "online" }, s.coJar)).status).toBe(403);
    const r = await mk(s, "in_person"); expect(r.status).toBe(201);
    expect(r.json.session).toMatchObject({ mode: "in_person", status: "open", startsAt: "2026-12-05T18:00", counts: { eligible: 2, present: 0 } });
  });

  test("a co-organizer marks present; a second mark for the same voter is refused, in the API and in the database", async () => {
    const s = await society(); const id = (await mk(s, "in_person")).json.session.id;
    const url = `/api/lists/${s.sid}/attendance/sessions/${id}/mark`;
    const a = await s.h.call("POST", url, { voterId: s.asha }, s.coJar); expect(a.status).toBe(200); expect(a.json.counts).toEqual({ eligible: 2, present: 1 });
    const b = await s.h.call("POST", url, { voterId: s.asha }, s.jar); expect(b.status).toBe(409); expect(b.json.code).toBe("already_present");
    expect((await s.h.call("POST", url, { voterId: "nobody" }, s.jar)).status).toBe(404);
    expect(() => rawMark(s, id, s.asha, "organizer", "p")).toThrow();
    expect(() => s.h.raw.query("DELETE FROM att_marks").run()).toThrow();
    expect(s.h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get()).toEqual({ n: 1 });
  });

  test("a voter marks themselves only in an online session, with a verified e-mail ID", async () => {
    const s = await society();
    const online = (await mk(s, "online")).json.session.id, person = (await mk(s, "in_person")).json.session.id;
    s.h.clock.now = START - 2 * 3_600_000;
    const v = await s.h.member(s.slug, "asha@sample.example");
    expect((await s.h.call("POST", `/api/v/${s.slug}/attendance/${online}/here`, {}, v)).json.code).toBe("too_early"); // two hours before the start
    s.h.clock.now = START - 16 * 60_000; expect((await s.h.call("POST", `/api/v/${s.slug}/attendance/${online}/here`, {}, v)).json.code).toBe("too_early");
    expect(s.h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get()).toEqual({ n: 0 });
    s.h.clock.now = START - 14 * 60_000; // inside the 15 minutes before the start
    expect((await s.h.call("POST", `/api/v/${s.slug}/attendance/${person}/here`, {}, v)).json.code).toBe("not_online");
    expect((await s.h.call("POST", `/api/v/${s.slug}/attendance/${online}/here`, {})).status).toBe(401); // not signed in
    const ok = await s.h.call("POST", `/api/v/${s.slug}/attendance/${online}/here`, {}, v); expect(ok.status).toBe(200);
    expect(s.h.raw.query("SELECT method FROM att_marks WHERE session_id = ? AND person_key = ?").get(online, s.asha)).toEqual({ method: "email" });
    expect((await s.h.call("POST", `/api/v/${s.slug}/attendance/${online}/here`, {}, v)).status).toBe(409);
    // changed (A6): a stranger cannot sign in at all (no code is sent to an address that is not on the list). The one who is on the list but may not attend is the seed person.
    const stranger = await s.h.member(s.slug, SEED.emailId); // signed in, but not allowed to attend
    expect((await s.h.call("POST", `/api/v/${s.slug}/attendance/${online}/here`, {}, stranger)).json.code).toBe("not_on_list");
  });

  test("a closed session takes no more marks; closing is written to the trail", async () => {
    const s = await society(); const id = (await mk(s, "offline")).json.session.id;
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/close`, {}, s.coJar)).status).toBe(403);
    const closed = (await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/close`, {}, s.jar)).json.session;
    expect(closed.status).toBe("closed"); expect(closed.counts).toEqual({ eligible: 2, present: 0 });
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: s.asha }, s.jar)).json.code).toBe("closed");
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/close`, {}, s.jar)).status).toBe(409);
  });

  test("masking for a co-organizer; the public count carries no personal data; the audit trail has codes only and still verifies", async () => {
    const s = await society(); const id = (await mk(s, "in_person")).json.session.id;
    await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: s.asha }, s.coJar);
    const open = `/api/lists/${s.sid}/attendance/sessions/${id}`;
    const host = (await s.h.call("GET", open, undefined, s.coJar)).json, org = (await s.h.call("GET", open, undefined, s.jar)).json;
    expect(org.people.find((p: any) => p.unit === "A-1")).toMatchObject({ name: "Asha Sample", email: "asha@sample.example", present: true });
    const hp = host.people.find((p: any) => p.unit === "A-1"); expect(hp.name).not.toBe("Asha Sample"); expect(hp.email).not.toBe("asha@sample.example"); expect(hp.present).toBe(true);
    const pub = await s.h.call("GET", `/api/v/${s.slug}/attendance`);
    expect(pub.status).toBe(200); expect(pub.json.sessions[0].counts).toEqual({ eligible: 2, present: 1 });
    for (const t of [pub.text, (await s.h.call("GET", `/api/v/${s.slug}/attendance/${id}`)).text]) for (const bad of ["Asha", "Bharat", "sample.example", "A-1", "9000000201", "voterId"]) expect(t).not.toContain(bad);
    // changed: the audit export route is a later slice, so the chain is read and verified directly (src/audit.ts)
    const verified = (await verifyAudit(s.h.env, s.sid)).ok; const entries = await auditAll(s.h.env, s.sid); const trail = JSON.stringify(entries);
    expect(verified).toBe(true);
    for (const bad of ["asha@", "Asha", "9000000201"]) expect(trail).not.toContain(bad);
    const types = entries.map((e) => e.entry.type); expect(types).toContain("attendance.session_created"); expect(types).toContain("attendance.marked");
  });

  test("only people on the list who may attend can be marked", async () => {
    const s = await society(); const id = (await mk(s, "in_person")).json.session.id;
    await setCanAttend(s.h, s.sid, s.bharat, false);   // changed: a new snapshot says so (the list is frozen; there is no UPDATE of a voter)
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: s.bharat }, s.jar)).json.code).toBe("not_on_list");
    expect((await s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions`, undefined, s.jar)).json.sessions[0].counts.eligible).toBe(1);
  });
});

describe("attendance audit fixes (0.2.1)", () => {
  test("erasing a list with sessions and marks works; a plain delete or update of a mark is still refused", async () => {
    const s = await society(); const id = (await mk(s, "in_person")).json.session.id;
    await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: s.asha }, s.jar);
    expect(() => s.h.raw.query("DELETE FROM att_marks").run()).toThrow();
    expect(() => s.h.raw.query("UPDATE att_marks SET marked_by = 'x'").run()).toThrow();
    expect(s.h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get()).toEqual({ n: 1 });
    // changed: the erase route is a later slice; the Organizer erase is src/erase.ts, run here in its one batch with its signed line (as test/erase.test.ts does)
    const e = await society(); const sess = (await mk(e, "in_person")).json.session.id;
    await e.h.call("POST", `/api/lists/${e.sid}/attendance/sessions/${sess}/mark`, { voterId: e.asha }, e.jar);
    await commit(e.h.env, e.sid, eraseListStatements(e.h.env, e.sid, e.h.clock.now), "attendance.list_erased", await staffActor(e.h.env, "organizer@sample.example", "organizer"), { people: 2 }, e.h.clock.now);
    expect(e.h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get()).toEqual({ n: 0 });
    expect(e.h.raw.query("SELECT COUNT(*) AS n FROM att_sessions").get()).toEqual({ n: 0 });
  });

  test("public attendance routes answer 410 for an erased list", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    expect((await s.h.call("GET", `/api/v/${s.slug}/attendance`)).status).toBe(200);
    s.h.raw.query("UPDATE att_lists SET erased_at = 1").run();
    for (const u of [`/api/v/${s.slug}/attendance`, `/api/v/${s.slug}/attendance/${id}`]) { const r = await s.h.call("GET", u); expect(r.status).toBe(410); expect(r.json.code).toBe("erased"); }
  });

  test("title and place are capped and lose control characters", async () => {
    const s = await society(); const post = (b: object) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { startsAt: "2026-12-05T18:00", mode: "online", ...b }, s.jar);
    expect((await post({ title: "T".repeat(81) })).status).toBe(400);
    const r = await post({ title: "Annual\u0007 meet\u0000ing", place: "Hall\u001b" + "p".repeat(300) }); expect(r.status).toBe(201);
    expect(r.json.session.title).toBe("Annual meeting"); expect(r.json.session.place.length).toBe(120); expect(r.json.session.place).not.toMatch(/[\u0000-\u001f]/);
  });
});

describe("attendance audit fixes (0.2.2)", () => {
  test("sign-in and self-mark answer 410 for an erased list", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    const v = await s.h.member(s.slug, "asha@sample.example");
    s.h.raw.query("UPDATE att_lists SET erased_at = 1").run();
    const code = s.h.code("asha@sample.example");
    const a = await s.h.call("POST", `/api/v/${s.slug}/verify`, { email: "asha@sample.example", code }); expect(a.status).toBe(410); expect(a.json.code).toBe("erased");
    const b = await s.h.call("POST", `/api/v/${s.slug}/attendance/${id}/here`, {}, v); expect(b.status).toBe(410); expect(b.json.code).toBe("erased");
  });

  test("a title of 81 letters is refused by the code, and by the database", async () => {
    const s = await society();
    const r = await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "T".repeat(81), startsAt: "2026-12-05T18:00", mode: "online" }, s.jar); expect(r.status).toBe(400); expect(r.json.code).toBe("bad_title");
    const snap = s.h.raw.query("SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC").get(s.sid) as { id: string };
    const ins = (title: string) => s.h.raw.query("INSERT INTO att_sessions (id, list_id, snapshot_id, title, starts_at, mode, created_by, created_at) VALUES (?, ?, ?, ?, 1, 'online', 'p', 1)").run("x" + title.length, s.sid, snap.id, title);
    expect(() => ins("T".repeat(81))).toThrow(); expect(() => ins("T".repeat(80))).not.toThrow();
  });

  test("a voter cannot mark themselves more than 12 hours after the start; the team still can", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    s.h.clock.now = START + 12 * 3_600_000 + 1;
    const v = await s.h.member(s.slug, "asha@sample.example");
    const r = await s.h.call("POST", `/api/v/${s.slug}/attendance/${id}/here`, {}, v); expect(r.status).toBe(403); expect(r.json.code).toBe("too_late");
    expect(s.h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get()).toEqual({ n: 0 });
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: s.asha }, await s.h.staff("co@sample.example"))).status).toBe(200);
  });

  test("a voter can still mark themselves exactly 12 hours after the start", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    s.h.clock.now = START + 12 * 3_600_000;
    const v = await s.h.member(s.slug, "asha@sample.example");
    expect((await s.h.call("POST", `/api/v/${s.slug}/attendance/${id}/here`, {}, v)).status).toBe(200);
  });
});
