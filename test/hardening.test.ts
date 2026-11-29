// A4 fixes after the audit (B1, B2 and the notes). Every test reads the real migrations through src/db-sqlite.ts.
// B1: with recursive_triggers OFF (the default in bun:sqlite and in D1) SQLite deletes the conflicting row of an INSERT OR REPLACE /
//     UPDATE OR REPLACE WITHOUT firing the DELETE triggers. So each guarded table must refuse a REPLACE on EVERY unique constraint,
//     and the table must be byte for byte as before. One test per table and per unique constraint.
// B2: the erase removes every address row whatever the letter case.
import { describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { commit, staffActor, verifyAudit } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { addList, addMark, addPerson, addSession, addSnapshot, HEX, makeEnv, one, rows, run, T0, twoLists } from "./db-helpers";

// (no ORDER BY rowid: the guarded tables are WITHOUT ROWID; rows are sorted as text so the comparison does not depend on storage order)
const table = (raw: Database, t: string) => JSON.stringify(rows(raw, `SELECT * FROM ${t}`).map((r) => JSON.stringify(r)).sort());
/** The statement is refused AND the table is exactly as before. */
function refused(raw: Database, t: string, sql: string, ...v: unknown[]) {
  const before = table(raw, t);
  expect(() => run(raw, sql, ...v)).toThrow();
  expect(table(raw, t)).toBe(before);
}
async function marked() {
  const { env, raw } = await makeEnv();
  const k = await twoLists(raw);
  addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101", method: "email", by: "p_asha00000001" });
  return { env, raw, k };
}

describe("B1: recursive_triggers is OFF, and the guards still hold against REPLACE", () => {
  test("the setting under test is really OFF", async () => {
    const { raw } = await makeEnv();
    expect(one<{ recursive_triggers: number }>(raw, "PRAGMA recursive_triggers")!.recursive_triggers).toBe(0);
  });

  test("att_lists: REPLACE on the id (a live list and an erased list), on verify_slug, and on source_list_id", async () => {
    // the rows hit by the REPLACE have no children: otherwise a foreign key would stop it and the trigger would prove nothing
    const { raw } = await makeEnv(); addList(raw, "lista", "snapshot"); addList(raw, "listb", "upload");
    const ins = (id: string, sl: string | null, slug: string, src = sl ? "snapshot" : "upload") =>
      `INSERT OR REPLACE INTO att_lists (id, name, source, source_list_id, verify_slug, created_by, created_at) VALUES ('${id}', 'Replaced', '${src}', ${sl ? `'${sl}'` : "NULL"}, '${slug}', 'x', 1)`;
    refused(raw, "att_lists", ins("lista", "vl-other", "aaaaaaaaaaaaaaaa"));                       // primary key
    const slugA = one<{ verify_slug: string }>(raw, "SELECT verify_slug FROM att_lists WHERE id = 'lista'")!.verify_slug;
    refused(raw, "att_lists", ins("lnew", null, slugA));                                           // verify_slug
    refused(raw, "att_lists", ins("lnew", "vl-lista", "bbbbbbbbbbbbbbbb"));                        // source_list_id (partial unique index)
    run(raw, "UPDATE att_lists SET erased_at = 5 WHERE id = 'lista'");
    refused(raw, "att_lists", ins("lista", "vl-lista", slugA));                                    // an erase cannot be undone by REPLACE
    expect(one<{ erased_at: number }>(raw, "SELECT erased_at FROM att_lists WHERE id = 'lista'")!.erased_at).toBe(5);
    expect(() => addSnapshot(raw, "lista", "sa9", "snapshot", 9, HEX("9"))).toThrow(/erased/);
  });
  test("att_lists: UPDATE OR REPLACE onto another list's id or link", async () => {
    const { raw } = await makeEnv(); addList(raw, "lista", "snapshot"); addList(raw, "listb", "upload");
    refused(raw, "att_lists", "UPDATE OR REPLACE att_lists SET id = 'lista' WHERE id = 'listb'");
    refused(raw, "att_lists", "UPDATE OR REPLACE att_lists SET verify_slug = (SELECT verify_slug FROM att_lists WHERE id = 'lista') WHERE id = 'listb'");
  });

  test("att_snapshots: REPLACE on the id, on (list_id, seq), and on (list_id, snapshot_fingerprint)", async () => {
    const { raw } = await makeEnv(); addList(raw, "lista"); addSnapshot(raw, "lista", "sa1");   // no people, no session: only the trigger can stop it
    const ins = (id: string, seq: number, fp: string) => `INSERT OR REPLACE INTO att_snapshots (id, list_id, seq, source, snapshot_version, as_of, snapshot_fingerprint, frozen_fingerprint, people_count, imported_by, imported_at) VALUES ('${id}', 'lista', ${seq}, 'snapshot', 3, '2026-12-02', '${fp}', '${HEX("b")}', 0, 'x', 1)`;
    refused(raw, "att_snapshots", ins("sa1", 7, HEX("7")));       // id
    refused(raw, "att_snapshots", ins("sa7", 1, HEX("7")));       // (list_id, seq)
    refused(raw, "att_snapshots", ins("sa7", 7, HEX("a")));       // (list_id, snapshot_fingerprint)
  });
  test("att_snapshots: UPDATE OR REPLACE onto another snapshot's seq or fingerprint", async () => {
    const { raw } = await makeEnv(); addList(raw, "lista"); addSnapshot(raw, "lista", "sa1");
    addSnapshot(raw, "lista", "sa2", "snapshot", 2, HEX("c"));
    refused(raw, "att_snapshots", "UPDATE OR REPLACE att_snapshots SET seq = 1 WHERE id = 'sa2'");
    refused(raw, "att_snapshots", `UPDATE OR REPLACE att_snapshots SET snapshot_fingerprint = '${HEX("a")}' WHERE id = 'sa2'`);
    refused(raw, "att_snapshots", "UPDATE OR REPLACE att_snapshots SET id = 'sa1' WHERE id = 'sa2'");
  });

  test("att_people: REPLACE on (snapshot_id, person_key) and on (snapshot_id, unit_key, email_id)", async () => {
    const { raw, k } = await marked();   // a2 has no mark: a REPLACE of a1 would hit a foreign key, so the targets are a2
    const ins = (key: string, unitKey: string, email: string) => `INSERT OR REPLACE INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, name, capacity, can_attend) VALUES ('lista', 'sa1', '${key}', 'snapshot', 'A-101', '${unitKey}', '${email}', 'Rewritten', 'Owner', 0)`;
    refused(raw, "att_people", ins(k.a2, "A999", "evil@example.com"));                    // primary key
    refused(raw, "att_people", ins(HEX("e"), "A102", "bela.a@example.com"));               // (snapshot_id, unit_key, email_id)
  });
  test("att_people: UPDATE OR REPLACE onto another person", async () => {
    const { raw, k } = await marked();
    await addPerson(raw, "lista", "sa1", { unit: "A-103", email: "cy.a@example.com" });
    refused(raw, "att_people", `UPDATE OR REPLACE att_people SET person_key = '${k.a2}' WHERE email_id = 'cy.a@example.com'`);
    refused(raw, "att_people", "UPDATE OR REPLACE att_people SET unit_key = 'A102', email_id = 'bela.a@example.com' WHERE email_id = 'cy.a@example.com'");
  });

  test("att_sessions: REPLACE on the id; UPDATE OR REPLACE onto another id", async () => {
    const { raw } = await marked();
    addSession(raw, "lista", "sa1", "sesa3");   // no marks
    refused(raw, "att_sessions", "INSERT OR REPLACE INTO att_sessions (id, list_id, snapshot_id, title, starts_at, mode, created_by, created_at) VALUES ('sesa3', 'lista', 'sa1', 'Replaced', 1, 'online', 'x', 1)");
    addSession(raw, "lista", "sa1", "sesa2");
    refused(raw, "att_sessions", "UPDATE OR REPLACE att_sessions SET id = 'sesa3' WHERE id = 'sesa2'");
  });

  test("att_marks: REPLACE on (session_id, person_key); on the one-self-mark index", async () => {
    const { raw, k } = await marked();
    const ins = (person: string, unit: string, method: string, by: string) => `INSERT OR REPLACE INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES ('sesa', 'lista', 'sa1', '${person}', '${method}', '${by}', 1, '${unit}')`;
    refused(raw, "att_marks", ins(k.a1, "A-101", "organizer", "FORGED"));                  // primary key
    refused(raw, "att_marks", ins(k.a2, "A-102", "email", "p_asha00000001"));              // ux_att_marks_one_self_mark
  });
  test("att_marks: UPDATE OR REPLACE onto another mark", async () => {
    const { raw, k } = await marked();
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a2, unit: "A-102", method: "email", by: "p_bela00000001" });
    refused(raw, "att_marks", `UPDATE OR REPLACE att_marks SET person_key = '${k.a1}' WHERE person_key = '${k.a2}'`);
    refused(raw, "att_marks", "UPDATE OR REPLACE att_marks SET marked_by = 'p_asha00000001' WHERE marked_by = 'p_bela00000001'");
  });

  test("audit_entries: REPLACE on (list_id, seq); UPDATE OR REPLACE onto another entry", async () => {
    const { env, raw } = await makeEnv(); await twoLists(raw);
    const actor = await staffActor(env, "org.a@example.com", "organizer");
    for (let i = 1; i <= 3; i++) await commit(env, "lista", [], "attendance.session_created", actor, { n: i }, T0 + i);
    refused(raw, "audit_entries", "INSERT OR REPLACE INTO audit_entries (list_id, seq, ts, type, hash, sig, entry_json) SELECT list_id, seq, ts, 'forged.type', hash, sig, entry_json FROM audit_entries WHERE seq = 3");
    refused(raw, "audit_entries", "UPDATE OR REPLACE audit_entries SET seq = 2 WHERE seq = 3");
    expect((await verifyAudit(env, "lista")).ok).toBe(true);
  });
});

