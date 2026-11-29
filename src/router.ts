// A6: the HTTP router. One function, handle(request, env, now), for the Pages Function, a dev server and the tests. It mounts the sign-in routes, the member and staff routes
// of this slice, the team routes and the A5 snapshot import. (Sessions, marks and the audit pages come in A7 and later.) Trimmed from voter-list src/handler.ts.
//
// Rules kept from the source: a write (anything but GET and HEAD) needs the header `x-att: 1` (a form on another site cannot set it) and, when the browser sends an Origin, the same host (CSRF);
// every answer is `no-store` with the usual security headers; cookies are HttpOnly, SameSite=Strict and Secure (test mode alone drops Secure, and test mode is refused on https: src/mode.ts).
// The cookie names are `att` (staff) and `attm` (member); Voter List's cookies are never read. A body that is not an HttpError ends as a plain 500 with no detail, and the log says nothing but a fixed line.
import { pseudonym } from "./audit";
import { checkTurnstile, COOKIE_MEMBER, COOKIE_STAFF, endSession, MEMBER_SESSION_MS, rateLimit, sessionFrom, startCode, STAFF_SESSION_MS, verifyCode, type Session } from "./auth";
import type { Env } from "./db";
import { HttpError } from "./errors";
import { FROM_SNAPSHOT_PATH, fromSnapshotRoute } from "./intake";
import { testMode } from "./mode";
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
interface Req { req: Request; env: Env; now: number; url: URL; params: Params; ip: string; body: () => Promise<Record<string, unknown>> }
type Handler = (r: Req) => Promise<Response>;
const routes: Array<{ method: string; re: RegExp; keys: string[]; h: Handler }> = [];
function route(method: string, path: string, h: Handler) {
  const keys: string[] = [];
  const re = new RegExp("^" + path.replace(/\./g, "\\.").replace(/:([a-z]+)/gi, (_m, k: string) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  routes.push({ method, re, keys, h });
}
/** For tests: every route the router answers. */
export const routeTable = () => routes.map((x) => ({ method: x.method, re: x.re }));

const str = (v: unknown, max = 500): string => (typeof v === "string" ? v.slice(0, max) : "");
const SENT = { ok: true, message: "If that e-mail ID can be reached, a six-digit code is on its way." };   // the same words for every address

async function staffSession(r: Req): Promise<Session> {
  const s = await sessionFrom(r.env, cookies(r.req)[COOKIE_STAFF] ?? null, r.now);
  if (!s || s.kind !== "staff") throw new HttpError(401, "Please sign in.", "signed_out");
  return s;
}
interface ListRow { id: string; name: string; erased_at: number | null }
const listBySlug = async (r: Req): Promise<ListRow> => {
  const slug = r.params.slug!;
  const l = /^[0-9a-f]{16}$/.test(slug) ? await r.env.DB.prepare("SELECT id, name, erased_at FROM att_lists WHERE verify_slug = ?").bind(slug).first<ListRow>() : null;
  if (!l) throw new HttpError(404, "This link is not valid.", "not_found");
  return l;
};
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
  return json({ email: s.email, list: { name: l.name } });   // a member's own rows come with the sessions (A7)
});

// ------------------------------------------------------------------------------------------------------------------ staff: lists and taking in a snapshot file (A5)
route("GET", "/api/attendance/lists", async (r) => json(await myLists(r.env, (await staffSession(r)).email)));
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
      const body = async () => {
        if (cached) return cached;
        const len = Number(req.headers.get("content-length") ?? 0); if (len > MAX_BODY) throw new HttpError(413, "That is too large.", "too_large");
        const text = await req.text(); if (text.length > MAX_BODY) throw new HttpError(413, "That is too large.", "too_large");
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
