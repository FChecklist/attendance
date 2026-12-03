// 0.20.0: Cloudflare Pages deploy readiness. (a) wrangler.toml names every setting the code reads and never sets TEST_MODE,
// (b) the built output has the two pages and the Functions entry, (c) no page links to another product's sign-in except the Townhall console.
import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const text = (p: string) => readFileSync(p, "utf8");
const files = (dir: string, re: RegExp): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p, re) : re.test(f) ? [p] : []; });

/** Every setting name the code reads: env.NAME in src/ and functions/, plus the keys of the Env interface (DB is the binding, waitUntil is injected). */
export const namesRead = (): string[] => {
  const out = new Set<string>();
  for (const f of [...files("src", /\.ts$/), ...files("functions", /\.ts$/)]) for (const m of text(f).matchAll(/\benv\.([A-Za-z_][A-Za-z0-9_]*)/g)) out.add(m[1]!);
  const iface = /export interface Env \{([\s\S]*?)\n\}/.exec(text("src/db.ts"))![1]!;
  for (const m of iface.matchAll(/^\s{2}([A-Z][A-Z0-9_]*)\??:/gm)) out.add(m[1]!);
  for (const n of ["DB", "waitUntil"]) out.delete(n);
  return [...out].sort();
};
/** What wrangler.toml declares: lines "# SECRET: NAME", "# SETTING: NAME", "# NEVER SET: NAME". */
export const declared = (toml: string) => {
  const by = (k: string) => [...toml.matchAll(new RegExp(`^# ${k}: ([A-Z][A-Z0-9_]*)\\b`, "gm"))].map((m) => m[1]!);
  return { secret: by("SECRET"), setting: by("SETTING"), never: by("NEVER SET") };
};
/** Names the code reads that the file does not declare. */
export const missing = (toml: string): string[] => { const d = declared(toml); const all = new Set([...d.secret, ...d.setting, ...d.never]); return namesRead().filter((n) => !all.has(n)); };
/** TEST_MODE assigned anywhere as a live setting (an uncommented line, or listed as a secret/setting). */
export const testModeSet = (toml: string): boolean => { const d = declared(toml); return /^\s*TEST_MODE\s*=/m.test(toml) || d.secret.includes("TEST_MODE") || d.setting.includes("TEST_MODE") || !d.never.includes("TEST_MODE"); };

