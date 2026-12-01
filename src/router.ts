// A6: the HTTP router. One function, handle(request, env, now), for the Pages Function, a dev server and the tests. It mounts the sign-in routes, the member and staff routes
// of this slice, the team routes, the A5 snapshot import, (A7) the attendance routes: sessions, marks, the sheet, a voter's own rows and the public counts, and (A8) the blank template and the
// upload of a sheet that makes a list. (The pages of A9 are in public/; the audit pages come in a later slice.) Trimmed from voter-list src/handler.ts.
//
// Rules kept from the source: a write (anything but GET and HEAD) needs the header `x-att: 1` (a form on another site cannot set it) and, when the browser sends an Origin, the same host (CSRF);
// every answer is `no-store` with the usual security headers; cookies are HttpOnly, SameSite=Strict and Secure (test mode alone drops Secure, and test mode is refused on https: src/mode.ts).
// The cookie names are `att` (staff) and `attm` (member); Voter List's cookies are never read. A body that is not an HttpError ends as a plain 500 with no detail, and the log says nothing but a fixed line.
import { closeSession, createSession, listSessions, listWindow, markByTeam, markSelf, myRows, openSession, publicSession, sessionCount, publicSessions, setListWindow, setSessionWindow, sheetCsv, staffCtx, type ListRow, type StaffCtx } from "./attendance";
import { pseudonym } from "./audit";
import { checkTurnstile, COOKIE_MEMBER, COOKIE_STAFF, endSession, MEMBER_SESSION_MS, rateLimit, sessionFrom, startCode, STAFF_SESSION_MS, verifyCode, type Session } from "./auth";
import type { Env } from "./db";
import { HttpError } from "./errors";
import { COUNTRY_TZ } from "./error-messages";
import { FROM_SNAPSHOT_PATH, fromSnapshotRoute } from "./intake";
import { countsFile, publicCacheHeaders, publicKeyInfo, servicePresent } from "./outbound";
import { testMode } from "./mode";
import { myRosters, ROSTER_MAX_BODY, uploadRoster, type RosterInput } from "./roster";
import { buildTemplateXlsx, TEMPLATE_CSV } from "./template";
import { inviteCoOrganizer, listTeam, myLists, removeCoOrganizer } from "./team";

const MAX_BODY = 100_000;
export const CSRF_HEADER = "x-att";
const SEC_HEADERS = { "x-content-type-options": "nosniff", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "cross-origin-resource-policy": "same-origin" };

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...SEC_HEADERS, ...headers } });

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of (req.headers.get("cookie") ?? "").split(/;\s*/)) { const i = p.indexOf("="); if (i > 0) out[p.slice(0, i)] = p.slice(i + 1); }
  return out;
}
const setCookie = (env: Env, name: string, value: string, maxAgeSec: number) => `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${testMode(env) ? "" : "; Secure"}`;

