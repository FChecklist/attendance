// A6: sign-in by e-mail code (no passwords), sessions and rate limits. Trimmed from voter-list src/auth.ts; PLAN-AT1 section 4.
// What is different from the source, and why:
//   * ONE address normal form everywhere: every address is passed through `addressOf` (src/person.ts) before it is compared, hashed, stored or mailed, so the code is
//     sent to the normalised address only, and a look-alike (Kelvin sign for k, no-break space ...) is the same person or no person (A5 audit N5; A4 audit rounds 2 to 4).
//   * Staff sign-in is for KNOWN people only: an address that is an ACTIVE member of a list (a person removed from every list is unknown again, even if they once signed in), the standing host seat, on ORGANIZERS, or any address when signup is open
//     (OPEN_SIGNUP, or test mode). An unknown address gets the same answer and no mail. The check is repeated when the code is used, so a person the erase removed cannot come back by a code
//     that was asked for earlier.
//   * Member sign-in (a voter, per list link) is for people on the NEWEST snapshot of that list only (att_people.email_id of the highest att_snapshots.seq). A person a newer file left out gets no code, cannot use one and loses their member session. Nobody else gets a code or a mail, with the same answer, so the list cannot be read through this door.
//   * Rate-limit keys never hold an address (the database refuses it): they hold the private code of the address (HMAC with the PEPPER) and a keyed hash of the IP.
//   * The code is an HMAC of address, purpose, list and code (PEPPER); expires in 10 minutes; 20 wrong tries in total kill it, and one place may use only 4 of them (per code) and 8 an hour per address; one use only. Only WRONG tries are counted, atomically, and a right code gives its counts back.
//   * Code REQUESTS are counted per address AND place (4 an hour, 8 a day there), so one stranger at one place cannot use up the person's REQUESTS (the daily MAIL pools are a separate limit: see mailRoom in src/mail.ts; 503 mail_capped when empty, 429 for a place over its MAIL share, both decided before the address is looked up; the place's share is taken only when a mail is really made and given back when it is not sent). The only limit per address that all places share is a CEILING against mail bombing: 15 codes an hour and 30 a day.
//     Anyone who reaches it from 4 or more places can still make the person wait: that is documented (SECURITY.md), not hidden. A new request never makes a live code stop working: ALL live codes of the address are checked (the ceiling bounds how many there are).
//   * The cookie names are `att` (staff) and `attm` (member): Voter List's `vl` and `vlm` are never read. Sessions are stored as sha256(PEPPER|token), never the token.
//   * Member mail carries list_id. Nothing is written for an erased list (the database refuses it too: migrations/0001_core.sql).
//   * No voter-list parts: no purge of withdrawn voters, no payment, no Hosts invitation mail, no newcomer allowance.
// Nothing here logs. A sign-in code is never written to a log or to the outbox (outside test mode).
import { hmacHex, randomHex, randomInt, sha256Hex, timingSafeEqual } from "./vendor/crypto";
import { commit, pseudonym } from "./audit";
import { uid, type Env } from "./db";
import { HttpError } from "./errors";
import { mailConfigured, mailPools, mailRoom, sendMail } from "./mail";
import { signupOpen, testMode } from "./mode";
import { addressOf } from "./person";

export const OTP_TTL_MS = 10 * 60_000;
export const STAFF_SESSION_MS = 7 * 86_400_000;
export const HOST_SESSION_MS = 12 * 3_600_000;
export const MEMBER_SESSION_MS = 8 * 3_600_000;
export const COOKIE_STAFF = "att";
export const COOKIE_MEMBER = "attm";
const MAX_ATTEMPTS_TOTAL = 10;   // wrong tries allowed against one code, from anywhere (a million codes: 10 guesses is a 1 in 100,000 chance)
const MAX_ATTEMPTS_PER_IP = 4;   // ... of which one place may use only 4 per code, so a stranger at one place cannot burn the person's tries alone
export const MAX_CODES_PER_PLACE_HOUR = 4;     // code requests for one address from one place
export const MAX_CODES_PER_PLACE_DAY = 8;
export const MAX_CODES_PER_ADDRESS_HOUR = 15;  // ceiling over all places, against mail bombing only (so at most 15 live codes at a time)
export const MAX_CODES_PER_ADDRESS_DAY = 30;
const MAX_WRONG_PER_PLACE_ADDRESS = 8;   // wrong tries one place may make against one address in an hour (any code). Per place AND address: no stranger can fill another place's allowance