describe("a. wrangler.toml", () => {
  const toml = text("wrangler.toml");
  test("it names every setting and secret the code reads, and nothing is missing", () => {
    expect(namesRead().length).toBeGreaterThanOrEqual(20);
    expect(namesRead()).toContain("SIGNING_KEY"); expect(namesRead()).toContain("PEPPER"); expect(namesRead()).toContain("TEST_MODE");
    expect(missing(toml)).toEqual([]);
  });
  test("it declares only names the code reads (no stale name)", () => {
    const d = declared(toml); const read = new Set(namesRead());
    for (const n of [...d.secret, ...d.setting, ...d.never]) expect(read.has(n), n).toBe(true);
  });
  test("TEST_MODE is not set in it, and no value of any setting is in it", () => {
    expect(testModeSet(toml)).toBe(false);
    expect(declared(toml).never).toEqual(["TEST_MODE"]);
    expect(toml).not.toMatch(/^\[vars\]/m);
    expect(toml).not.toMatch(/^\s*(SIGNING_KEY|PEPPER|SERVICE_KEY|RESEND_API_KEY|CF_EMAIL_TOKEN|TURNSTILE_SECRET)\s*=/m);
  });
  test("the Pages and D1 settings are there, and the database id is clearly a placeholder", () => {
    expect(toml).toMatch(/^name = "attendance"$/m);
    expect(toml).toMatch(/^pages_build_output_dir = "\.\/dist"/m);
    expect(toml).toMatch(/^compatibility_date = "\d{4}-\d{2}-\d{2}"/m);
    expect(toml).toMatch(/^binding = "DB"/m);
    expect(toml).toMatch(/^database_name = "attendance"/m);
    expect(toml).toMatch(/^database_id = "REPLACE_AT_DEPLOY"/m);
    expect(toml).toMatch(/^preview_database_id = "REPLACE_AT_DEPLOY_PREVIEW"/m);
    expect(text("scripts/build-pages.ts")).toContain('"dist"');
    expect(JSON.parse(text("package.json")).scripts["build:pages"]).toBe("bun scripts/build-pages.ts");
  });
  test("the planted breaks are caught: a missing name and a TEST_MODE line", () => {
    expect(missing(toml.replace(/^# SECRET: PEPPER.*$/m, ""))).toEqual(["PEPPER"]);
    expect(testModeSet(toml + "\nTEST_MODE = \"1\"\n")).toBe(true);
    expect(testModeSet(toml.replace("# NEVER SET: TEST_MODE", "# SETTING: TEST_MODE"))).toBe(true);
  });
  test("docs/DEPLOY.md names every secret and says test mode is off", () => {
    const d = text("docs/DEPLOY.md"); const dd = declared(toml);
    for (const n of dd.secret) expect(d, n).toContain(n);
    expect(d).toContain("wrangler d1 create attendance");
    expect(d).toContain("wrangler d1 migrations apply attendance --remote");
    expect(d).toContain("wrangler pages deploy dist --project-name attendance --branch main");
    expect(d).toContain("attendance.pages.dev");
    expect(d).toMatch(/Test mode must be OFF/);
    expect(d).toContain("/api/me");
  });
});

describe("b. the built output", () => {
  test("bun run build:pages gives dist/ with both pages, the assets, the routes file, and the Functions entry is in place", () => {
    execFileSync("bun", ["scripts/build-pages.ts"], { stdio: "pipe" });
    for (const p of ["dist/attendance/index.html", "dist/attend/index.html", "dist/version.json", "dist/_routes.json", "dist/_redirects", "dist/_headers", "dist/assets/attendance.js", "dist/assets/attend.js"]) expect(existsSync(p), p).toBe(true);
    expect(JSON.parse(text("dist/_routes.json")).include).toContain("/api/*");
    const fn = "functions/api/[[path]].ts";
    expect(existsSync(fn)).toBe(true);
    expect(text(fn)).toMatch(/export const onRequest\b/);
    for (const m of text(fn).matchAll(/from "\.\.\/\.\.\/([^"]+)"/g)) expect(existsSync(m[1] + ".ts"), m[1]).toBe(true);
    expect(JSON.parse(text("dist/version.json")).version).toBe(JSON.parse(text("package.json")).version);
  });
});

/** Every http(s) address in a text, with its host. */
export const urlsIn = (t: string): string[] => t.match(/https?:\/\/[^\s"'`)<>\\]+/g) ?? [];
const hostOf = (u: string) => new URL(u).hostname;
export const CONSOLE = "console.townhall-records.com", HOME = "home.townhall-records.com";
/** Offences: a hoa. address anywhere, or any address in a page that is not the console, the website, or the Turnstile script. */
export const offences = (t: string): string[] => urlsIn(t).filter((u) => /(^|\.)hoa\.townhall-records\.com/i.test(hostOf(u)) || ![CONSOLE, HOME, "challenges.cloudflare.com"].includes(hostOf(u)) && !/^https?:\/\/(www\.)?w3\.org\//.test(u));

describe("c. links to other products", () => {
  const pages = files("public", /\.(html|js|css|svg|json)$/);
  test("there are pages to scan, and none has hoa.townhall-records.com or another sign-in address", () => {
    expect(pages.length).toBeGreaterThanOrEqual(8);
    for (const f of pages) expect(offences(text(f)), f).toEqual([]);
    for (const f of [...pages, "README.md"]) expect(text(f), f).not.toMatch(/hoa\.townhall-records\.com/i);
  });
  test("every address that names the Townhall console or the website is exactly the agreed one (a link is to console., the website to home.)", () => {
    for (const f of pages) for (const u of urlsIn(text(f))) if (/townhall-records/.test(u)) expect([`https://${CONSOLE}/`, `https://${HOME}/`]).toContain(u);
    for (const f of files("public", /\.html$/)) for (const m of text(f).matchAll(/href="(https?:[^"]*)"/g)) expect(m[1]).toMatch(/^https:\/\/(console|home)\.townhall-records\.com\/$/);
  });
  test("the planted breaks are caught", () => {
    expect(offences('<a href="https://hoa.townhall-records.com/login">Sign in</a>')).toHaveLength(1);
    expect(offences('<a href="https://vote.example.com/signin">Sign in</a>')).toHaveLength(1);
    expect(offences('<a href="https://console.townhall-records.com/">Console</a> <a href="https://home.townhall-records.com/">Home</a>')).toEqual([]);
  });
});
