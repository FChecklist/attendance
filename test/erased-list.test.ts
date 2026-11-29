// A4 round 3: an erased list takes no new rows with an address, on EVERY table that carries a list_id (insert and update),
// and the erase's own batch and every legitimate write still work. Every test reads the real migrations.
import { describe, expect, test } from "bun:test";
import { commit, staffActor } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { addMark, makeEnv, one, rows, run, T0, twoLists } from "./db-helpers";

const LATE = "late@example.com";
const sess = (id: string, list: string | null, email = LATE, kind = list ? "member" : "staff") =>
  run0("INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES (?, ?, ?, ?, 1, 2)", id, kind, email, list);
const otp = (list: string | null, email = LATE) =>
  run0("INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, 'h', 1, 2)", email, list ? "member" : "staff", list);
const mail = (list: string | null, to = LATE) =>
  run0("INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES (?, 's', 'b', 'k', 'queued', 1, ?)", to, list);
const memb = (list: string, email = LATE) =>
  run0("INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES (?, ?, 'co-organizer', 'active', 'p', 1)", list, email);
let cur: ReturnType<typeof makeEnv> extends Promise<infer T> ? T : never;
function run0(sql: string, ...v: unknown[]) { return run(cur.raw, sql, ...v); }

async function scene(erase: boolean) {
  cur = await makeEnv();
  await twoLists(cur.raw);
  if (erase) {
    const actor = await staffActor(cur.env, "org.a@example.com", "organizer");
    await commit(cur.env, "lista", eraseListStatements(cur.env, "lista", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
  }
  return cur;
}

describe("INSERT on an erased list is refused (sessions, otp_codes, mail_outbox, memberships)", () => {
  test("each refused, and nothing is written", async () => {
    const { raw } = await scene(true);
    expect(() => sess("s9", "lista")).toThrow(/erased/);
    expect(() => otp("lista")).toThrow(/erased/);
    expect(() => mail("lista")).toThrow(/erased/);
    expect(() => memb("lista")).toThrow(/erased/);
    for (const t of ["sessions", "otp_codes", "mail_outbox", "memberships"]) expect(rows(raw, `SELECT * FROM ${t}`)).toEqual([]);
  });
});

describe("UPDATE that moves or changes a row onto an erased list is refused", () => {
  test("sessions, otp_codes, mail_outbox, memberships: a row of a live list cannot be moved onto lista", async () => {
    const { raw } = await scene(true);
    sess("sb", "listb"); otp("listb"); mail("listb"); memb("listb");
    expect(() => run(raw, "UPDATE sessions SET list_id = 'lista' WHERE id = 'sb'")).toThrow(/erased/);
    expect(() => run(raw, "UPDATE otp_codes SET list_id = 'lista'")).toThrow(/erased/);
    expect(() => run(raw, "UPDATE mail_outbox SET list_id = 'lista'")).toThrow(/erased/);
    expect(() => run(raw, "UPDATE memberships SET list_id = 'lista'")).toThrow(/erased/);
    for (const t of ["sessions", "otp_codes", "mail_outbox", "memberships"]) expect(rows(raw, `SELECT * FROM ${t}`).length).toBe(1);
    expect(rows(raw, "SELECT list_id FROM otp_codes")).toEqual([{ list_id: "listb" }]);
  });
  test("a row with list_id NULL cannot be given an erased list either", async () => {
    const { raw } = await scene(true);
    otp(null); mail(null);
    expect(() => run(raw, "UPDATE otp_codes SET list_id = 'lista'")).toThrow(/erased/);
    expect(() => run(raw, "UPDATE mail_outbox SET list_id = 'lista'")).toThrow(/erased/);
  });
  test("the other tables: marks, people, snapshots, sessions of a list, audit entries", async () => {
    const { raw } = await scene(true);
    const person = one<{ person_key: string }>(raw, "SELECT person_key FROM att_people WHERE list_id = 'listb' AND unit = 'B-201'")!.person_key;
    addMark(raw, { session: "sesb", list: "listb", snap: "sb1", person, unit: "B-201" });
    expect(() => run(raw, "UPDATE att_people SET list_id = 'lista'")).toThrow();           // frozen
    expect(() => run(raw, "UPDATE att_marks SET list_id = 'lista'")).toThrow();            // append-only (a mark of listb exists)
    expect(() => run(raw, "UPDATE att_snapshots SET list_id = 'lista' WHERE id = 'sb1'")).toThrow();
    expect(() => run(raw, "UPDATE att_sessions SET list_id = 'lista' WHERE id = 'sesb'")).toThrow();
    expect(() => run(raw, "UPDATE audit_entries SET list_id = 'lista'")).toThrow();
  });
});

describe("legitimate writes still work", () => {
  test("live list: insert and update; list_id NULL: staff sign-in rows and late mail", async () => {
    const { raw } = await scene(true);
    sess("sb", "listb"); otp("listb"); mail("listb"); memb("listb");
    sess("st", null, "staff@example.com"); otp(null, "staff@example.com"); mail(null, "staff@example.com"); mail(null);   // NULL list_id is never refused
    run(raw, "UPDATE otp_codes SET attempts = attempts + 1, used_at = 5 WHERE list_id = 'listb'");
    run(raw, "UPDATE mail_outbox SET status = 'sent' WHERE list_id = 'listb'");
    run(raw, "UPDATE memberships SET status = 'removed' WHERE list_id = 'listb'");
    run(raw, "UPDATE sessions SET expires_at = 9 WHERE id = 'sb'");
    expect(one<{ n: number }>(raw, "SELECT count(*) n FROM mail_outbox")!.n).toBe(3);
  });
  test("the erase's own batch still runs on a list that has all of these rows, and a live list is unaffected", async () => {
    const { raw } = await scene(false);
    sess("sa", "lista"); otp("lista"); mail("lista"); memb("lista");
    sess("sb", "listb"); otp("listb"); mail("listb"); memb("listb", "other@example.com");
    const actor = await staffActor(cur.env, "org.a@example.com", "organizer");
    await commit(cur.env, "lista", eraseListStatements(cur.env, "lista", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
    for (const t of ["sessions", "otp_codes", "mail_outbox", "memberships"]) expect(rows(raw, `SELECT list_id FROM ${t}`)).toEqual([{ list_id: "listb" }]);
  });
  test("a late mail with list_id NULL is NOT guarded (the schema cannot tell which list it belongs to)", async () => {
    const { raw } = await scene(true);
    mail(null);
    expect(one<{ n: number }>(raw, "SELECT count(*) n FROM mail_outbox")!.n).toBe(1);
  });
  test("audit_entries of an erased list are allowed: the payload cannot hold an address", async () => {
    const { env, raw } = await scene(true);
    const actor = await staffActor(env, "org.a@example.com", "organizer");
    await commit(env, "lista", [], "attendance.late", actor, {}, T0 + 200);
    expect(one<{ n: number }>(raw, "SELECT count(*) n FROM audit_entries WHERE list_id = 'lista'")!.n).toBe(2);
    expect(() => run(raw, "INSERT INTO audit_entries (list_id, seq, ts, type, hash, sig, entry_json) VALUES ('lista', 99, 1, 't', 'h', 's', '{\"a\":\"x" + "@" + "y\"}')")).toThrow(/e-mail/);
  });
});