export interface Session { kind: "staff" | "member"; email: string; listId: string | null }
export interface SignInList { id: string; name: string }

/** Counts a hit against `key`; throws 429 when `limit` hits already fall inside the last `windowMs`. One statement, so two requests at once cannot both slip under the limit. */
export async function rateLimit(env: Env, key: string, limit: number, windowMs: number, now: number, message?: string): Promise<void> {
  const r = await env.DB.prepare("INSERT INTO rate_hits (k, ts) SELECT ?, ? WHERE (SELECT COUNT(*) FROM rate_hits WHERE k = ? AND ts > ?) < ?").bind(key, now, key, now - windowMs, limit).run();
  if (!r.meta?.changes) throw new HttpError(429, message ?? "Too many tries. Please wait a little and try again.", "rate_limited");
}
/** Counts a try BEFORE it is judged (one atomic statement); false when the allowance is used up. A right code gives it back with `refund`, so only wrong tries stay counted. */
async function claim(env: Env, key: string, limit: number, windowMs: number, now: number): Promise<boolean> {
  const r = await env.DB.prepare("INSERT INTO rate_hits (k, ts) SELECT ?, ? WHERE (SELECT COUNT(*) FROM rate_hits WHERE k = ? AND ts > ?) < ?").bind(key, now, key, now - windowMs, limit).run();
  return !!r.meta?.changes;
}
const refund = (env: Env, key: string, now: number) => env.DB.prepare("DELETE FROM rate_hits WHERE rowid = (SELECT rowid FROM rate_hits WHERE k = ? AND ts = ? LIMIT 1)").bind(key, now);
/** A keyed hash of the caller's IP: rate-limit rows hold no IP and no address. */
export const ipKey = async (env: Env, ip: string): Promise<string> => (await hmacHex(env.PEPPER, "ip|" + ip)).slice(0, 16);

/** Old rows nobody needs again. Cheap and run now and then (about 1 sign-in request in 20), so the free database does not fill with dead rows. */
export async function purgeStale(env: Env, now: number): Promise<void> {
  const day = 86_400_000;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM rate_hits WHERE ts < ?").bind(now - day),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now - day),
    env.DB.prepare("DELETE FROM otp_codes WHERE created_at < ?").bind(now - day),
    env.DB.prepare("DELETE FROM mail_outbox WHERE created_at < ?").bind(now - 30 * day),
  ]);
}

const codeHash = (env: Env, email: string, purpose: string, listId: string | null, code: string) => hmacHex(env.PEPPER, `otp|${email}|${purpose}|${listId ?? ""}|${code}`);

/** The Cloudflare Turnstile check (free). Not set up = no check. Set up = no code is sent, and nothing is counted, until it was passed. */
export async function checkTurnstile(env: Env, token: string, ip: string): Promise<void> {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return;
  if (!token) throw new HttpError(400, "Please complete the small safety check first, then ask for the code.", "turnstile");
  let ok = false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { signal: AbortSignal.timeout(10_000), method: "POST", body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }) });
    ok = r.ok && !!((await r.json()) as { success?: boolean }).success;
  } catch { ok = false; }
  if (!ok) throw new HttpError(400, "The safety box did not pass. Please try it once more.", "turnstile");
}

/** The standing host seat (decision D8): the setting PERMANENT_HOST_EMAIL, in the normal form, or null. It has no default in the code. A6 gives it a sign-in with a short session and NO role on any list. */
export const hostSeat = (env: Env): string | null => addressOf(env.PERMANENT_HOST_EMAIL ?? "");
export const isListedOrganizer = (env: Env, email: string): boolean => (env.ORGANIZERS ?? "").split(/[\s,;]+/).map((x) => addressOf(x)).includes(email);

/** May this address start staff sign-in? `email` is in the normal form. */
export async function knownStaff(env: Env, email: string): Promise<boolean> {
  if (email === hostSeat(env) || isListedOrganizer(env, email) || signupOpen(env)) return true;
  return !!(await env.DB.prepare("SELECT 1 AS x FROM memberships WHERE email = ? AND status = 'active' LIMIT 1").bind(email).first());
}
/** Is this address a person of this list in its NEWEST snapshot (highest seq; for an uploaded list that is the current upload)? Older snapshots keep their rows for old sessions and marks, but give no sign-in. `email` is in the normal form. */
export async function onList(env: Env, listId: string, email: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS x FROM att_people WHERE list_id = ? AND email_id = ? AND snapshot_id = (SELECT id FROM att_snapshots WHERE list_id = ? ORDER BY seq DESC LIMIT 1) LIMIT 1").bind(listId, email, listId).first());
}
async function listLive(env: Env, listId: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS x FROM att_lists WHERE id = ? AND erased_at IS NULL").bind(listId).first());
}

