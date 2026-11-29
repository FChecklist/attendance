// A12: the outbound contract. What other products (Meetings, Elections, Results) read from Attendance. PLAN-AT1 section 2b and decision D7. docs/OUTBOUND.md says what each reads.
//   1. the public counts view (src/router.ts, GET /api/v/:slug/attendance[/:aid]) and its cache rule (`publicCacheHeaders` below);
//   2. a SIGNED COUNTS FILE (`countsFile`): the same numbers as the public view, signed with this product's own key (SIGNING_KEY, the key of its audit chain, with its own domain
//      line so a counts signature can never be read as an audit signature). A reader checks it with a key it PINNED (src/verify-counts.ts). The file holds no key: a key inside a file is never trusted;
//   3. the public key (`publicKeyInfo`), so a reader can pin it;
//   4. "is this person present" (`servicePresent`), for the one reader that cannot work from counts alone (Elections, a paper ballot): POST only, a service key, a rate limit, yes or no.
// None of this sends mail. Nothing here holds a name, a flat, a title, a place or an address.
import { commit, pseudonym } from "./audit";
import { claim, ipKey, rateLimit, refund } from "./auth";
import { presentInSession, sessionFacts, type ListRow } from "./attendance";
import type { Env } from "./db";
import { HttpError } from "./errors";
import { addressOf } from "./person";
import { canonical } from "./vendor/canonical";
import { fromB64url, publicKeyFromPrivate, sha256Hex, signMessage, timingSafeEqual } from "./vendor/crypto";
import { unitKey } from "./vendor/text";

export const COUNTS_FORMAT = "attendance-counts/1";
/** The first line of what is signed. Never the line of an audit entry (`attendance/sig/v1`, src/vendor/log.ts). */
export const COUNTS_DOMAIN = "attendance/counts-file/v1\n";
export const SERVICE_KEY_MIN = 32;
export const PRESENT_PER_HOUR = 600;      // calls from one place, any key
export const BAD_KEY_PER_HOUR = 10;       // wrong or missing keys from one place; the 11th is refused unread
const HOUR = 3_600_000;

// ------------------------------------------------------------------------------------------------------------------ cache rule of the public view
/**
 * The public counts answer is the same for everyone except that a voter on the list, signed in for this link, also gets the title and the place. So: an answer with that text is
 * for that voter only, and a request that carries ANY cookie is answered "private, no-store" (it may be a voter's); only a request with no cookie at all may be cached, for 30 seconds,
 * and that answer holds no title and no place. `Vary: Cookie` is said as well. (A cache that ignores Vary can then at worst give a voter the no-text answer, never the reverse.)
 */
export const PUBLIC_CACHE = { "cache-control": "public, max-age=30" };
export const BY_COOKIE = { vary: "Cookie" };
export const carriesCookie = (req: Request): boolean => (req.headers.get("cookie") ?? "").trim() !== "";
export const publicCacheHeaders = (req: Request, personal: boolean): Record<string, string> =>
  personal || carriesCookie(req) ? { "cache-control": "private, no-store", ...BY_COOKIE } : { ...PUBLIC_CACHE, ...BY_COOKIE };

// ------------------------------------------------------------------------------------------------------------------ the public key and the signed counts file
const unavailable = () => new HttpError(503, "Signing is not available on this server.", "signing_unavailable");

/** This product's public key (raw Ed25519, base64url) and its short id. */
export async function publicKeyInfo(env: Env): Promise<{ algorithm: "Ed25519"; publicKey: string; keyId: string }> {
  try {
    const publicKey = await publicKeyFromPrivate(env.SIGNING_KEY);
    return { algorithm: "Ed25519", publicKey, keyId: (await sha256Hex(fromB64url(publicKey))).slice(0, 16) };
  } catch { throw unavailable(); }
}

export interface CountsBody {
  format: typeof COUNTS_FORMAT; listSlug: string; sessionId: string; issuedAt: number; startsAt: string; startsAtMs: number;
  mode: "in_person" | "online" | "offline"; status: "open" | "closed"; closedAt: number | null; counts: { eligible: number; present: number };
}
export interface CountsFile { body: CountsBody; signature: { alg: "Ed25519"; sig: string } }
export const countsMessage = (body: CountsBody): string => COUNTS_DOMAIN + canonical(body);

