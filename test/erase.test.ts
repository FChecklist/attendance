// A4: the Organizer erase (decision D6). src/erase.ts is the statement list; this test proves that everything personal of the erased list
// is gone from EVERY table, that the other list is untouched, and that the audit chain stays verifiable and holds nothing personal.
import { describe, expect, test } from "bun:test";
import { commit, staffActor, verifyAudit } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { HttpError } from "../src/errors";
import { addMark, addSession, makeEnv, one, rows, run, T0, twoLists } from "./db-helpers";

// strings that identify people of list A: addresses, names, a mobile, free text typed by the Organizer
const SECRETS_A = ["asha.a@example.com", "bela.a@example.com", "org.a@example.com", "co.a@example.com", "Asha Quillfeather", "Bela Thornbury", "9100000001", "Moonlit Annex", "Quarterly review for Asha"];

async function seeded() {
  const { env, raw } = await makeEnv();
  const k = await twoLists(raw);
  run(raw, "UPDATE att_people SET email_id = email_id WHERE 0"); // no-op: people are frozen; the mobile of list A's people is '' by rule
  addSession(raw, "lista", "sa1", "sesa2", "Quarterly review for Asha", "Moonlit Annex");
  addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101", method: "email", by: "p_asha00000001" });
  addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a2, unit: "A-102" });
  addMark(raw, { session: "sesb", list: "listb", snap: "sb1", person: k.b1, unit: "B-201" });
  const m = (list: string, email: string, role: string) => run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES (?, ?, ?, 'active', 'p_org000000001', ?)", list, email, role, T0);
  m("lista", "org.a@example.com", "organizer"); m("lista", "co.a@example.com", "co-organizer"); m("listb", "org.b@example.com", "organizer");
  m("lista", "both.ab@example.com", "co-organizer"); m("listb", "both.ab@example.com", "co-organizer");
  for (const [id, email] of [["u1", "org.a@example.com"], ["u2", "co.a@example.com"], ["u3", "org.b@example.com"], ["u4", "both.ab@example.com"]] as const) {
    run(raw, "INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)", id, email, T0);
    run(raw, "INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES (?, 'staff', ?, NULL, ?, ?)", "st" + id, email, T0, T0 + 1000);
    run(raw, "INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES (?, 'staff', NULL, 'h', ?, ?)", email, T0, T0 + 1000);
    run(raw, "INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES (?, 'Your code', '123456', 'otp', 'sent', ?, NULL)", email, T0);
  }
  run(raw, "INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES ('m1', 'member', 'asha.a@example.com', 'lista', ?, ?)", T0, T0 + 1000);
  run(raw, "INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES ('m2', 'member', 'chet.b@example.com', 'listb', ?, ?)", T0, T0 + 1000);
  run(raw, "INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES ('asha.a@example.com', 'member', 'lista', 'h', ?, ?)", T0, T0 + 1000);
  run(raw, "INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES ('chet.b@example.com', 'member', 'listb', 'h', ?, ?)", T0, T0 + 1000);
  run(raw, "INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES ('co.a@example.com', 'Invitation', 'Your code 123456 for Asha Quillfeather', 'invite', 'sent', ?, 'lista')", T0);
  run(raw, "INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES ('org.b@example.com', 'Invitation', 'hello', 'invite', 'sent', ?, 'listb')", T0);
  run(raw, "INSERT INTO rate_hits (k, ts) VALUES ('otp-email:p_asha00000001', ?)", T0);
  const actor = await staffActor(env, "org.a@example.com", "organizer");
  await commit(env, "lista", [], "attendance.session_created", actor, { session: "sesa" }, T0);
  await commit(env, "lista", [], "attendance.marked", actor, { session: "sesa", person: "p_asha00000001" }, T0 + 1);
  await commit(env, "listb", [], "attendance.session_created", actor, { session: "sesb" }, T0);
  return { env, raw, actor, k };
}

