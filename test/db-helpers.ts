// A4 test helpers: a fresh in-memory database built from the REAL migrations (src/db-sqlite.ts), and small seed functions.
// Everything here is made up: names are invented, addresses end in @example.com, keys are generated per run.
import type { Database } from "bun:sqlite";
import { makeD1 } from "../src/db-sqlite";
import type { Env } from "../src/db";
import { personKey } from "../src/person";
import { generateSigningKey, randomHex } from "../src/vendor/crypto";

export const T0 = Date.UTC(2026, 11, 5, 12, 0);
export const HEX = (c: string) => c.repeat(64);

export async function makeEnv(): Promise<{ env: Env; raw: Database }> {
  const { db, raw } = makeD1();
  const key = await generateSigningKey();
  return { env: { DB: db, SIGNING_KEY: key.privateKeyPkcs8, PEPPER: randomHex(32) }, raw };
}

export const run = (raw: Database, sql: string, ...v: unknown[]) => raw.query(sql).run(...(v as never[]));
export const rows = <T = Record<string, unknown>>(raw: Database, sql: string, ...v: unknown[]) => raw.query(sql).all(...(v as never[])) as T[];
export const one = <T = Record<string, unknown>>(raw: Database, sql: string, ...v: unknown[]) => (raw.query(sql).get(...(v as never[])) as T | null) ?? null;

const slugOf = (id: string) => (id.replace(/[^0-9a-f]/g, "a") + "0123456789abcdef").slice(0, 16);

export function addList(raw: Database, id: string, source: "snapshot" | "upload" = "snapshot", extra: { name?: string; slug?: string } = {}) {
  run(raw, "INSERT INTO att_lists (id, name, country, tz_offset_min, source, source_list_id, verify_slug, created_by, created_at) VALUES (?, ?, 'India', 330, ?, ?, ?, 'p_org000000001', ?)",
    id, extra.name ?? "Sample Towers " + id, source, source === "snapshot" ? "vl-" + id : null, extra.slug ?? slugOf(id), T0);
}
export function addSnapshot(raw: Database, listId: string, id: string, source: "snapshot" | "upload" = "snapshot", seq = 1, fp = HEX("a")) {
  if (source === "snapshot") run(raw, "INSERT INTO att_snapshots (id, list_id, seq, source, snapshot_version, as_of, snapshot_fingerprint, frozen_fingerprint, frozen_cutoff_at, people_count, imported_by, imported_at) VALUES (?, ?, ?, 'snapshot', 3, '2026-12-01', ?, ?, ?, 0, 'p_org000000001', ?)", id, listId, seq, fp, HEX("b"), T0, T0);
  else run(raw, "INSERT INTO att_snapshots (id, list_id, seq, source, people_count, imported_by, imported_at) VALUES (?, ?, ?, 'upload', 0, 'p_org000000001', ?)", id, listId, seq, T0);
}
export async function addPerson(raw: Database, listId: string, snapId: string, p: { unit: string; email: string; name?: string; mobile?: string; source?: "snapshot" | "upload"; canAttend?: number }): Promise<string> {
  const key = await personKey(p.unit, p.email);
  run(raw, "INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, name, capacity, mobile, can_attend) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Owner', ?, ?)",
    listId, snapId, key, p.source ?? "snapshot", p.unit, p.unit.toUpperCase().replace(/[\s-]/g, ""), p.email, p.name ?? "", p.mobile ?? "", p.canAttend ?? 1);
  return key;
}
export function addSession(raw: Database, listId: string, snapId: string, id: string, title = "Annual general meeting", place = "Club house") {
  run(raw, "INSERT INTO att_sessions (id, list_id, snapshot_id, title, starts_at, place, mode, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 'in_person', 'p_org000000001', ?)", id, listId, snapId, title, T0, place, T0);
}
export function addMark(raw: Database, m: { session: string; list: string; snap: string; person: string; unit: string | null; method?: "email" | "organizer"; by?: string }) {
  run(raw, "INSERT INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    m.session, m.list, m.snap, m.person, m.method ?? "organizer", m.by ?? "p_staff0000001", T0, m.unit);
}

/** Two lists with a snapshot each, two people on each, one session each. Names and addresses are made up. */
export async function twoLists(raw: Database) {
  addList(raw, "lista", "snapshot"); addSnapshot(raw, "lista", "sa1");
  addList(raw, "listb", "upload"); addSnapshot(raw, "listb", "sb1", "upload");
  const a1 = await addPerson(raw, "lista", "sa1", { unit: "A-101", email: "asha.a@example.com", name: "Asha Quillfeather" });
  const a2 = await addPerson(raw, "lista", "sa1", { unit: "A-102", email: "bela.a@example.com", name: "Bela Thornbury" });
  const b1 = await addPerson(raw, "listb", "sb1", { unit: "B-201", email: "chet.b@example.com", name: "Chet Marlowe", mobile: "9000000001", source: "upload" });
  const b2 = await addPerson(raw, "listb", "sb1", { unit: "B-202", email: "dina.b@example.com", name: "Dina Ashcombe", mobile: "9000000002", source: "upload" });
  addSession(raw, "lista", "sa1", "sesa"); addSession(raw, "listb", "sb1", "sesb");
  return { a1, a2, b1, b2 };
}