/** The signed counts file of one session of a live list. Public: it says what the public counts view says (and `startsAtMs`), so it needs no sign-in. `now` is when it was made (the reader decides how old is too old). */
export async function countsFile(env: Env, list: ListRow, listSlug: string, sessionId: string, now: number): Promise<CountsFile> {
  const f = await sessionFacts(env, list, sessionId);
  const body: CountsBody = { format: COUNTS_FORMAT, listSlug, sessionId: f.id, issuedAt: now, startsAt: f.startsAt, startsAtMs: f.startsAtMs, mode: f.mode, status: f.status, closedAt: f.closedAt, counts: { eligible: f.counts.eligible, present: f.counts.present } };
  let sig: string;
  try { sig = await signMessage(env.SIGNING_KEY, countsMessage(body)); } catch { throw unavailable(); }
  return { body, signature: { alg: "Ed25519", sig } };
}

// ------------------------------------------------------------------------------------------------------------------ "is this person present"
/** The service key is on only when it is set and long enough: a short key is a mistake, and the route then does not exist. */
export const serviceKeyOn = (env: Env): boolean => typeof env.SERVICE_KEY === "string" && env.SERVICE_KEY.length >= SERVICE_KEY_MIN;

/** True when the Authorization header is `Bearer <the key>`. Both sides are hashed first, so the compare is over equal lengths and takes the same time for any wrong key. */
async function keyMatches(env: Env, header: string | null): Promise<boolean> {
  const given = /^Bearer (\S{1,512})$/.exec(header ?? "")?.[1] ?? "";
  const [a, b] = await Promise.all([sha256Hex(given), sha256Hex(env.SERVICE_KEY!)]);
  return timingSafeEqual(a, b) && given.length > 0;
}

export interface PresentInput { listSlug?: unknown; sessionId?: unknown; unit?: unknown; email?: unknown }
const SLUG = /^[0-9a-f]{16}$/, SESSION = /^att_[0-9a-f]{18}$/;
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);

/**
 * "Is this person marked present in this session?" Answer: `{ present: true | false }` and nothing else. A person who is not on the list and a person on the list with no mark get the
 * same answer. The route does not list anybody and takes one person at a time. Every call that gets past the key is written to the signed log as a private code of the asked person
 * (never an address, a name or a flat), and the answer is given only after the line is written.
 * Order: route off (404) -> place limit (429) -> key (401, wrong tries counted BEFORE they are judged, a right key gives its count back) -> body (400) -> list (404, 410) -> session (404) -> answer.
 */
export async function servicePresent(env: Env, ctx: { ip: string; now: number; authorization: string | null; listBySlug: (slug: string) => Promise<ListRow | null>; body: () => Promise<Record<string, unknown>> }): Promise<{ present: boolean }> {
  if (!serviceKeyOn(env)) throw new HttpError(404, "Not found.", "not_found");
  const place = await ipKey(env, ctx.ip);
  await rateLimit(env, `svc:${place}`, PRESENT_PER_HOUR, HOUR, ctx.now, "Too many requests from this place. Please wait a little and try again.");
  const badKey = `svc-bad:${place}`;
  if (!(await claim(env, badKey, BAD_KEY_PER_HOUR, HOUR, ctx.now))) throw new HttpError(429, "Too many wrong keys from this place. Please wait a little and try again.", "rate_limited");
  if (!(await keyMatches(env, ctx.authorization))) throw new HttpError(401, "The service key is missing or wrong.", "service_key");
  await refund(env, badKey, ctx.now).run();   // only wrong keys stay counted
  const b = (await ctx.body()) as PresentInput;
  const slug = text(b.listSlug, 16), sid = text(b.sessionId, 40), unit = text(b.unit, 200), mail = text(b.email, 600);
  if (!slug || !SLUG.test(slug) || !sid || !SESSION.test(sid) || unit === null || mail === null) throw new HttpError(400, "The request could not be read.", "bad_request");
  const list = await ctx.listBySlug(slug);
  if (!list) throw new HttpError(404, "Not found.", "not_found");
  if (list.erased_at !== null) throw new HttpError(410, "This list has been closed and its details erased.", "erased");
  const who = addressOf(mail), key = unitKey(unit);
  const present = who && key ? await presentInSession(env, list, sid, key, who) : await presentInSession(env, list, sid, "", "");   // a bad address or flat: the same one query, never a match
  if (present === null) throw new HttpError(404, "Not found.", "not_found");
  const asked = await pseudonym(env, `present|${who ?? ""}|${key}`);
  try { await commit(env, list.id, [], "attendance.present_checked", { system: true }, { session: sid, asked, present }, ctx.now); }
  catch (e) { if (/this list was erased/i.test(String((e as Error)?.message ?? e))) throw new HttpError(410, "This list has been closed and its details erased.", "erased"); throw e; }
  return { present };
}
