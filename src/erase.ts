// The Organizer erase of one list (decision D6): the statements that remove everything personal about the list, in the order the schema needs.
// The caller runs them with `commit(env, listId, eraseListStatements(...), "attendance.list_erased", actor, { ... }, now)`, so the
// erase and its signed audit line happen in one batch, and a second erase of the same list fails the guard (409) with nothing changed.
//
// How this works despite the append-only triggers (migrations/0001_core.sql): marks, people, snapshots and sessions may be deleted only
// when att_lists.erased_at is set; the first statement sets it, so the deletes after it in the same batch are allowed. The list row stays
// as a tombstone (its link answers "erased"; its `created_by` private code, its `name` (free text, may hold a person's name) and `country` are blanked; id, source,
// source_list_id, verify_slug, tz_offset_min, created_at and erased_at stay, and no later UPDATE of the row is allowed), and the audit trail stays: it holds only private
// codes, counts, fingerprints and ids, never an e-mail ID or a name.
//
// Addresses are compared for equality: the schema (CHECKs) forces every address column into one normal form (no ASCII upper case, no padding). It cannot check
// non-ASCII letters: see the note in migrations/0001_core.sql.
// Removed: marks, sessions, people (e-mail IDs, names, mobiles), snapshots, the list's staff (memberships), the list's member sign-ins
// (sessions, otp_codes), the list's mails (and any mail without list_id addressed to one of its people, unless that person is active staff of another list), and the sign-in account (users row, staff sessions, staff codes, staff mails) of each staff
// member of this list who is staff of no other active list.
// Not removed, by design: the signed audit trail (pseudonymous, not anonymous: a private code is an HMAC of the e-mail ID with the PEPPER, so
// someone who holds the pepper and a guess can test it); and the account of a person who still works on another list.
import { guardChanged } from "./audit";
import type { D1Stmt, Env } from "./db";

export function eraseListStatements(env: Env, listId: string, now: number): D1Stmt[] {
  const del = (table: string) => env.DB.prepare(`DELETE FROM ${table} WHERE list_id = ?`).bind(listId);
  // staff of this list who work on no other active list: their account goes with the list. Must run before `memberships` is emptied.
  const leaving = "SELECT m.email FROM memberships m WHERE m.list_id = ? AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.email = m.email AND o.list_id <> m.list_id AND o.status = 'active')";
  return [
    env.DB.prepare("UPDATE att_lists SET erased_at = ?, created_by = '', name = 'Erased list', country = '' WHERE id = ? AND erased_at IS NULL").bind(now, listId),
    guardChanged(env, "This list was already erased, or does not exist."),
    env.DB.prepare(`DELETE FROM sessions WHERE kind = 'staff' AND email IN (${leaving})`).bind(listId),
    env.DB.prepare(`DELETE FROM otp_codes WHERE purpose = 'staff' AND email IN (${leaving})`).bind(listId),
    env.DB.prepare(`DELETE FROM mail_outbox WHERE list_id IS NULL AND to_addr IN (SELECT l.email FROM (${leaving}) l)`).bind(listId),
    // a mail without list_id to a person of this list (a sign-in code the schema could not force to carry list_id): must run before att_people is emptied.
    // Kept when the person is active staff of another list: that mail may be their sign-in mail there (their account is kept by the rule above).
    env.DB.prepare("DELETE FROM mail_outbox WHERE list_id IS NULL AND to_addr IN (SELECT email_id FROM att_people WHERE list_id = ?) AND to_addr NOT IN (SELECT email FROM memberships WHERE list_id <> ? AND status = 'active')").bind(listId, listId),
    env.DB.prepare(`DELETE FROM users WHERE email IN (${leaving})`).bind(listId),
    del("att_marks"),
    del("att_sessions"),
    del("att_people"),
    del("att_snapshots"),
    del("memberships"),
    del("sessions"),
    del("otp_codes"),
    del("mail_outbox"),
  ];
}