/** Every table, every row, as text, so a leftover in ANY column of ANY table is found. */
function dump(raw: ReturnType<typeof makeEnv> extends Promise<infer T> ? T extends { raw: infer R } ? R : never : never, only?: string[]) {
  const out: Record<string, string> = {};
  for (const { name } of rows<{ name: string }>(raw, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
    if (only && !only.includes(name)) continue;
    out[name] = JSON.stringify(rows(raw, `SELECT * FROM "${name}"`));
  }
  return out;
}

describe("the Organizer erase", () => {
  test("before the erase the seeded strings really are in the database (so the later search means something)", async () => {
    const { raw } = await seeded();
    const text = Object.values(dump(raw)).join("\n");
    for (const s of SECRETS_A) if (s !== "9100000001") expect(text).toContain(s);
  });

  test("after it, no table holds an address, name or text of list A; list B is untouched", async () => {
    const { env, raw, actor, k } = await seeded();
    const before = dump(raw);
    const seq = await commit(env, "lista", eraseListStatements(env, "lista", T0 + 100), "attendance.list_erased", actor, { people: 2, marks: 2 }, T0 + 100);
    expect(seq).toBe(3);
    const after = dump(raw);
    for (const [table, text] of Object.entries(after)) for (const s of SECRETS_A) expect([table, text.includes(s)]).toEqual([table, false]);
    // the tables that hold a list's rows are empty for list A
    for (const t of ["att_marks", "att_sessions", "att_people", "att_snapshots", "memberships", "sessions", "otp_codes", "mail_outbox"]) {
      expect([t, one<{ n: number }>(raw, `SELECT COUNT(*) AS n FROM ${t} WHERE list_id = 'lista'`)!.n]).toEqual([t, 0]);
    }
    // list B: every row of every list-B table is as before
    for (const t of ["att_marks", "att_sessions", "att_people", "att_snapshots", "memberships", "sessions", "otp_codes", "mail_outbox"]) {
      const text = (xs: unknown[]) => xs.map((x) => JSON.stringify(x)).sort();
      expect([t, text(rows(raw, `SELECT * FROM ${t} WHERE list_id = 'listb'`))]).toEqual([t, text(JSON.parse(before[t]!).filter((r: { list_id: string }) => r.list_id === "listb"))]);
    }
    expect(one<{ n: number }>(raw, "SELECT COUNT(*) AS n FROM att_marks WHERE person_key = ?", k.b1)!.n).toBe(1);
  });

  test("the list row stays as a tombstone: erased, no private code, its link kept; the audit chain stays and verifies", async () => {
    const { env, raw, actor } = await seeded();
    await commit(env, "lista", eraseListStatements(env, "lista", T0 + 100), "attendance.list_erased", actor, { people: 2 }, T0 + 100);
    expect(one(raw, "SELECT erased_at, created_by, verify_slug FROM att_lists WHERE id = 'lista'")).toMatchObject({ erased_at: T0 + 100, created_by: "" });
    const r = await verifyAudit(env, "lista");
    expect(r.ok).toBe(true); expect(r.count).toBe(3);
    const chain = Object.values(dump(raw, ["audit_entries"])).join("").toLowerCase();
    for (const s of SECRETS_A) expect(chain).not.toContain(s.toLowerCase());
    expect(chain).not.toContain("@");
  });

  test("sign-in accounts: those of staff who work on no other list go; one who still works on another list keeps theirs", async () => {
    const { env, raw, actor } = await seeded();
    await commit(env, "lista", eraseListStatements(env, "lista", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
    const who = (sql: string) => rows<{ e: string }>(raw, sql).map((r) => r.e).sort();
    const keep = ["both.ab@example.com", "org.b@example.com"]; // still on list B
    expect(who("SELECT email AS e FROM users")).toEqual(keep);
    expect(who("SELECT DISTINCT email AS e FROM sessions WHERE kind = 'staff'")).toEqual(keep);
    expect(who("SELECT DISTINCT email AS e FROM otp_codes WHERE purpose = 'staff'")).toEqual(keep);
    expect(who("SELECT DISTINCT to_addr AS e FROM mail_outbox WHERE list_id IS NULL")).toEqual(keep);
  });

  test("a second erase of the same list is a 409 and changes nothing", async () => {
    const { env, raw, actor } = await seeded();
    await commit(env, "lista", eraseListStatements(env, "lista", T0 + 100), "attendance.list_erased", actor, {}, T0 + 100);
    const err = await commit(env, "lista", eraseListStatements(env, "lista", T0 + 200), "attendance.list_erased", actor, {}, T0 + 200).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError); expect(err.status).toBe(409);
    expect(one<{ erased_at: number }>(raw, "SELECT erased_at FROM att_lists WHERE id = 'lista'")!.erased_at).toBe(T0 + 100);
    expect((await verifyAudit(env, "lista")).count).toBe(3);
  });

  test("an erase of a list that does not exist fails and writes nothing", async () => {
    const { env, raw, actor } = await seeded();
    const err = await commit(env, "nolist", eraseListStatements(env, "nolist", T0), "attendance.list_erased", actor, {}, T0).catch((e) => e);
    expect(err).toBeDefined();
    expect(one<{ n: number }>(raw, "SELECT COUNT(*) AS n FROM audit_entries WHERE list_id = 'nolist'")!.n).toBe(0);
  });

  test("without the erased_at statement first, the deletes are refused by the triggers (the erase works only through that switch)", async () => {
    const { env } = await seeded();
    const [, , ...deletes] = eraseListStatements(env, "lista", T0);
    await expect(env.DB.batch(deletes)).rejects.toThrow(/append-only/);
  });
});