const erasedError = () => new HttpError(410, "This list has been closed and its details erased.", "erased");
const isErased = (e: unknown) => /this list was erased/i.test(String((e as Error)?.message ?? e));
const plain = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();   // list names are free text: no line breaks in a mail header

/**
 * Asks for a sign-in code. The answer is the same whether or not the address is known, whether or not a mail was made. `list` is the live list for a member code, null for staff.
 * Throws only for things that tell nothing about the address: a bad address (400), mail not set up (503), a rate limit (429), an erased list (410).
 */
export async function startCode(env: Env, rawEmail: string, purpose: "staff" | "member", list: SignInList | null, ip: string, now: number): Promise<void> {
  const email = addressOf(rawEmail);
  if (!email) throw new HttpError(400, "Please type a proper e-mail ID.", "bad_email");
  if ((purpose === "member") !== (list !== null)) throw new Error("startCode: a member code needs a list, a staff code none");
  if (!testMode(env) && !mailConfigured(env)) throw new HttpError(503, "E-mail is not set up on this server yet.", "mail_not_configured");   // the same for everyone, so it tells nothing
  if (randomInt(20) === 0) { try { await purgeStale(env, now); } catch { /* housekeeping must never turn a sign-in into an error */ } }
  const pid = await pseudonym(env, email);
  const pools = mailPools(env);
  await rateLimit(env, `otp-ip:${await ipKey(env, ip)}`, pools.otpIpHour, 3_600_000, now);
  // per address AND place first, so a place that is over its own limit does not use up the ceiling; the ceiling (all places together) comes last
  const ik = await ipKey(env, ip);
  const tooMany = "Several codes were sent to this e-mail ID already. Please check the inbox (and the spam folder), or try again in an hour.";
  const tooManyToday = "This e-mail ID has had all its codes for today. Please try again tomorrow.";
  await rateLimit(env, `otp-pp:${purpose}:${list?.id ?? ""}:${pid}:${ik}`, MAX_CODES_PER_PLACE_HOUR, 3_600_000, now, tooMany);
  await rateLimit(env, `otp-pp-day:${purpose}:${list?.id ?? ""}:${pid}:${ik}`, MAX_CODES_PER_PLACE_DAY, 86_400_000, now, tooManyToday);
  await rateLimit(env, `otp-p:${purpose}:${pid}`, MAX_CODES_PER_ADDRESS_HOUR, 3_600_000, now, tooMany);
  await rateLimit(env, `otp-p-day:${purpose}:${pid}`, MAX_CODES_PER_ADDRESS_DAY, 86_400_000, now, tooManyToday);
  // B4: the mail pools are decided HERE, before any look at the address, so the answer is the same for a known and an unknown address. (Test mode sends nothing: no pools.)
  const placeKey = `mail-place:${purpose}:${ik}`, placeLimit = purpose === "member" ? pools.placeMembers : pools.placeStaff;
  const placeMsg = "This place has asked for all the sign-in codes it may ask for today. Please try again tomorrow, or from another network.";
  if (!testMode(env)) {
    const room = await mailRoom(env, purpose === "member" ? "otp-member" : "otp-staff", list?.id ?? null, now);
    if (room !== "ok") throw new HttpError(503, "Sign-in codes by e-mail are used up for today. Please try again tomorrow.", "mail_capped");
    // B5: the place's share counts MAILS. Here it is only READ (the same for a known and an unknown address); the slot is taken below, only when a mail is really going to be made.
    const used = (await env.DB.prepare("SELECT COUNT(*) AS n FROM rate_hits WHERE k = ? AND ts > ?").bind(placeKey, now - 86_400_000).first<{ n: number }>())?.n ?? 0;
    if (used >= placeLimit) throw new HttpError(429, placeMsg, "rate_limited");
  }
  const dummy = async () => { await codeHash(env, email, purpose, list?.id ?? null, "000000"); };   // the same small work whether or not a code is made, so the time tells nothing
  if (list && !(await listLive(env, list.id))) throw erasedError();
  const known = list ? await onList(env, list.id, email) : await knownStaff(env, email);
  if (!known) { await dummy(); return; }
  // a mail will be made: take the place's slot now (atomic; a race that lost it is treated like an unknown address: same answer, no mail)
  if (!testMode(env) && !(await claim(env, placeKey, placeLimit, 86_400_000, now))) return;
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  try {
    // earlier live codes stay valid: verifyCode checks ALL live codes of the address (the ceiling above keeps them to 15), so nobody's request can break the real person's code
    await env.DB.prepare("INSERT INTO otp_codes (email, purpose, list_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(email, purpose, list?.id ?? null, await codeHash(env, email, purpose, list?.id ?? null, code), now, now + OTP_TTL_MS).run();
  } catch (e) { if (isErased(e)) throw erasedError(); throw e; }
  const where = list ? plain(list.name) : "Attendance";
  // The mail goes out after the answer (when the host allows it), and a mail that cannot go is not reported: the answer is the same for everyone.
  const send = async () => {
    try {
      await sendMail(env, email, `Code for ${where}: ${code}`,
        `The six-digit code for ${where} is ${code}.\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this message; nothing happens until the code is used.\n\nAttendance`,
        purpose === "member" ? "otp-member" : "otp-staff", list?.id ?? null, now);
    } catch { if (!testMode(env)) { try { await refund(env, placeKey, now).run(); } catch { /* the slot stays used */ } } /* not delivered (capped or failed): the slot goes back; the outbox row says why */ }
  };
  if (env.waitUntil) env.waitUntil(send()); else await send();
}

/** Uses a code. Same wrong-code answer whatever the reason (unknown address, no code, wrong code, expired, used, too many tries). */
export async function verifyCode(env: Env, rawEmail: string, rawCode: string, purpose: "staff" | "member", listId: string | null, ip: string, now: number): Promise<{ token: string; session: Session }> {
  const bad = new HttpError(401, "That code is not right, or it has expired. Please ask for a new one.", "bad_code");
  const email = addressOf(rawEmail);
  const code = String(rawCode ?? "").replace(/\s/g, "");
  const ik = await ipKey(env, ip);
  await rateLimit(env, `verify-ip:${ik}`, mailPools(env).verifyIpHour, 3_600_000, now);
  if (!email) throw bad;
  const pid = await pseudonym(env, email);
  // Only WRONG tries are counted, and per place and address (a stranger at one place cannot use up another place's tries). What is shared by all places is only each code's total of 10 wrong tries.
  // Every try is claimed first (one atomic statement each, so parallel requests cannot all slip under a limit) and a right code gives its claims back.
  const placeKey = `verify-fail:${purpose}:${listId ?? ""}:${pid}:${ik}`;
  if (!(await claim(env, placeKey, MAX_WRONG_PER_PLACE_ADDRESS, 3_600_000, now))) throw bad;   // this place has used its wrong tries for this address
  const live = (await env.DB.prepare("SELECT id, code_hash, attempts FROM otp_codes WHERE email = ? AND purpose = ? AND IFNULL(list_id,'') = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 40")
    .bind(email, purpose, listId ?? "", now).all<{ id: number; code_hash: string; attempts: number }>()).results.filter((r) => r.attempts < MAX_ATTEMPTS_TOTAL);
  if (!live.length) throw bad;
  // this place's try is claimed against EVERY live code (one atomic statement each); a code this place has used its 4 tries on is left out of this try
  const claims = await env.DB.batch(live.map((r) => env.DB.prepare("INSERT INTO rate_hits (k, ts) SELECT ?, ? WHERE (SELECT COUNT(*) FROM rate_hits WHERE k = ? AND ts > ?) < ?")
    .bind(`otp-fail:${r.id}:${ik}`, now, `otp-fail:${r.id}:${ik}`, now - OTP_TTL_MS, MAX_ATTEMPTS_PER_IP))) as Array<{ meta?: { changes?: number } }>;
  const claimed = live.filter((_r, i) => claims[i]?.meta?.changes);
  if (!claimed.length) throw bad;   // this place has used its tries for every live code; others still have theirs
  // one atomic UPDATE per code: a code that already took its last try is not touched (changes = 0), however many requests run at once
  const took = await env.DB.batch(claimed.map((r) => env.DB.prepare("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ?").bind(r.id, MAX_ATTEMPTS_TOTAL))) as Array<{ meta?: { changes?: number } }>;
  const open = claimed.filter((_r, i) => took[i]?.meta?.changes);
  if (!open.length) throw bad;
  if (!/^\d{6}$/.test(code)) throw bad;
  const ch = await codeHash(env, email, purpose, listId, code);
  const hit = open.find((r) => timingSafeEqual(r.code_hash, ch));
  if (!hit) throw bad;
  // a right code: the tries claimed are given back (the code is spent anyway; this place's tries on the other codes are given back too, nobody else's count changes)
  await env.DB.batch([refund(env, placeKey, now), ...claimed.map((r) => refund(env, `otp-fail:${r.id}:${ik}`, now)), ...open.filter((r) => r.id !== hit.id).map((r) => env.DB.prepare("UPDATE otp_codes SET attempts = attempts - 1 WHERE id = ? AND attempts > 0").bind(r.id))]);
  const used = await env.DB.prepare("UPDATE otp_codes SET used_at = ? WHERE id = ? AND used_at IS NULL").bind(now, hit.id).run();
  if (!used.meta?.changes) throw bad;   // a second device raced and lost: one code, one sign-in
  // The person must still be known now (a code asked for before an erase, or before a removal, is worth nothing afterwards).
  if (listId) {
    if (!(await listLive(env, listId))) throw erasedError();
    if (!(await onList(env, listId, email))) throw bad;
  } else if (!(await knownStaff(env, email))) throw bad;
  const token = randomHex(32);
  const ttl = purpose === "member" ? MEMBER_SESSION_MS : email === hostSeat(env) ? HOST_SESSION_MS : STAFF_SESSION_MS;   // the host seat is short
  try {
    if (purpose === "staff") await env.DB.prepare("INSERT OR IGNORE INTO users (id, email, created_at) VALUES (?, ?, ?)").bind(uid("usr"), email, now).run();
    await env.DB.prepare("INSERT INTO sessions (id, kind, email, list_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").bind(await sha256Hex(env.PEPPER + "|" + token), purpose, email, listId, now, now + ttl).run();
  } catch (e) { if (isErased(e)) throw erasedError(); throw e; }
  await auditSession(env, purpose, email, "signed_in", now);
  return { token, session: { kind: purpose, email, listId } };
}

/** Sign-in and sign-out go into the signed log of every list the person works on (staff): who came in, by private code only. A voter's sign-in is not logged. */
async function auditSession(env: Env, kind: "staff" | "member", email: string, what: "signed_in" | "signed_out", now: number): Promise<void> {
  if (kind === "member") return;
  try {
    const pid = await pseudonym(env, email);
    const ms = await env.DB.prepare("SELECT list_id, role FROM memberships WHERE email = ? AND status = 'active' ORDER BY created_at DESC LIMIT 25").bind(email).all<{ list_id: string; role: string }>();
    for (const m of ms.results) await commit(env, m.list_id, [], `staff.${what}`, { pid, role: m.role }, {}, now);
  } catch { /* the sign-in itself stands; the log line is best effort because a sign-in must not fail on a busy chain */ }
}

export async function sessionFrom(env: Env, token: string | null, now: number): Promise<Session | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const r = await env.DB.prepare("SELECT kind, email, list_id, expires_at FROM sessions WHERE id = ?").bind(await sha256Hex(env.PEPPER + "|" + token)).first<{ kind: "staff" | "member"; email: string; list_id: string | null; expires_at: number }>();
  if (!r || r.expires_at <= now) return null;
  // A session is only as good as the person's standing now: a member a newer snapshot left out (or an erased list), and a staff person removed from every list, are signed out.
  if (r.kind === "member") { if (!r.list_id || !(await listLive(env, r.list_id)) || !(await onList(env, r.list_id, r.email))) return null; }
  else if (!(await knownStaff(env, r.email))) return null;
  return { kind: r.kind, email: r.email, listId: r.list_id };
}
export async function endSession(env: Env, token: string | null, now: number = Date.now()): Promise<void> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return;
  const id = await sha256Hex(env.PEPPER + "|" + token);
  const r = await env.DB.prepare("SELECT kind, email FROM sessions WHERE id = ?").bind(id).first<{ kind: "staff" | "member"; email: string }>();
  await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
  if (r) await auditSession(env, r.kind, r.email, "signed_out", now);
}
