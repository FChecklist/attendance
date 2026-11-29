// Local development server: the real API router on a local SQLite file, static files from public/. TEST_MODE only. Never deploy this.
//   bun scripts/gen-dev-vars.ts && bun dev.ts   (then open http://localhost:8787/attendance/ )   Codes that would be e-mailed appear at /dev/code?to=<e-mail ID>
// To try a Voter List file, add SNAPSHOT_PUBLIC_KEY=<the list's public key> to .dev.vars by hand.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { makeD1 } from "./src/db-sqlite";
import { handle } from "./src/router";
import type { Env } from "./src/db";

const vars: Record<string, string> = {};
if (existsSync(".dev.vars")) for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) { const m = /^([A-Z_]+)=(.*)$/.exec(l); if (m) vars[m[1]!] = m[2]!; }
if (!vars.SIGNING_KEY || !vars.PEPPER) { console.error("No .dev.vars yet. Run:  bun scripts/gen-dev-vars.ts"); process.exit(1); }
const file = process.env.ATT_DB ?? ".local/attendance.sqlite";
mkdirSync(dirname(file), { recursive: true });
const { db, raw } = makeD1(file);
const env: Env = { DB: db, SIGNING_KEY: vars.SIGNING_KEY, PEPPER: vars.PEPPER, TEST_MODE: "1", ...(vars.SNAPSHOT_PUBLIC_KEY ? { SNAPSHOT_PUBLIC_KEY: vars.SNAPSHOT_PUBLIC_KEY } : {}) };
const port = Number(process.env.PORT ?? 8787);
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };

Bun.serve({
  port, hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/dev/code") { // dev only: the latest sign-in code that would have been e-mailed
      const to = (url.searchParams.get("to") ?? "").toLowerCase();
      const r = raw.query("SELECT body FROM mail_outbox WHERE to_addr = ? AND kind LIKE 'otp-%' ORDER BY id DESC").get(to) as { body: string } | null;
      return Response.json({ code: r ? /\b(\d{6})\b/.exec(r.body)?.[1] ?? null : null });
    }
    if (url.pathname.startsWith("/api/")) return handle(req, env);
    let p = url.pathname;
    if (p === "/") p = "/attendance/";
    if (/^\/attend\/[0-9a-f]{16}\/?$/.test(p)) p = "/attend/index.html";
    if (p.endsWith("/")) p += "index.html";
    const full = normalize(join("public", p));
    if (!full.startsWith("public" + sep) || !existsSync(full)) return new Response("Not found", { status: 404 });
    return new Response(readFileSync(full), { headers: { "content-type": TYPES[extname(full)] ?? "application/octet-stream", "cache-control": "no-store" } });
  },
});
console.log(`Attendance (TEST_MODE) on http://localhost:${port}/attendance/  database: ${file}`);
