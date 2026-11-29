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

const table = (raw: Database, t: string) => JSON.stringify(rows(raw, `SELECT * FROM ${t} ORDER BY rowid`));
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

describe("B2: the erase removes every address row whatever the letter case", () => {
  async function mixed() {
    const { env, raw } = await makeEnv();
    const k = await twoLists(raw);
    void k;
    const m = (email: string, role: string) => run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES ('lista', ?, ?, 'active', 'p_org000000001', ?)", email, role, T0);
    m("Org.Mixed@Example.com", "organizer"); m("CO.UPPER@EXAMPLE.COM", "co-organizer"); m("lower.keeps@example.com", "co-organizer");
    run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES ('listb', 'Lower.Keeps@Example.com', 'co-organizer', 'active', 'p_org000000001', ?)", T0);
    let id = 0;
    const mail = (to: string, list: string | null) => run(raw, "INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES (?, 's', 'b', 'otp', 'sent', ?, ?)", to, T0, list ?? null) || id++;
    for (const to of ["org.mixed@example.com", "ORG.MIXED@EXAMPLE.COM", "Org.Mixed@Example.com", "co.upper@example.com", "Co.Upper@Example.Com", "lower.keeps@example.com"]) mail(to, null);
    mail("Asha.A@Example.com", null);       // a voter of list A, mail written without list_id
    mail("ASHA.A@EXAMPLE.COM", "lista");
    for (const e of ["org.mixed@example.com", "CO.UPPER@example.com", "lower.keeps@example.com"]) {
      run(raw, "INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)", "u" + e, e, T0);
      run(raw, "INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES (?, 'staff', ?, NULL, ?, ?)", "s" + e, e.toUpperCase(), T0, T0 + 9);
      run(raw, "INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES (?, 'staff', NULL, 'h', ?, ?)", e.toUpperCase(), T0, T0 + 9);
    }
    const actor = await staffActor(env, "org.a@example.com", "organizer");
    await commit(env, "lista", eraseListStatements(env, "lista", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
    return { env, raw };
  }
  const all = (raw: Database) => rows<{ name: string }>(raw, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'audit_entries'")
    .map((t) => `${t.name}: ${JSON.stringify(rows(raw, `SELECT * FROM "${t.name}"`))}`).join("\n").toLowerCase();

  test("mail_outbox, users, sessions, otp_codes and memberships hold no address of the erased staff, in any case", async () => {
    const { raw } = await mixed();
    const text = all(raw);
    expect(text).not.toContain("org.mixed@example.com");
    expect(text).not.toContain("co.upper@example.com");
    expect(rows(raw, "SELECT to_addr FROM mail_outbox WHERE lower(to_addr) LIKE '%mixed%' OR lower(to_addr) LIKE '%upper%'")).toEqual([]);
  });
  test("a person who still works on another list keeps their account and mail, found in any case", async () => {
    const { raw } = await mixed();
    expect(rows(raw, "SELECT to_addr FROM mail_outbox WHERE lower(to_addr) = 'lower.keeps@example.com'").length).toBe(1);
    expect(rows(raw, "SELECT id FROM users WHERE email = 'lower.keeps@example.com'").length).toBe(1);
    expect(rows(raw, "SELECT id FROM sessions WHERE email = 'lower.keeps@example.com'").length).toBe(1);
    expect(rows(raw, "SELECT id FROM otp_codes WHERE email = 'lower.keeps@example.com'").length).toBe(1);
  });
  test("a mail to a person of the erased list goes even when it carries no list_id (the schema cannot force one) and the case differs", async () => {
    const { raw } = await mixed();
    expect(all(raw)).not.toContain("asha.a@example.com");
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
