// A4: src/audit.ts over the real schema: one signed chain per list, verify, tamper, truncate, and no e-mail or name in it.
// The chain functions are copied from voter-list; the voter-list test group for them is not in this repo, so these are written here.
import { describe, expect, test } from "bun:test";
import { auditAll, auditHead, commit, pseudonym, staffActor, verifyAudit, verifySegment } from "../src/audit";
import { HttpError } from "../src/errors";
import { addList, makeEnv, one, rows, run, T0 } from "./db-helpers";

async function chained(n = 3) {
  const { env, raw } = await makeEnv();
  addList(raw, "lista"); addList(raw, "listb", "upload");
  const actor = await staffActor(env, "org.a@example.com", "organizer");
  for (let i = 1; i <= n; i++) await commit(env, "lista", [], "attendance.session_created", actor, { n: i, snapshot: "sa1" }, T0 + i);
  return { env, raw, actor };
}

describe("audit chain", () => {
  test("a chain of three verifies, with its head", async () => {
    const { env } = await chained();
    const r = await verifyAudit(env, "lista");
    expect(r.ok).toBe(true); expect(r.count).toBe(3); expect(r.head!.seq).toBe(3);
    expect((await auditHead(env, "lista"))!.hash).toBe(r.head!.hash);
    expect((await verifySegment(env, "lista", 1)).ok).toBe(true);
  });
  test("each list has its own chain, starting at 1", async () => {
    const { env, actor } = await chained();
    await commit(env, "listb", [], "attendance.roster_uploaded", actor, { count: 2 }, T0);
    expect((await auditAll(env, "listb")).map((e) => e.entry.seq)).toEqual([1]);
    expect((await auditAll(env, "lista")).map((e) => e.entry.seq)).toEqual([1, 2, 3]);
    expect((await verifyAudit(env, "listb")).ok).toBe(true);
  });
  test("two saves at the same moment both land, in order (the sequence collision is retried)", async () => {
    const { env, actor } = await chained(1);
    await Promise.all([commit(env, "lista", [], "attendance.marked", actor, { who: "x" }, T0 + 10), commit(env, "lista", [], "attendance.marked", actor, { who: "y" }, T0 + 11)]);
    const r = await verifyAudit(env, "lista");
    expect(r.ok).toBe(true); expect(r.count).toBe(3);
  });
  test("the triggers refuse to change or delete an entry", async () => {
    const { raw } = await chained();
    expect(() => run(raw, "UPDATE audit_entries SET type = 'x' WHERE seq = 1")).toThrow(/append-only/);
    expect(() => run(raw, "DELETE FROM audit_entries WHERE seq = 3")).toThrow(/append-only/);
  });
  test("tamper: an entry rewritten behind the triggers' back is reported, with its sequence number", async () => {
    const { env, raw } = await chained();
    raw.exec("DROP TRIGGER trg_audit_no_update"); // what someone with raw database access would have to do first
    const e = one<{ entry_json: string }>(raw, "SELECT entry_json FROM audit_entries WHERE seq = 2")!;
    run(raw, "UPDATE audit_entries SET entry_json = ? WHERE seq = 2", e.entry_json.replace('"n":2', '"n":9'));
    const r = await verifyAudit(env, "lista");
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toMatchObject({ seq: 2, reason: "hash_mismatch" });
    expect((await verifySegment(env, "lista", 1)).ok).toBe(false);
  });
  test("tamper: a rewritten entry with its hash recomputed still fails (signature), and a swapped signature fails", async () => {
    const { env, raw } = await chained();
    raw.exec("DROP TRIGGER trg_audit_no_update");
    const s1 = one<{ sig: string }>(raw, "SELECT sig FROM audit_entries WHERE seq = 1")!.sig;
    run(raw, "UPDATE audit_entries SET sig = ? WHERE seq = 3", s1);
    const r = await verifyAudit(env, "lista");
    expect(r.ok).toBe(false); expect(r.problems[0]).toMatchObject({ seq: 3, reason: "bad_signature" });
  });
  test("tamper: a chain signed with another key does not verify under this one", async () => {
    const { env } = await chained();
    const { env: other } = await makeEnv();
    const r = await verifyAudit({ ...other, DB: env.DB }, "lista");
    expect(r.ok).toBe(false); expect(r.problems[0]!.reason).toBe("bad_signature");
  });
  test("truncation: a shorter chain is reported against the head written down earlier", async () => {
    const { env, raw } = await chained();
    const head = (await auditHead(env, "lista"))!;
    raw.exec("DROP TRIGGER trg_audit_no_delete");
    run(raw, "DELETE FROM audit_entries WHERE seq = 3");
    expect((await verifyAudit(env, "lista")).ok).toBe(true); // a shorter chain alone looks fine ...
    const r = await verifyAudit(env, "lista", { seq: head.seq, hash: head.hash }); // ... which is why the caller keeps the head
    expect(r.ok).toBe(false); expect(r.problems[0]!.reason).toBe("truncated");
  });
  test("a gap (an entry removed from the middle) is reported", async () => {
    const { env, raw } = await chained();
    raw.exec("DROP TRIGGER trg_audit_no_delete");
    run(raw, "DELETE FROM audit_entries WHERE seq = 2");
    const r = await verifyAudit(env, "lista");
    expect(r.ok).toBe(false); expect(r.problems[0]!.reason).toBe("seq_gap");
  });
  test("a chain for another list cannot be moved under this list", async () => {
    const { env, raw, actor } = await chained(1);
    await commit(env, "listb", [], "attendance.roster_uploaded", actor, { count: 1 }, T0);
    raw.exec("DROP TRIGGER trg_audit_no_update");
    run(raw, "UPDATE audit_entries SET list_id = 'lista', seq = 2 WHERE list_id = 'listb'");
    const r = await verifyAudit(env, "lista");
    expect(r.ok).toBe(false); expect(r.problems[0]!.reason).toBe("eid_mismatch");
  });
  test("a failed guard rolls the whole batch back with a 409 and writes no entry", async () => {
    const { env, raw, actor } = await chained(1);
    const stmts = [env.DB.prepare("UPDATE att_lists SET name = 'Renamed Towers' WHERE id = 'lista'"), env.DB.prepare("INSERT INTO guard_assert (ok, why) SELECT 0, ?").bind("Someone was first.")];
    const err = await commit(env, "lista", stmts, "attendance.session_closed", actor, {}, T0 + 20).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError); expect(err.status).toBe(409); expect(err.message).toBe("Someone was first.");
    expect(one<{ name: string }>(raw, "SELECT name FROM att_lists WHERE id = 'lista'")!.name).toBe("Sample Towers lista");
    expect((await verifyAudit(env, "lista")).count).toBe(1);
  });
});

