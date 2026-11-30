// A4: Attendance's own schema (migrations/0001_core.sql, 0002_memberships.sql). Every test reads the real migrations through src/db-sqlite.ts.
// Ported from voter-list: round10 section 2b (marks deletable only on erase; the purge half is gone with the purge), the round15 migration test
// (now "unit_at_mark is NOT NULL from the start"), round7 section 2 (database rules) and attendance.test.ts:234 (the title trigger).
import { describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { migrationFiles } from "../src/db-sqlite";
import { addList, addMark, addPerson, addSession, addSnapshot, HEX, makeEnv, one, rows, run, T0, twoLists } from "./db-helpers";

const names = (raw: Database, type: string) => rows<{ name: string }>(raw, "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name", type).map((r) => r.name);
const count = (raw: Database, sql: string, ...v: unknown[]) => one<{ n: number }>(raw, sql, ...v)!.n;

describe("migrations", () => {
  test("there are exactly 0001, 0002 and 0003, and they apply in order", async () => {
    expect(migrationFiles()).toEqual(["0001_core.sql", "0002_memberships.sql", "0003_self_mark_window.sql"]);
    const { raw } = await makeEnv();
    expect(rows<{ name: string }>(raw, "SELECT name FROM _migrations ORDER BY name").map((r) => r.name)).toEqual(migrationFiles());
  });
  test("the tables are the planned ones, and there is no payment table", async () => {
    const { raw } = await makeEnv();
    expect(names(raw, "table").filter((n) => n !== "_migrations")).toEqual(["att_lists", "att_marks", "att_people", "att_sessions", "att_snapshots", "audit_entries", "mail_outbox", "memberships", "otp_codes", "rate_hits", "sessions", "users"]);
    expect(names(raw, "view")).toEqual(["guard_assert"]);
    expect(names(raw, "table").join(" ")).not.toMatch(/order|pay|invoice|refund|price/i);
  });
  test("a migration file holds no local path and no e-mail address", () => {
    for (const f of migrationFiles()) {
      const text = readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
      expect(text).not.toMatch(/[A-Za-z]:\\|\/Users\/|\/home\//);
      expect(text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? []).toEqual([]);
    }
  });
});

describe("att_marks: append-only, and deletable only when the list is erased", () => {
  async function marked() {
    const { raw } = await makeEnv();
    const k = await twoLists(raw);
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101" });
    addMark(raw, { session: "sesb", list: "listb", snap: "sb1", person: k.b1, unit: "B-201" });
    return { raw, k };
  }
  test("a mark cannot be changed", async () => {
    const { raw } = await marked();
    expect(() => run(raw, "UPDATE att_marks SET unit_at_mark = 'Z-9' WHERE session_id = 'sesa'")).toThrow(/append-only/);
    expect(() => run(raw, "UPDATE att_marks SET marked_by = 'p_other000000' WHERE session_id = 'sesa'")).toThrow(/append-only/);
  });
  test("a mark cannot be deleted while its list is live, by any statement", async () => {
    const { raw } = await marked();
    expect(() => run(raw, "DELETE FROM att_marks WHERE session_id = 'sesa'")).toThrow(/append-only/);
    expect(() => run(raw, "DELETE FROM att_marks")).toThrow(/append-only/);
    expect(count(raw, "SELECT COUNT(*) AS n FROM att_marks")).toBe(2);
  });
  test("the parents of a mark cannot be deleted either, so the mark cannot be got rid of from above", async () => {
    const { raw } = await marked();
    for (const sql of ["DELETE FROM att_sessions WHERE id = 'sesa'", "DELETE FROM att_people WHERE list_id = 'lista'", "DELETE FROM att_snapshots WHERE id = 'sa1'", "DELETE FROM att_lists WHERE id = 'lista'"]) expect(() => run(raw, sql)).toThrow();
    expect(count(raw, "SELECT COUNT(*) AS n FROM att_marks")).toBe(2);
  });
  test("a person, session or snapshot with no mark is not deletable while the list is live either", async () => {
    const { raw, k } = await marked();
    expect(() => run(raw, "DELETE FROM att_people WHERE person_key = ?", k.b2)).toThrow(/kept until the list is erased/);
    addSession(raw, "listb", "sb1", "sesb2");
    expect(() => run(raw, "DELETE FROM att_sessions WHERE id = 'sesb2'")).toThrow(/kept until the list is erased/);
    addSnapshot(raw, "listb", "sb2", "upload", 2);
    expect(() => run(raw, "DELETE FROM att_snapshots WHERE id = 'sb2'")).toThrow(/kept until the list is erased/);
  });
  test("once erased_at is set, the marks of that list (and only that list) can be deleted", async () => {
    const { raw } = await marked();
    run(raw, "UPDATE att_lists SET erased_at = ? WHERE id = 'lista'", T0 + 1);
    run(raw, "DELETE FROM att_marks WHERE list_id = 'lista'");
    expect(count(raw, "SELECT COUNT(*) AS n FROM att_marks WHERE list_id = 'lista'")).toBe(0);
    expect(count(raw, "SELECT COUNT(*) AS n FROM att_marks WHERE list_id = 'listb'")).toBe(1);
    expect(() => run(raw, "DELETE FROM att_marks WHERE list_id = 'listb'")).toThrow(/append-only/);
  });
  test("an erased list still cannot have a mark edited, and takes no new rows", async () => {
    const { raw, k } = await marked();
    run(raw, "UPDATE att_lists SET erased_at = ? WHERE id = 'lista'", T0 + 1);
    expect(() => run(raw, "UPDATE att_marks SET unit_at_mark = 'Z-9' WHERE list_id = 'lista'")).toThrow(/append-only/);
    expect(() => addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a2, unit: "A-102" })).toThrow(/erased/);
    expect(() => addSession(raw, "lista", "sa1", "sesa2")).toThrow(/erased/);
    expect(() => addSnapshot(raw, "lista", "sa2", "snapshot", 2, HEX("c"))).toThrow(/erased/);
    await expect(addPerson(raw, "lista", "sa1", { unit: "A-103", email: "late.a@example.com" })).rejects.toThrow(/erased/);
    expect(() => run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES ('lista', 'late@example.com', 'co-organizer', 'active', 'p_o', 1)")).toThrow(/erased/);
  });
});

describe("unit_at_mark", () => {
  test("is NOT NULL in the table definition and refuses a NULL", async () => {
    const { raw } = await makeEnv(); const k = await twoLists(raw);
    const col = rows<{ name: string; notnull: number }>(raw, "PRAGMA table_info(att_marks)").find((c) => c.name === "unit_at_mark")!;
    expect(col.notnull).toBe(1);
    expect(() => addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: null })).toThrow(/NOT NULL/i);
  });
  test("must be the flat of that person on the snapshot", async () => {
    const { raw } = await makeEnv(); const k = await twoLists(raw);
    expect(() => addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-102" })).toThrow(/flat/);
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101" });
  });
});