type Params = Record<string, string>;
/** `body(max)`: the JSON body, read at most `max` bytes (default MAX_BODY, 100 kB; only the roster upload asks for more). */
interface Req { req: Request; env: Env; now: number; url: URL; params: Params; ip: string; body: (max?: number) => Promise<Record<string, unknown>> }
type Handler = (r: Req) => Promise<Response>;
const routes: Array<{ method: string; re: RegExp; keys: string[]; h: Handler }> = [];
function route(method: string, path: string, h: Handler) {
  const keys: string[] = [];
  const re = new RegExp("^" + path.replace(/\./g, "\\.").replace(/:([a-z]+)/gi, (_m, k: string) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  routes.push({ method, re, keys, h });
}
/** For tests: every route the router answers. */
export const routeTable = () => routes.map((x) => ({ method: x.method, re: x.re }));

/** The body as text, read at most `max` bytes: a declared size over the limit is refused unread, and a body that is longer than it says (or has no size) is cut off at the limit, never read to the end. null = too large. */
async function readLimited(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? 0); if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    total += value.byteLength; if (total > max) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(total); let at = 0; for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}

const str = (v: unknown, max = 500): string => (typeof v === "string" ? v.slice(0, max) : "");
const SENT = { ok: true, message: "If that e-mail ID can be reached, a six-digit code is on its way." };   // the same words for every address

async function staffSession(r: Req): Promise<Session> {
  const s = await sessionFrom(r.env, cookies(r.req)[COOKIE_STAFF] ?? null, r.now);
  if (!s || s.kind !== "staff") throw new HttpError(401, "Please sign in.", "signed_out");
  return s;
}
const listBySlug = async (r: Req): Promise<ListRow> => {
  const slug = r.params.slug!;
  const l = /^[0-9a-f]{16}$/.test(slug) ? await r.env.DB.prepare("SELECT id, name, tz_offset_min, erased_at FROM att_lists WHERE verify_slug = ?").bind(slug).first<ListRow>() : null;
  if (!l) throw new HttpError(404, "This link is not valid.", "not_found");
  return l;
};
const listOrNull = (env: Env, slug: string): Promise<ListRow | null> => (/^[0-9a-f]{16}$/.test(slug) ? env.DB.prepare("SELECT id, name, tz_offset_min, erased_at FROM att_lists WHERE verify_slug = ?").bind(slug).first<ListRow>() : Promise.resolve(null));
const liveSlug = async (r: Req): Promise<ListRow> => { const l = await listBySlug(r); if (l.erased_at !== null) throw new HttpError(410, "This list has been closed and its details erased.", "erased"); return l; };

// ------------------------------------------------------------------------------------------------------------------ open routes
route("GET", "/api/health", async () => json({ ok: true, service: "attendance" }));
route("GET", "/api/config", async (r) => json({ turnstileSiteKey: r.env.TURNSTILE_SECRET && r.env.TURNSTILE_SITE_KEY ? r.env.TURNSTILE_SITE_KEY : "" }));

// ------------------------------------------------------------------------------------------------------------------ staff sign-in (Organizer, co-organizers)
route("POST", "/api/auth/start", async (r) => { const b = await r.body(); await checkTurnstile(r.env, str(b.turnstileToken, 4096), r.ip); await startCode(r.env, str(b.email, 600), "staff", null, r.ip, r.now); return json(SENT); });
route("POST", "/api/auth/verify", async (r) => {
  const b = await r.body(); const { token, session } = await verifyCode(r.env, str(b.email, 600), str(b.code, 12), "staff", null, r.ip, r.now);
  return json({ ok: true, email: session.email }, 200, { "set-cookie": setCookie(r.env, COOKIE_STAFF, token, STAFF_SESSION_MS / 1000) });
});
route("POST", "/api/auth/logout", async (r) => { await endSession(r.env, cookies(r.req)[COOKIE_STAFF] ?? null, r.now); return json({ ok: true }, 200, { "set-cookie": setCookie(r.env, COOKIE_STAFF, "", 0) }); });
route("GET", "/api/me", async (r) => { const s = await staffSession(r); return json({ email: s.email, ...(await myLists(r.env, s.email)) }); });

// ------------------------------------------------------------------------------------------------------------------ member sign-in (a voter, on one list's link)
route("POST", "/api/v/:slug/start", async (r) => {
  const l = await liveSlug(r); const b = await r.body();
  await checkTurnstile(r.env, str(b.turnstileToken, 4096), r.ip);
  await startCode(r.env, str(b.email, 600), "member", { id: l.id, name: l.name }, r.ip, r.now);
  return json(SENT);   // the same words whether or not the e-mail ID is on the list
});
route("POST", "/api/v/:slug/verify", async (r) => {
  const l = await liveSlug(r); const b = await r.body();
  const { token, session } = await verifyCode(r.env, str(b.email, 600), str(b.code, 12), "member", l.id, r.ip, r.now);
  return json({ ok: true, email: session.email }, 200, { "set-cookie": setCookie(r.env, COOKIE_MEMBER, token, MEMBER_SESSION_MS / 1000) });
});
route("POST", "/api/v/:slug/logout", async (r) => { await endSession(r.env, cookies(r.req)[COOKIE_MEMBER] ?? null, r.now); return json({ ok: true }, 200, { "set-cookie": setCookie(r.env, COOKIE_MEMBER, "", 0) }); });
route("GET", "/api/v/:slug/me", async (r) => {
  const l = await liveSlug(r); const s = await sessionFrom(r.env, cookies(r.req)[COOKIE_MEMBER] ?? null, r.now);
  if (!s || s.kind !== "member" || s.listId !== l.id) throw new HttpError(401, "Please sign in with the code sent to the e-mail ID.", "signed_out");
  return json({ email: s.email, list: { name: l.name } });   // a member's own rows: GET /api/v/:slug/attend/me (A7)
});

// ------------------------------------------------------------------------------------------------------------------ staff: lists and taking in a snapshot file (A5)
// `countries`: the names the upload form offers (A9; the same list src/roster.ts accepts).
route("GET", "/api/attendance/lists", async (r) => { const s = await staffSession(r); return json({ email: s.email, ...(await myLists(r.env, s.email)), countries: Object.keys(COUNTRY_TZ) }); });
route("POST", FROM_SNAPSHOT_PATH, async (r) => {
  const s = await staffSession(r);
  await rateLimit(r.env, `import-p:${await pseudonym(r.env, s.email)}`, 20, 3_600_000, r.now, "Too many files in the last hour. Please wait a little and try again.");   // N5 of the A5 audit
  const res = await fromSnapshotRoute(r.env, r.req, s.email, r.now);
  const h = new Headers(res.headers); for (const [k, v] of Object.entries(SEC_HEADERS)) if (!h.has(k)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
});

// ------------------------------------------------------------------------------------------------------------------ team (the Organizer only; decision D4)
route("GET", "/api/lists/:sid/team", async (r) => { const s = await staffSession(r); return json(await listTeam(r.env, r.params.sid!, s.email)); });
route("POST", "/api/lists/:sid/team", async (r) => { const s = await staffSession(r); const b = await r.body(); const x = await inviteCoOrganizer(r.env, r.now, r.params.sid!, s.email, b.email); return json(x, x.changed ? 201 : 200); });
route("DELETE", "/api/lists/:sid/team/:email", async (r) => {
  const s = await staffSession(r);
  const who = (() => { try { return decodeURIComponent(r.params.email!); } catch { throw new HttpError(400, "That e-mail ID could not be read.", "bad_email"); } })();
  return json(await removeCoOrganizer(r.env, r.now, r.params.sid!, s.email, who));
});

// ------------------------------------------------------------------------------------------------------------------ attendance (A7)
// A staff route: an erased list is 410 for everyone, a person not on the list's team 404, the role decides the rest (src/attendance.ts `need`).
const staffAny = async (r: Req): Promise<StaffCtx> => staffCtx(r.env, r.now, (await staffSession(r)).email, r.params.sid!);
/** The member signed in for THIS list's link (cookie `attm`), or null. The list itself decides whether they are on it. */
const memberOf = async (r: Req, l: ListRow): Promise<Session | null> => { const s = await sessionFrom(r.env, cookies(r.req)[COOKIE_MEMBER] ?? null, r.now); return s && s.kind === "member" && s.listId === l.id ? s : null; };
const memberOnly = async (r: Req, l: ListRow): Promise<Session> => { const s = await memberOf(r, l); if (!s) throw new HttpError(401, "Please sign in with the code sent to the e-mail ID.", "signed_out"); return s; };
const csv = (body: string, type: string, filename: string) => new Response(body, { headers: { "content-type": type, "content-disposition": `attachment; filename="${filename.replace(/[^\w.\-]/g, "_")}"`, "content-security-policy": "sandbox; default-src 'none'", ...SEC_HEADERS } });
// The public answer is the same for everyone except that a voter on the list, signed in for this link, also gets the title and place (A12, src/outbound.ts `publicCacheHeaders`): an answer with that text is
// never cached, a request that carries any cookie is answered "private, no-store", and only a request with no cookie at all may be cached for 30 seconds. Every other answer is no-store (above).
route("GET", "/api/v/:slug/attendance", async (r) => { const l = await liveSlug(r); const x = await publicSessions(r.env, l, (await memberOf(r, l))?.email ?? null); return json(x.body, 200, publicCacheHeaders(r.req, x.personal)); });
route("GET", "/api/v/:slug/attendance/:aid", async (r) => { const l = await liveSlug(r); const x = await publicSession(r.env, l, r.params.aid!, (await memberOf(r, l))?.email ?? null); return json(x.body, 200, publicCacheHeaders(r.req, x.personal)); });
// A12: the signed counts file (public, the same numbers as the view above, no title and no place) and the public key to pin for it.
route("GET", "/api/v/:slug/attendance/:aid/counts.json", async (r) => { const l = await liveSlug(r); return json(await countsFile(r.env, l, r.params.slug!, r.params.aid!, r.now), 200, publicCacheHeaders(r.req, false)); });
route("GET", "/api/public-key", async (r) => json(await publicKeyInfo(r.env), 200, { "cache-control": "public, max-age=300" }));
// A12: "is this person present" for a trusted product. POST only; a service key (SERVICE_KEY); 404 when the key is not set. See src/outbound.ts.
route("POST", "/api/service/present", async (r) => json(await servicePresent(r.env, {
  ip: r.ip, now: r.now, authorization: r.req.headers.get("authorization"), body: () => r.body(2_000),
  listBySlug: (slug) => listOrNull(r.env, slug),
})));
// `listSource` (A9): "upload" or "snapshot", so the voter page can say that an uploaded list is not verified by a Voter List. Only a signed-in member of this list gets it.
route("GET", "/api/v/:slug/attend/me", async (r) => {
  const l = await liveSlug(r); const m = await memberOnly(r, l); const rows = await myRows(r.env, l, m.email);
  const src = await r.env.DB.prepare("SELECT source FROM att_lists WHERE id = ?").bind(l.id).first<{ source: string }>();
  return json({ ...rows, listSource: src?.source === "upload" ? "upload" : "snapshot" });
});
route("POST", "/api/v/:slug/attendance/:aid/here", async (r) => {
  const l = await liveSlug(r); const b = await r.body(); const s = await memberOnly(r, l);
  return json(await markSelf(r.env, r.now, l, s.email, r.params.aid!, b.voterId));
});
route("POST", "/api/lists/:sid/attendance/sessions", async (r) => json(await createSession(await staffAny(r), await r.body()), 201));
route("GET", "/api/lists/:sid/attendance/sessions", async (r) => json(await listSessions(await staffAny(r))));
route("GET", "/api/lists/:sid/attendance/sessions/:aid", async (r) => json(await openSession(await staffAny(r), r.params.aid!, (r.url.searchParams.get("find") ?? "").slice(0, 60), Number(r.url.searchParams.get("offset") ?? 0))));
// 0.19.0: the count-only read the page polls (counts and status of one session, nothing personal). Same sign-in, role and list checks as the detail route above; the same private no-store answer; no rate limit, like its neighbours.
route("GET", "/api/lists/:sid/attendance/sessions/:aid/count", async (r) => json(await sessionCount(await staffAny(r), r.params.aid!)));
// AT-4: the self-mark window as a setting. The list's value (GET shows it to the team, POST is the Organizer's) and one open session's value (Organizer).
route("GET", "/api/lists/:sid/attendance/window", async (r) => json(await listWindow(await staffAny(r))));
route("POST", "/api/lists/:sid/attendance/window", async (r) => { const c = await staffAny(r); return json(await setListWindow(c, await r.body())); });
route("POST", "/api/lists/:sid/attendance/sessions/:aid/window", async (r) => { const c = await staffAny(r); return json(await setSessionWindow(c, r.params.aid!, await r.body())); });
route("GET", "/api/lists/:sid/attendance/sessions/:aid/sheet.csv", async (r) => { const x = await sheetCsv(await staffAny(r), r.params.aid!); return csv(x.body, x.type, x.filename); });
route("POST", "/api/lists/:sid/attendance/sessions/:aid/mark", async (r) => { const c = await staffAny(r); const b = await r.body(); return json(await markByTeam(c, r.params.aid!, b.voterId)); });
route("POST", "/api/lists/:sid/attendance/sessions/:aid/close", async (r) => { const c = await staffAny(r); await r.body(); return json(await closeSession(c, r.params.aid!)); });

// ------------------------------------------------------------------------------------------------------------------ upload lists (A8)
// The blank sheet is public (it holds no data). The upload needs a staff session (a voter's cookie is not one), the CSRF header and Origin like every write (handle), and then the rules of
// src/roster.ts (a listed Organizer, or signup open; 20 an hour; size and rows before parsing). This route alone may carry a body up to ROSTER_MAX_BODY (an 8 MB workbook as base64).
const file = (body: Uint8Array | string, type: string, filename: string) => new Response(body as BodyInit, { headers: { "content-type": type, "content-disposition": `attachment; filename="${filename}"`, ...SEC_HEADERS } });
route("GET", "/api/attendance/template.xlsx", async () => file(buildTemplateXlsx(300), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "attendance-list-template.xlsx"));
route("GET", "/api/attendance/template.csv", async () => file(TEMPLATE_CSV, "text/csv; charset=utf-8", "attendance-list-template.csv"));
route("POST", "/api/attendance/rosters", async (r) => { const s = await staffSession(r); const x = await uploadRoster(r.env, r.now, s.email, (await r.body(ROSTER_MAX_BODY)) as RosterInput); return json(x, x.dryRun ? 200 : 201); });
route("GET", "/api/attendance/rosters", async (r) => json(await myRosters(r.env, (await staffSession(r)).email)));

// ------------------------------------------------------------------------------------------------------------------ the entry point
export async function handle(req: Request, env0: Env, now: number = Date.now()): Promise<Response> {
  const url = new URL(req.url);
  // TEST_MODE never counts on https (a real deployment is always https); src/mode.ts refuses it where real secrets are set.
  const env: Env = url.protocol === "https:" && env0.TEST_MODE !== undefined ? (({ TEST_MODE: _t, ...rest }) => rest)(env0) : env0;
  try {
    if (!url.pathname.startsWith("/api/")) return json({ error: "Not found.", code: "not_found" }, 404);
    const method = req.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      if (req.headers.get(CSRF_HEADER) !== "1") throw new HttpError(403, "This request was not made by the Attendance page.", "csrf");
      const origin = req.headers.get("origin"); if (origin && (() => { try { return new URL(origin).host !== url.host; } catch { return true; } })()) throw new HttpError(403, "This request came from another site.", "csrf");
    }
    for (const rt of routes) {
      if (rt.method !== method && !(method === "HEAD" && rt.method === "GET")) continue;
      const m = rt.re.exec(url.pathname); if (!m) continue;
      const params: Params = {}; rt.keys.forEach((k, i) => { params[k] = m[i + 1]!; });
      let cached: Record<string, unknown> | null = null;
      const body = async (max = MAX_BODY) => {
        if (cached) return cached;
        const text = await readLimited(req, max); if (text === null) throw new HttpError(413, "That is too large.", "too_large");
        if (!text.trim()) return (cached = {});
        try { const j = JSON.parse(text); if (!j || typeof j !== "object" || Array.isArray(j)) throw 0; return (cached = j as Record<string, unknown>); } catch { throw new HttpError(400, "The request could not be read.", "bad_json"); }
      };
      return await rt.h({ req, env, now, url, params, ip: req.headers.get("cf-connecting-ip") ?? "local", body });
    }
    throw new HttpError(404, "Not found.", "not_found");
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status);
    console.error("attendance: unexpected error");   // a fixed line: nothing from the request, the database or the error goes into a log
    return json({ error: "Something went wrong on our side. Nothing was lost; please try again in a moment.", code: "server_error" }, 500);
  }
}
