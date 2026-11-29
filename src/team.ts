// A6: who works on a list. Two roles (PLAN-AT1 section 4): `organizer` (made by the snapshot import, src/intake.ts) and `co-organizer` (up to MAX_CO_ORGANIZERS, invited by the Organizer, decision D4).
// Trimmed from voter-list src/lists.ts (inviteHost, removeHost, listTeam). Differences: no invitation MAIL (the plan drops it: Attendance sends mail to a typed address nowhere), no
// permanent host seat in the table, no hand-over of the Organizer (not built in this slice). Every address goes through `addressOf` first; every change is ONE batch with a signed audit line
// that holds private codes only (never an address).
import { commit, guardChanged, guardExists, pseudonym, staffActor } from "./audit";
import type { Env } from "./db";
import { HttpError } from "./errors";
import { addressOf } from "./person";

export const MAX_CO_ORGANIZERS = 10;
export type Role = "organizer" | "co-organizer";
export interface TeamMember { email: string; role: Role }

const notFound = () => new HttpError(404, "Not found.", "not_found");
const erased = () => new HttpError(410, "This list has been closed and its details erased.", "erased");
const isErased = (e: unknown) => /this list was erased/i.test(String((e as Error)?.message ?? e));

export async function roleOf(env: Env, listId: string, email: string): Promise<Role | null> {
  const r = await env.DB.prepare("SELECT role FROM memberships WHERE list_id = ? AND email = ? AND status = 'active'").bind(listId, email).first<{ role: Role }>();
  return r?.role ?? null;
}

/** The lists this person works on (not erased lists), with the link a voter signs in at. */
export async function myLists(env: Env, email: string): Promise<{ lists: Array<{ id: string; name: string; role: Role; verifySlug: string; source: string }> }> {
  const rs = await env.DB.prepare("SELECT l.id, l.name, m.role, l.verify_slug, l.source FROM memberships m JOIN att_lists l ON l.id = m.list_id WHERE m.email = ? AND m.status = 'active' AND l.erased_at IS NULL ORDER BY l.created_at DESC LIMIT 100")
    .bind(email).all<{ id: string; name: string; role: Role; verify_slug: string; source: string }>();
  return { lists: rs.results.map((r) => ({ id: r.id, name: r.name, role: r.role, verifySlug: r.verify_slug, source: r.source })) };
}

/** Only the Organizer sees or changes the team. A person who is not on the list's team gets 404 (the list's existence is not confirmed); a co-organizer gets 403. */
async function asOrganizer(env: Env, listId: string, email: string): Promise<void> {
  const role = await roleOf(env, listId, email);
  if (!role) throw notFound();
  if (role !== "organizer") throw new HttpError(403, "Only the Organizer of this list can do that.", "forbidden");
}

export async function listTeam(env: Env, listId: string, actor: string): Promise<{ team: TeamMember[]; max: number }> {
  await asOrganizer(env, listId, actor);
  const rs = await env.DB.prepare("SELECT email, role FROM memberships WHERE list_id = ? AND status = 'active' ORDER BY role = 'organizer' DESC, created_at").bind(listId).all<TeamMember>();
  return { team: rs.results, max: MAX_CO_ORGANIZERS };
}

export async function inviteCoOrganizer(env: Env, now: number, listId: string, actor: string, rawEmail: unknown): Promise<{ ok: true; changed: boolean; team: TeamMember[]; max: number }> {
  await asOrganizer(env, listId, actor);
  const who = addressOf(rawEmail);
  if (!who) throw new HttpError(400, "Please type a proper e-mail ID.", "bad_email");
  if (who === actor) throw new HttpError(400, "You are the Organizer of this list already.", "bad_email");
  const existing = await roleOf(env, listId, who);
  if (existing === "organizer") throw new HttpError(409, "That person is the Organizer of this list.", "conflict");
  if (existing === "co-organizer") return { ok: true, changed: false, ...(await listTeam(env, listId, actor)) };
  const code = await pseudonym(env, actor);
  const stmts = [
    guardExists(env, "Only the Organizer of this list can do that.", "SELECT 1 FROM memberships WHERE list_id = ? AND email = ? AND role = 'organizer' AND status = 'active'", listId, actor),
    // a person removed earlier comes back as co-organizer; a row that is the Organizer's changes nothing (and the guard below says so). At most MAX_CO_ORGANIZERS are active.
    env.DB.prepare("INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) SELECT ?, ?, 'co-organizer', 'active', ?, ? WHERE (SELECT COUNT(*) FROM memberships WHERE list_id = ? AND role = 'co-organizer' AND status = 'active') < ? "
      + "ON CONFLICT (list_id, email) DO UPDATE SET status = 'active', invited_by = excluded.invited_by, created_at = excluded.created_at WHERE memberships.role = 'co-organizer'")
      .bind(listId, who, code, now, listId, MAX_CO_ORGANIZERS),
    guardChanged(env, `A list can have at most ${MAX_CO_ORGANIZERS} co-organizers, and the Organizer cannot be one.`),
  ];
  try { await commit(env, listId, stmts, "team.co_organizer_invited", await staffActor(env, actor, "organizer"), { invitee: await pseudonym(env, who) }, now); }
  catch (e) { if (isErased(e)) throw erased(); throw e; }
  return { ok: true, changed: true, ...(await listTeam(env, listId, actor)) };
}

export async function removeCoOrganizer(env: Env, now: number, listId: string, actor: string, rawEmail: unknown): Promise<{ ok: true; team: TeamMember[]; max: number }> {
  await asOrganizer(env, listId, actor);
  const who = addressOf(rawEmail);
  if (!who) throw new HttpError(400, "That e-mail ID could not be read.", "bad_email");
  const stmts = [
    guardExists(env, "Only the Organizer of this list can do that.", "SELECT 1 FROM memberships WHERE list_id = ? AND email = ? AND role = 'organizer' AND status = 'active'", listId, actor),
    env.DB.prepare("UPDATE memberships SET status = 'removed' WHERE list_id = ? AND email = ? AND role = 'co-organizer' AND status = 'active'").bind(listId, who),
    guardChanged(env, "That person is not a co-organizer of this list."),
    // their sign-in sessions stay valid for other lists; this list checks the team on every request
  ];
  try { await commit(env, listId, stmts, "team.co_organizer_removed", await staffActor(env, actor, "organizer"), { removed: await pseudonym(env, who) }, now); }
  catch (e) { if (isErased(e)) throw erased(); throw e; }
  return { ok: true, ...(await listTeam(env, listId, actor)) };
}