describe("session title", () => {
  test("80 letters are allowed, 81 are not, and a one-letter title is not", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    addSession(raw, "lista", "sa1", "s80", "x".repeat(80));
    expect(() => addSession(raw, "lista", "sa1", "s81", "x".repeat(81))).toThrow(/at most 80/);
    expect(() => addSession(raw, "lista", "sa1", "s1", "x")).toThrow(/CHECK/i);
    expect(() => addSession(raw, "lista", "sa1", "s120", "x".repeat(120))).toThrow(/at most 80/);
  });
  test("an update cannot push a title past 80 letters; one within 80 is fine", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    expect(() => run(raw, "UPDATE att_sessions SET title = ? WHERE id = 'sesa'", "y".repeat(81))).toThrow(/at most 80/);
    run(raw, "UPDATE att_sessions SET title = ? WHERE id = 'sesa'", "y".repeat(80));
  });
  test("closing a session still works, and a session cannot move to another list or snapshot", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    run(raw, "UPDATE att_sessions SET status = 'closed', closed_at = ? WHERE id = 'sesa'", T0 + 5);
    expect(() => run(raw, "UPDATE att_sessions SET list_id = 'listb' WHERE id = 'sesa'")).toThrow();
    expect(() => run(raw, "UPDATE att_sessions SET snapshot_id = 'sb1' WHERE id = 'sesa'")).toThrow();
  });
});