describe("B2: addresses are stored in one normal form (the database refuses the others), and the erase finds every address row", () => {
  const ins: Record<string, (addr: string) => void> = {};
  let n = 0;   // A11: a counter, not Math.random(): a random id could in theory collide and fail a test by chance
  const seedFor = async () => {
    const { env, raw } = await makeEnv(); await twoLists(raw);
    ins.users = (a) => run(raw, "INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)", "u" + (++n), a, T0);
    ins.sessions = (a) => run(raw, "INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES (?, 'staff', ?, NULL, ?, ?)", "s" + (++n), a, T0, T0 + 9);
    ins.otp_codes = (a) => run(raw, "INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES (?, 'staff', NULL, 'h', ?, ?)", a, T0, T0 + 9);
    ins.memberships = (a) => run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES ('lista', ?, 'co-organizer', 'active', 'p_org000000001', ?)", a, T0);
    ins.mail_outbox = (a) => run(raw, "INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at) VALUES (?, 's', 'b', 'otp', 'queued', ?)", a, T0);
    ins.att_people = (a) => run(raw, "INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, capacity) VALUES ('lista', 'sa1', ?, 'snapshot', 'Z-1', 'Z1', ?, 'Owner')", HEX("5").slice(0, 50) + String(++n).padStart(14, "0"), a);
    return { env, raw };
  };
  const outcome = (f: () => void) => { try { f(); return "accepted"; } catch { return "refused"; } };
  for (const t of ["users", "sessions", "otp_codes", "memberships", "mail_outbox", "att_people"]) {
    test(`${t}: upper case, surrounding spaces, tab and newline are refused; a normal address is accepted`, async () => {
      await seedFor();
      for (const bad of ["Upper.Case@example.com", "UPPER@EXAMPLE.COM", " lead@example.com", "trail@example.com ", "\ttab@example.com", "nl@example.com\n"])
        expect([t, JSON.stringify(bad), outcome(() => ins[t]!(bad))]).toEqual([t, JSON.stringify(bad), "refused"]);
      ins[t]!("fine.address@example.com");
    });
  }
  test("known limit: SQLite folds ASCII only, so a non-ASCII address in any case is NOT checked by the database (A6 must lower-case with Unicode rules)", async () => {
    await seedFor();
    ins.users!("élise@example.com"); ins.users!("Élise@example.com");   // both accepted: this is the documented gap, not a feature
  });

  async function scene() {
    const { env, raw } = await makeEnv(); await twoLists(raw);
    const m = (list: string, email: string, role: string) => run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES (?, ?, ?, 'active', 'p_org000000001', ?)", list, email, role, T0);
    m("lista", "org.mixed@example.com", "organizer"); m("lista", "co.upper@example.com", "co-organizer"); m("lista", "lower.keeps@example.com", "co-organizer");
    m("listb", "lower.keeps@example.com", "co-organizer"); m("listb", "asha.a@example.com", "co-organizer");   // asha.a is a voter of A and staff of B
    const mail = (to: string, list: string | null) => run(raw, "INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES (?, 's', 'b', 'otp', 'sent', ?, ?)", to, T0, list);
    for (const to of ["org.mixed@example.com", "co.upper@example.com", "lower.keeps@example.com"]) mail(to, null);
    mail("asha.a@example.com", null);       // asha.a: voter of A, staff of B: this one is B's sign-in mail and must stay
    mail("bela.a@example.com", null);       // bela.a: voter of A only, mail without list_id: goes
    mail("asha.a@example.com", "lista");    // tied to A: goes
    mail("asha.a@example.com", "listb");    // tied to B: stays
    for (const e of ["org.mixed@example.com", "co.upper@example.com", "lower.keeps@example.com"]) {
      run(raw, "INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)", "u" + e, e, T0);
      run(raw, "INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES (?, 'staff', ?, NULL, ?, ?)", "s" + e, e, T0, T0 + 9);
      run(raw, "INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES (?, 'staff', NULL, 'h', ?, ?)", e, T0, T0 + 9);
    }
    const actor = await staffActor(env, "org.a@example.com", "organizer");
    await commit(env, "lista", eraseListStatements(env, "lista", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
    return { env, raw };
  }
  const all = (raw: Database) => rows<{ name: string }>(raw, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'audit_entries'")
    .map((t) => `${t.name}: ${JSON.stringify(rows(raw, `SELECT * FROM "${t.name}"`))}`).join("\n");

  test("no address of the erased staff or of a voter of A remains, except those that still work on B", async () => {
    const { raw } = await scene();
    const text = all(raw);
    expect(text).not.toContain("org.mixed@example.com");
    expect(text).not.toContain("co.upper@example.com");
    expect(text).not.toContain("bela.a@example.com");
  });
  test("a person who still works on another list keeps their account and mail", async () => {
    const { raw } = await scene();
    for (const t of [["mail_outbox", "to_addr"], ["users", "email"], ["sessions", "email"], ["otp_codes", "email"]] as const)
      expect([t[0], rows(raw, `SELECT 1 FROM ${t[0]} WHERE ${t[1]} = 'lower.keeps@example.com'`).length]).toEqual([t[0], 1]);
  });
  test("a voter of A who is also active staff of B keeps B's mail (list_id NULL and list_id B); only A's mail to them goes", async () => {
    const { raw } = await scene();
    expect(rows<{ list_id: string | null }>(raw, "SELECT list_id FROM mail_outbox WHERE to_addr = 'asha.a@example.com' ORDER BY list_id").map((r) => r.list_id)).toEqual([null, "listb"]);
  });
});

describe("B1 (round 2): an explicit rowid cannot get round the guards; the guarded tables are WITHOUT ROWID", () => {
  const guarded = ["att_lists", "att_snapshots", "att_people", "att_sessions", "att_marks", "audit_entries"];
  test("PRAGMA table_list says WITHOUT ROWID for every guarded table", async () => {
    const { raw } = await makeEnv();
    for (const t of guarded) expect([t, one<{ wr: number }>(raw, "SELECT wr FROM pragma_table_list WHERE name = ?", t)?.wr]).toEqual([t, 1]);
  });
  // Before the change rowid 1 / 2 are the first rows of each table (att_people: row 2 has no mark, so no foreign key hides the result); after it these statements fail because the column does not exist.
  // Either way the statement must be refused and the table must stay as it was.
  test("att_marks: INSERT OR REPLACE with rowid / _rowid_, UPDATE SET rowid / oid", async () => {
    const { raw, k } = await marked();
    refused(raw, "att_marks", `INSERT OR REPLACE INTO att_marks (rowid, session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (1, 'sesa', 'lista', 'sa1', '${k.a2}', 'organizer', 'FORGED', 1, 'A-102')`);
    refused(raw, "att_marks", `INSERT OR REPLACE INTO att_marks (_rowid_, session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (1, 'sesa', 'lista', 'sa1', '${k.a2}', 'organizer', 'FORGED', 1, 'A-102')`);
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a2, unit: "A-102" });
    refused(raw, "att_marks", "UPDATE OR REPLACE att_marks SET rowid = 1 WHERE rowid = 2");
    refused(raw, "att_marks", "UPDATE OR REPLACE att_marks SET oid = 1 WHERE oid = 2");
  });
  test("att_people: INSERT OR REPLACE with rowid, UPDATE SET rowid", async () => {
    const { raw } = await marked();
    refused(raw, "att_people", `INSERT OR REPLACE INTO att_people (rowid, list_id, snapshot_id, person_key, source, unit, unit_key, email_id, capacity) VALUES (2, 'lista', 'sa1', '${HEX("e")}', 'snapshot', 'A-9', 'A9', 'evil@example.com', 'Owner')`);
    refused(raw, "att_people", "UPDATE OR REPLACE att_people SET rowid = 1 WHERE rowid = 2");
    refused(raw, "att_people", "UPDATE OR REPLACE att_people SET _rowid_ = 100 WHERE rowid = 2");
  });
  test("att_sessions: INSERT OR REPLACE with rowid, UPDATE SET rowid", async () => {
    const { raw } = await marked();
    addSession(raw, "lista", "sa1", "sesa2");
    refused(raw, "att_sessions", "INSERT OR REPLACE INTO att_sessions (rowid, id, list_id, snapshot_id, title, starts_at, mode, created_by, created_at) VALUES (2, 'sesnew', 'lista', 'sa1', 'Replaced', 1, 'online', 'x', 1)");
    refused(raw, "att_sessions", "UPDATE OR REPLACE att_sessions SET rowid = 1 WHERE id = 'sesa2'");
  });
  test("att_snapshots: INSERT OR REPLACE with rowid, UPDATE SET rowid", async () => {
    const { raw } = await makeEnv(); addList(raw, "lista"); addSnapshot(raw, "lista", "sa1"); addSnapshot(raw, "lista", "sa2", "snapshot", 2, HEX("c"));
    refused(raw, "att_snapshots", `INSERT OR REPLACE INTO att_snapshots (rowid, id, list_id, seq, source, snapshot_version, as_of, snapshot_fingerprint, frozen_fingerprint, people_count, imported_by, imported_at) VALUES (1, 'sa7', 'lista', 7, 'snapshot', 3, '2026-12-02', '${HEX("7")}', '${HEX("b")}', 0, 'x', 1)`);
    refused(raw, "att_snapshots", "UPDATE OR REPLACE att_snapshots SET rowid = 1 WHERE rowid = 2");
  });
  test("att_lists: INSERT OR REPLACE with rowid (also an erased list), UPDATE SET rowid", async () => {
    const { raw } = await makeEnv(); addList(raw, "lista", "snapshot"); addList(raw, "listb", "upload");
    run(raw, "UPDATE att_lists SET erased_at = 5 WHERE id = 'lista'");
    refused(raw, "att_lists", "INSERT OR REPLACE INTO att_lists (rowid, id, name, source, source_list_id, verify_slug, created_by, created_at) VALUES (1, 'lnew', 'Replaced', 'upload', NULL, 'cccccccccccccccc', 'x', 1)");
    refused(raw, "att_lists", "UPDATE OR REPLACE att_lists SET rowid = 1 WHERE rowid = 2");
    expect(one<{ erased_at: number }>(raw, "SELECT erased_at FROM att_lists WHERE id = 'lista'")!.erased_at).toBe(5);
  });
  test("audit_entries: INSERT OR REPLACE with rowid, UPDATE SET rowid", async () => {
    const { env, raw } = await makeEnv(); await twoLists(raw);
    const actor = await staffActor(env, "org.a@example.com", "organizer");
    for (let i = 1; i <= 3; i++) await commit(env, "lista", [], "attendance.session_created", actor, { n: i }, T0 + i);
    refused(raw, "audit_entries", "INSERT OR REPLACE INTO audit_entries (rowid, list_id, seq, ts, type, hash, sig, entry_json) VALUES (2, 'lista', 7, 1, 'forged.type', 'h', 's', '{}')");
    refused(raw, "audit_entries", "UPDATE OR REPLACE audit_entries SET rowid = 1 WHERE rowid = 2");
    expect((await verifyAudit(env, "lista")).ok).toBe(true);
  });
  test("a normal insert is never refused: many rows, after the deletes of an erased list, in any key order", async () => {
    const { env, raw } = await makeEnv();
    addList(raw, "lc", "snapshot"); addSnapshot(raw, "lc", "sc1", "snapshot", 1, HEX("1"));
    for (let i = 0; i < 120; i++) await addPerson(raw, "lc", "sc1", { unit: "C-" + i, email: `c${i}@example.com` });
    const actor = await staffActor(env, "org.c@example.com", "organizer");
    await commit(env, "lc", eraseListStatements(env, "lc", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
    expect(rows(raw, "SELECT 1 FROM att_people").length).toBe(0);
    addList(raw, "ld", "snapshot"); addSnapshot(raw, "ld", "sd2", "snapshot", 1, HEX("2"));
    for (let i = 300; i > 0; i--) await addPerson(raw, "ld", "sd2", { unit: "D-" + i, email: `d${i}@example.com` });
    addSession(raw, "ld", "sd2", "sesd");
    expect(rows(raw, "SELECT 1 FROM att_people").length).toBe(300);
    for (let i = 1; i <= 5; i++) await commit(env, "ld", [], "attendance.session_created", actor, { n: i }, T0 + i);
    expect((await verifyAudit(env, "ld")).ok).toBe(true);
  });
});

describe("notes of the audit", () => {
  test("trg_att_sessions_fixed: a session with no marks cannot move to another snapshot of its list, nor change its id", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    addSnapshot(raw, "lista", "sa2", "snapshot", 2, HEX("c"));
    refused(raw, "att_sessions", "UPDATE att_sessions SET snapshot_id = 'sa2' WHERE id = 'sesa'");
    refused(raw, "att_sessions", "UPDATE att_sessions SET id = 'other' WHERE id = 'sesa'");
    refused(raw, "att_sessions", "UPDATE att_sessions SET list_id = 'listb' WHERE id = 'sesa'");
  });
  test("att_snapshots: identity columns cannot be updated", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    for (const set of [`snapshot_fingerprint = '${HEX("d")}'`, "as_of = '2020-01-01'", "people_count = 99", "seq = 5", "id = 'zz'", "imported_by = 'x'", "imported_at = 1", `frozen_fingerprint = '${HEX("d")}'`, "frozen_cutoff_at = 1", "snapshot_version = 2", "list_id = 'listb'"])
      refused(raw, "att_snapshots", `UPDATE att_snapshots SET ${set} WHERE id = 'sa1'`);
  });
  test("a closed session cannot be reopened or edited; closing an open one works once", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    run(raw, "UPDATE att_sessions SET status = 'closed', closed_at = ? WHERE id = 'sesa'", T0 + 5);
    refused(raw, "att_sessions", "UPDATE att_sessions SET status = 'open' WHERE id = 'sesa'");
    refused(raw, "att_sessions", "UPDATE att_sessions SET status = 'open', closed_at = NULL WHERE id = 'sesa'");
    refused(raw, "att_sessions", "UPDATE att_sessions SET closed_at = 1 WHERE id = 'sesa'");
    refused(raw, "att_sessions", "UPDATE att_sessions SET title = 'Edited later' WHERE id = 'sesa'");
    refused(raw, "att_sessions", "UPDATE att_sessions SET starts_at = 1, place = 'elsewhere' WHERE id = 'sesa'");
    expect(one<{ status: string }>(raw, "SELECT status FROM att_sessions WHERE id = 'sesb'")!.status).toBe("open");
  });
  test("verifyAudit detects a changed type or ts column, not only a changed entry_json", async () => {
    for (const set of ["type = 'forged.type'", "ts = 1"]) {
      const { env, raw } = await makeEnv(); addList(raw, "lista");
      const actor = await staffActor(env, "org.a@example.com", "organizer");
      for (let i = 1; i <= 3; i++) await commit(env, "lista", [], "attendance.session_created", actor, { n: i }, T0 + i);
      expect((await verifyAudit(env, "lista")).ok).toBe(true);
      run(raw, "DROP TRIGGER trg_audit_no_update"); // the tamperer has the database
      run(raw, `UPDATE audit_entries SET ${set} WHERE seq = 2`);
      const r = await verifyAudit(env, "lista");
      expect([set, r.ok]).toEqual([set, false]);
      expect(r.problems[0]).toMatchObject({ seq: 2 });
    }
  });
  test("the audit table refuses an e-mail address in the type column too", async () => {
    const { raw } = await makeEnv(); addList(raw, "lista");
    expect(() => run(raw, "INSERT INTO audit_entries (list_id, seq, ts, type, hash, sig, entry_json) VALUES ('lista', 1, 1, 'a@b.com', 'h', 's', '{}')")).toThrow(/e-mail/);
  });
  test("rate_hits: a key cannot be updated into an e-mail address", async () => {
    const { raw } = await makeEnv();
    run(raw, "INSERT INTO rate_hits (k, ts) VALUES ('otp-email:p_asha00000001', 1)");
    refused(raw, "rate_hits", "UPDATE rate_hits SET k = 'a@b.com'");
    run(raw, "UPDATE rate_hits SET k = 'p_other00000001'");
  });
  test("the erase blanks the free text of the list row (name, country, creator) and keeps the link and the erase mark", async () => {
    const { env, raw } = await makeEnv();
    addList(raw, "listb", "upload", { name: "Asha Quillfeather's meetings" });
    const before = one<{ verify_slug: string }>(raw, "SELECT verify_slug FROM att_lists WHERE id = 'listb'")!;
    const actor = await staffActor(env, "org.b@example.com", "organizer");
    await commit(env, "listb", eraseListStatements(env, "listb", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
    const row = one<Record<string, unknown>>(raw, "SELECT * FROM att_lists WHERE id = 'listb'")!;
    expect(JSON.stringify(row)).not.toMatch(/Asha|Quillfeather|India|p_org/);
    expect(row).toMatchObject({ erased_at: T0 + 100, verify_slug: before.verify_slug, created_by: "", country: "", source: "upload" });
    expect(String(row.name).length).toBeGreaterThanOrEqual(2);
  });
  test("an erased list row cannot be edited any more (name, country)", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    run(raw, "UPDATE att_lists SET erased_at = 5 WHERE id = 'lista'");
    refused(raw, "att_lists", "UPDATE att_lists SET name = 'Asha Quillfeather' WHERE id = 'lista'");
  });
});