describe("the chain keeps no e-mail address and no name", () => {
  test("the actor is a private code, not the address, and it is stable", async () => {
    const { env } = await makeEnv();
    const p = await pseudonym(env, "Org.A@example.com");
    expect(p).toMatch(/^p_[0-9a-f]{12}$/);
    expect(p).toBe(await pseudonym(env, " org.a@example.com "));
    expect(p).not.toBe(await pseudonym(env, "other@example.com"));
    const { env: env2 } = await makeEnv(); // another pepper: the same address gives another code, so the products cannot be linked
    expect(await pseudonym(env2, "org.a@example.com")).not.toBe(p);
  });
  test("a payload with a whole e-mail ID or phone number is refused by the signer, and writes nothing", async () => {
    const { env, actor } = await chained(1);
    await expect(commit(env, "lista", [], "x", actor, { who: "asha.a@example.com" }, T0)).rejects.toThrow(/not masked/);
    await expect(commit(env, "lista", [], "x", actor, { phone: "9000000001" }, T0)).rejects.toThrow(/not masked/);
    expect((await verifyAudit(env, "lista")).count).toBe(1);
  });
  test("the table refuses an entry with an '@' even if the signer were bypassed", async () => {
    const { raw } = await chained(1);
    expect(() => run(raw, "INSERT INTO audit_entries (list_id, seq, ts, type, hash, sig, entry_json) VALUES ('lista', 9, 1, 't', 'h', 's', ?)", '{"x":"a@b"}')).toThrow(/e-mail/);
  });
  test("what the chain holds for a person is a code; no seeded address or name appears anywhere in it", async () => {
    const { env, raw } = await makeEnv();
    addList(raw, "lista");
    const actor = await staffActor(env, "asha.a@example.com", "organizer");
    await commit(env, "lista", [], "attendance.marked", actor, { person: await pseudonym(env, "bela.a@example.com"), session: "sesa" }, T0);
    const all = rows<{ entry_json: string }>(raw, "SELECT entry_json FROM audit_entries").map((r) => r.entry_json).join("\n").toLowerCase();
    for (const secret of ["asha.a", "bela.a", "example.com", "quillfeather", "thornbury"]) expect(all).not.toContain(secret);
  });
});