describe("one self mark per e-mail code", () => {
  test("a second e-mail-code mark with the same private code in one session is refused, even for another person", async () => {
    const { raw } = await makeEnv(); const k = await twoLists(raw);
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101", method: "email", by: "p_asha00000001" });
    expect(() => addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a2, unit: "A-102", method: "email", by: "p_asha00000001" })).toThrow(/UNIQUE/i);
  });
  test("the same code may mark in another session, and different codes in one session", async () => {
    const { raw } = await makeEnv(); const k = await twoLists(raw);
    addSession(raw, "lista", "sa1", "sesa2");
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101", method: "email", by: "p_asha00000001" });
    addMark(raw, { session: "sesa2", list: "lista", snap: "sa1", person: k.a1, unit: "A-101", method: "email", by: "p_asha00000001" });
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a2, unit: "A-102", method: "email", by: "p_bela00000001" });
    expect(count(raw, "SELECT COUNT(*) AS n FROM att_marks")).toBe(3);
  });
  test("an Organizer may mark many people in one session with the same code, and one person only once", async () => {
    const { raw } = await makeEnv(); const k = await twoLists(raw);
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101", method: "organizer", by: "p_staff0000001" });
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a2, unit: "A-102", method: "organizer", by: "p_staff0000001" });
    expect(() => addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101", method: "organizer", by: "p_staff0000002" })).toThrow(/UNIQUE|PRIMARY/i);
  });
});

describe("isolation between lists and memberships", () => {
  test("a person of another list cannot be marked in this list's session, and the ids cannot be mixed", async () => {
    const { raw } = await makeEnv(); const k = await twoLists(raw);
    expect(() => addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.b1, unit: "B-201" })).toThrow(/FOREIGN KEY/i);
    expect(() => addMark(raw, { session: "sesa", list: "listb", snap: "sb1", person: k.b1, unit: "B-201" })).toThrow(/FOREIGN KEY/i);
    expect(() => addMark(raw, { session: "sesb", list: "lista", snap: "sa1", person: k.a1, unit: "A-101" })).toThrow(/FOREIGN KEY/i);
    expect(count(raw, "SELECT COUNT(*) AS n FROM att_marks")).toBe(0);
  });
  test("a session cannot run on a snapshot of another list; a person row cannot sit under another list's snapshot", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    expect(() => addSession(raw, "lista", "sb1", "bad")).toThrow(/FOREIGN KEY/i);
    await expect(addPerson(raw, "lista", "sb1", { unit: "Z-1", email: "zed.a@example.com" })).rejects.toThrow(/FOREIGN KEY/i);
  });
  test("a person's source must match their snapshot's source", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    await expect(addPerson(raw, "lista", "sa1", { unit: "Z-1", email: "zed.a@example.com", source: "upload" })).rejects.toThrow(/FOREIGN KEY/i);
  });
  test("membership in one list gives nothing in another: the lookup by (list, e-mail) finds only its own list", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    const m = (list: string, email: string, role: string) => run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES (?, ?, ?, 'active', 'p_org000000001', ?)", list, email, role, T0);
    m("lista", "org.a@example.com", "organizer"); m("listb", "org.b@example.com", "organizer"); m("lista", "co.a@example.com", "co-organizer");
    const role = (list: string, email: string) => one<{ role: string }>(raw, "SELECT role FROM memberships WHERE list_id = ? AND email = ? AND status = 'active'", list, email)?.role ?? null;
    expect(role("lista", "ORG.A@example.com")).toBe("organizer"); // e-mail IDs compare without case
    expect(role("listb", "org.a@example.com")).toBeNull();
    expect(role("lista", "org.b@example.com")).toBeNull();
    expect(role("listb", "co.a@example.com")).toBeNull();
    expect(rows(raw, "SELECT list_id FROM memberships WHERE email = 'org.a@example.com' AND status = 'active'")).toEqual([{ list_id: "lista" }]);
  });
  test("a membership needs a real list, has two roles only, and a list has one active Organizer", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    const m = (list: string, email: string, role: string, status = "active") => run(raw, "INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) VALUES (?, ?, ?, ?, 'p_org000000001', ?)", list, email, role, status, T0);
    expect(() => m("nolist", "x@example.com", "organizer")).toThrow(/FOREIGN KEY/i);
    expect(() => m("lista", "x@example.com", "voter")).toThrow(/CHECK/i);
    m("lista", "org.a@example.com", "organizer");
    expect(() => m("lista", "org2.a@example.com", "organizer")).toThrow(/UNIQUE/i);
    m("lista", "old.a@example.com", "organizer", "removed"); // a hand-over: the old Organizer is removed, the new one is active
  });
  test("a member sign-in belongs to one list; a staff sign-in to none", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    const s = (id: string, kind: string, list: string | null) => run(raw, "INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES (?, ?, 'v@example.com', ?, ?, ?)", id, kind, list, T0, T0 + 1000);
    s("s1", "member", "lista"); s("s2", "staff", null);
    expect(() => s("s3", "member", null)).toThrow(/CHECK/i);
    expect(() => s("s4", "staff", "lista")).toThrow(/CHECK/i);
    expect(() => s("s5", "member", "nolist")).toThrow(/FOREIGN KEY/i);
  });
});

describe("att_people and att_snapshots hold what a snapshot and a sheet give", () => {
  test("the columns of snapshot version 3 and of an uploaded sheet are all there, with a source column", async () => {
    const { raw } = await makeEnv();
    const cols = rows<{ name: string }>(raw, "PRAGMA table_info(att_people)").map((c) => c.name);
    // snapshot v3 person: emailId, name, unit, capacity, canAttend; sheet row: unit, name, mobile, email
    for (const c of ["email_id", "name", "unit", "unit_key", "capacity", "can_attend", "mobile", "source", "person_key", "snapshot_id", "list_id"]) expect(cols).toContain(c);
    const lcols = rows<{ name: string }>(raw, "PRAGMA table_info(att_lists)").map((c) => c.name);
    for (const c of ["name", "country", "tz_offset_min", "source", "source_list_id", "verify_slug", "erased_at"]) expect(lcols).toContain(c); // snapshot v3 `list` and `listId`
    const scols = rows<{ name: string }>(raw, "PRAGMA table_info(att_snapshots)").map((c) => c.name);
    for (const c of ["snapshot_version", "as_of", "snapshot_fingerprint", "frozen_fingerprint", "frozen_cutoff_at", "source"]) expect(scols).toContain(c);
    expect(scols.concat(lcols)).not.toContain("issued_to"); // the Organizer's e-mail ID is checked on import, never stored here
  });
  test("a snapshot person has no mobile; a sheet person may; versions 1 and 2 have no name", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    await expect(addPerson(raw, "lista", "sa1", { unit: "A-103", email: "c.a@example.com", mobile: "9000000009" })).rejects.toThrow(/CHECK/i);
    await addPerson(raw, "lista", "sa1", { unit: "A-104", email: "d.a@example.com" }); // name ''
    expect(one<{ name: string }>(raw, "SELECT name FROM att_people WHERE email_id = 'd.a@example.com'")!.name).toBe("");
    expect(one<{ mobile: string }>(raw, "SELECT mobile FROM att_people WHERE email_id = 'chet.b@example.com'")!.mobile).toBe("9000000001");
  });
  test("an e-mail ID is stored in lower case, a person key is 64 hex, a unit is not empty", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    await expect(addPerson(raw, "lista", "sa1", { unit: "A-103", email: "Upper.A@example.com" })).rejects.toThrow(/CHECK/i);
    await expect(addPerson(raw, "lista", "sa1", { unit: "", email: "e.a@example.com" })).rejects.toThrow(/CHECK/i);
    expect(() => run(raw, "INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id) VALUES ('lista','sa1','nothex','snapshot','A-9','A9','f.a@example.com')")).toThrow(/CHECK/i);
  });
  test("one person is on a snapshot once, even when the flat is written another way", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    await expect(addPerson(raw, "lista", "sa1", { unit: "A 101", email: "asha.a@example.com" })).rejects.toThrow(/UNIQUE/i); // same unit_key and e-mail
  });
  test("a snapshot row needs its fingerprint; an upload has none; the same file twice is refused", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    expect(() => run(raw, "INSERT INTO att_snapshots (id, list_id, seq, source, people_count, imported_by, imported_at) VALUES ('x', 'lista', 2, 'snapshot', 0, 'p_o', ?)", T0)).toThrow(/CHECK/i);
    expect(() => addSnapshot(raw, "lista", "sa2", "snapshot", 2, HEX("a"))).toThrow(/UNIQUE/i); // sa1 has HEX("a")
    addSnapshot(raw, "lista", "sa2", "snapshot", 2, HEX("c"));
    expect(() => addSnapshot(raw, "lista", "sa3", "upload", 3)).toThrow(/FOREIGN KEY/i); // an upload row under a snapshot list
    expect(() => run(raw, "INSERT INTO att_snapshots (id, list_id, seq, source, snapshot_version, as_of, snapshot_fingerprint, frozen_fingerprint, people_count, imported_by, imported_at) VALUES ('y','listb',2,'upload',3,'2026-12-01',?,?,0,'p_o',?)", HEX("d"), HEX("e"), T0)).toThrow(/CHECK/i);
  });
  test("a newer snapshot leaves the old one's people and marks as they were", async () => {
    const { raw } = await makeEnv(); const k = await twoLists(raw);
    addMark(raw, { session: "sesa", list: "lista", snap: "sa1", person: k.a1, unit: "A-101" });
    addSnapshot(raw, "lista", "sa2", "snapshot", 2, HEX("c"));
    await addPerson(raw, "lista", "sa2", { unit: "A-201", email: "asha.a@example.com", name: "Asha Quillfeather" }); // moved flat: a new key
    expect(count(raw, "SELECT COUNT(*) AS n FROM att_people WHERE snapshot_id = 'sa1'")).toBe(2);
    expect(one<{ unit_at_mark: string }>(raw, "SELECT unit_at_mark FROM att_marks")!.unit_at_mark).toBe("A-101");
    expect(() => run(raw, "UPDATE att_people SET unit = 'Q-1' WHERE snapshot_id = 'sa1'")).toThrow(/frozen/);
    expect(() => run(raw, "DELETE FROM att_people WHERE snapshot_id = 'sa1'")).toThrow();
  });
  test("a list is a snapshot list with a Voter List id, or an upload list without; the link is 16 hex; a Voter List id is used once", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    const ins = (id: string, source: string, sl: string | null, slug: string) => run(raw, "INSERT INTO att_lists (id, name, source, source_list_id, verify_slug, created_by, created_at) VALUES (?, 'Sample Court', ?, ?, ?, 'p_o', ?)", id, source, sl, slug, T0);
    expect(() => ins("l3", "snapshot", null, "0123456789abcdef")).toThrow(/CHECK/i);
    expect(() => ins("l4", "upload", "vl-x", "0123456789abcdef")).toThrow(/CHECK/i);
    expect(() => ins("l5", "upload", null, "0123456789ABCDEF")).toThrow(/CHECK/i);
    expect(() => ins("l6", "upload", null, "0123")).toThrow(/CHECK/i);
    expect(() => ins("l7", "snapshot", "vl-lista", "0123456789abcdef")).toThrow(/UNIQUE/i);
    ins("l8", "upload", null, "0123456789abcdef");
  });
  test("a list never loses its identity or its erase", async () => {
    const { raw } = await makeEnv(); await twoLists(raw);
    expect(() => run(raw, "DELETE FROM att_lists WHERE id = 'listb'")).toThrow(/never deleted/);
    expect(() => run(raw, "UPDATE att_lists SET source = 'upload' WHERE id = 'lista'")).toThrow();
    expect(() => run(raw, "UPDATE att_lists SET verify_slug = '0123456789abcdef' WHERE id = 'lista'")).toThrow(/identity/);
    run(raw, "UPDATE att_lists SET erased_at = 5 WHERE id = 'lista'");
    expect(() => run(raw, "UPDATE att_lists SET erased_at = NULL WHERE id = 'lista'")).toThrow(/stays erased/);
    expect(() => run(raw, "UPDATE att_lists SET erased_at = 6 WHERE id = 'lista'")).toThrow(/stays erased/);
  });
});

describe("keys and the audit table hold no e-mail address", () => {
  test("a rate-limit key with an address is refused; a code is fine", async () => {
    const { raw } = await makeEnv();
    expect(() => run(raw, "INSERT INTO rate_hits (k, ts) VALUES ('otp-email:v@example.com', 1)")).toThrow(/e-mail/);
    run(raw, "INSERT INTO rate_hits (k, ts) VALUES ('otp-email:p_asha00000001', 1)");
  });
  test("the guard view aborts a whole batch with its reason", async () => {
    const { env } = await makeEnv();
    const bad = env.DB.prepare("INSERT INTO guard_assert (ok, why) SELECT 0, ?").bind("someone was first");
    await expect(env.DB.batch([bad])).rejects.toThrow(/guard_failed:someone was first::end/);
  });
});
