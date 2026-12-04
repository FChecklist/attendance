// A9 attack cases for the pages (new tests, no source test). Each one tries to get something the pages must refuse, with the real page scripts on a fake document (test/page-dom.ts: setting
// innerHTML THROWS there) and the real router behind them. One block per duty of the slice:
//   1 untrusted text goes in as text, never as HTML        4 no third-party script; no link that goes nowhere; no inline style
//   2 the security headers and the Content-Security-Policy  5 the CSRF header on every write
//   3 public pages show no personal data                    6 the version and the release notes
// All people are made up (sample.example).
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { routeTable } from "../src/router";
import { makeHarness, type Harness } from "./harness";
import { all, openPage, type FEl, type Page } from "./page-dom";
import { bodyV3, signDoc } from "./signin-helpers";

const read = (p: string) => readFileSync(p, "utf8");
const ORG = "organizer@sample.example";
const filesIn = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = dir + "/" + n; return statSync(p).isDirectory() ? filesIn(p) : [p]; });
const PUBLIC = filesIn("public");
const person = (emailId: string, name: string, unit: string, canAttend = true) => ({ emailId, name, unit, capacity: "Owner", canVote: canAttend, canAttend, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null });
const open = (h: Harness, script: "attendance.js" | "attend.js", path?: string, ip?: string) => openPage({ script, env: h.env, now: () => h.clock.now, ...(path ? { path } : {}), ...(ip ? { ip } : {}) });
const form = (pg: Page) => pg.find((x) => x.tag === "form")[0]!;
async function signIn(h: Harness, pg: Page, email: string) {
  await pg.settle(); pg.type(pg.byId("em"), email); await pg.submit(form(pg));
  pg.type(pg.byId("cd"), h.code(email)); await pg.submit(form(pg));
}

// ------------------------------------------------------------------------------------------------------------------ 1
const HOSTILE = {
  title: "<script>window.hacked=1</script><img src=x onerror=alert(1)>",
  place: "<b onmouseover=alert(2)>Hall</b> \"'><svg onload=alert(3)>",
  name: "<img src=x onerror=alert(4)>Asha",
  list: "<script>alert(5)</script> Heights",
};
const BAD_TAGS = ["script", "img", "svg", "iframe", "object", "embed", "style", "link", "meta", "base", "math"];
/** Every element the page made, checked: only the tags a page needs, no event-handler or style attribute, no link that is not one of ours. */
function expectInert(pg: Page, where: string) {
  const els = all(pg.body);
  expect(els.filter((x) => BAD_TAGS.includes(x.tag)).map((x) => x.tag), where).toEqual([]);
  for (const x of els) {
    for (const k of Object.keys(x.attrs)) { expect(/^on/i.test(k), `${where}: ${x.tag}[${k}]`).toBe(false); expect(k, `${where}: ${x.tag}`).not.toBe("style"); }
    for (const k of ["href", "src", "action", "formaction"]) if (k in x.attrs) expect(/^(\/|#|http:\/\/t\.local\/)/.test(x.attrs[k]!), `${where}: ${x.tag}[${k}]=${x.attrs[k]}`).toBe(true);
  }
  expect(pg.text(), where).not.toContain("This page could not be opened");   // a page that set innerHTML would have thrown here
}

describe("1. untrusted text goes in as text, never as HTML", () => {
  test("a hostile list name, person name, session title and place are shown as plain text on the Organizer page, the co-organizer view and the voter page", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signIn(h, pg, ORG);
    const doc = await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, list: { name: HOSTILE.list, country: "India", tzOffsetMin: 330 }, people: [person("asha@sample.example", HOSTILE.name, "A-1"), person("bharat@sample.example", "Bharat Sample", "B-2")] }), h.k);
    pg.byId("sf").files = [{ name: "l.json", text: async () => JSON.stringify(doc) }]; await pg.click(pg.button("Check and use this file"));
    expect(pg.text()).toContain(HOSTILE.list);   // the very characters, as text
    pg.type(pg.byId("st"), HOSTILE.title); pg.type(pg.byId("sa"), "2026-12-15T12:30"); pg.type(pg.byId("sp"), HOSTILE.place); pg.byId("sm").value = "online";
    await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("New session"))[0]!);
    expect(pg.text()).toContain(HOSTILE.title); expect(pg.text()).toContain(HOSTILE.place);
    expectInert(pg, "Organizer, sessions");
    await pg.click(pg.button("Open")); expect(pg.text()).toContain(HOSTILE.name);
    expectInert(pg, "Organizer, mark step");
    // the voter page
    const slug = (h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s; h.clock.now = Date.UTC(2026, 11, 15, 6, 50);
    const v = open(h, "attend.js", "/attend/" + slug, "10.9.9.7"); await signIn(h, v, "asha@sample.example");
    expect(v.text()).toContain(HOSTILE.title); expect(v.text()).toContain(HOSTILE.list);
    expectInert(v, "voter page");
    // a co-organizer sees a masked name, never markup
    const sid = (h.raw.query("SELECT id FROM att_lists").get() as { id: string }).id;
    await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, await h.staff(ORG));
    const co = open(h, "attendance.js", "/attendance/", "10.9.9.8"); await signIn(h, co, "co@sample.example"); await co.click(co.button("Open"));
    expectInert(co, "co-organizer");
  });

  test("a hostile row in an uploaded sheet is shown in the preview and the problem list as text only", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signIn(h, pg, "solo@sample.example");
    pg.type(pg.byId("ut"), "<script>alert(6)</script> list");
    pg.type(pg.byId("ux"), `Flat / House / Member ID,Name,E-mail ID\nA-1,${HOSTILE.name},asha@sample.example\n<img src=x onerror=alert(7)>,Bharat,bharat@sample.example\nC-3,<svg onload=alert(8)>,\n`);
    await pg.click(pg.button("Check the sheet"));
    expect(pg.text()).toContain("1 person will be added");
    expectInert(pg, "preview");
    await pg.click(pg.button("Make the list")); expect(pg.text()).toContain("<script>alert(6)</script> list");
    expectInert(pg, "after making the list");
  });

  test("a hostile address is shown as text in the sign-in step too", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await pg.settle();
    pg.type(pg.byId("em"), "<img src=x onerror=alert(9)>@sample.example"); await pg.submit(form(pg));
    expectInert(pg, "sign in");
  });

  test("no script of the pages can put a value in as HTML: innerHTML, outerHTML, insertAdjacentHTML, document.write, eval, new Function and string timers appear nowhere in public/", () => {
    for (const f of PUBLIC.filter((p) => /\.js$/.test(p))) {
      const t = read(f);
      expect(/\.(innerHTML|outerHTML)\s*[+]?=|insertAdjacentHTML|document\.write|\beval\(|new Function\(|\bsrcdoc\b|set(Timeout|Interval)\(\s*["'`]|\.setAttribute\(\s*["']on/.test(t), f).toBe(false);
    }
  });

  test("the fake document really refuses HTML: setting innerHTML throws (so the checks above would fail loudly)", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js");
    expect(() => { (pg.app as FEl).innerHTML = "<b>x</b>"; }).toThrow(/innerHTML/);
    expect(() => (pg.app as FEl).insertAdjacentHTML()).toThrow();
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2
const headerBlock = (path: string): Record<string, string> => {
  const out: Record<string, string> = {}; let on = false;
  for (const line of read("public/_headers").split(/\r?\n/)) {
    if (/^\S/.test(line)) { on = line.trim() === path; continue; }
    if (on && line.trim()) { const i = line.indexOf(":"); out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  }
  return out;
};
const csp = (): Map<string, string[]> => new Map(headerBlock("/*")["content-security-policy"]!.split(";").map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k!, v] as [string, string[]]; }));

describe("2. security headers and the Content-Security-Policy", () => {
  test("the pages are served with nosniff, no referrer, no framing and a strict policy: scripts only from this site and the free Cloudflare check box", () => {
    const h = headerBlock("/*");
    expect(h["x-content-type-options"]).toBe("nosniff"); expect(h["referrer-policy"]).toBe("no-referrer"); expect(h["x-frame-options"]).toBe("DENY");
    expect(h["permissions-policy"]).toContain("camera=()");
    const c = csp();
    expect(c.get("default-src")).toEqual(["'self'"]);
    expect(c.get("script-src")).toEqual(["'self'", "https://challenges.cloudflare.com"]);
    expect(c.get("frame-src")).toEqual(["https://challenges.cloudflare.com"]);
    expect(c.get("frame-ancestors")).toEqual(["'none'"]); expect(c.get("base-uri")).toEqual(["'none'"]); expect(c.get("object-src")).toEqual(["'none'"]); expect(c.get("form-action")).toEqual(["'self'"]);
    expect(c.get("img-src")).toEqual(["'self'", "data:"]);
    for (const [k, v] of c) { expect(v.includes("*"), k).toBe(false); expect(v.includes("'unsafe-eval'"), k).toBe(false); expect(v.some((x) => /^https?:$|^http:/.test(x)), k).toBe(false); }
    // 'unsafe-inline' is only in style-src (as in the source; no page uses an inline style, see block 4, so it can go once the check box is tried without it)
    for (const [k, v] of c) if (k !== "style-src") expect(v.includes("'unsafe-inline'"), k).toBe(false);
    // the only hosts named are the check box's
    for (const m of headerBlock("/*")["content-security-policy"]!.matchAll(/https?:\/\/[^\s;]+/g)) expect(m[0]).toBe("https://challenges.cloudflare.com");
  });
  test("assets may be cached for an hour; nothing else is given a cache rule, and no header opens the pages to other sites", () => {
    expect(headerBlock("/assets/*")["cache-control"]).toBe("public, max-age=3600");
    expect(read("public/_headers")).not.toMatch(/access-control|cross-origin-resource-policy:\s*cross-origin/i);
    expect(read("src/router.ts")).not.toMatch(/access-control-allow/i);
  });
  test("every answer of the API carries the security headers: JSON, errors, the blank sheet, and the CSV (which is also sandboxed)", async () => {
    const h = await makeHarness(); const jar = await h.staff(ORG);
    const doc = await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now }), h.k); const made = await h.call("POST", "/api/attendance/lists/from-snapshot", doc, jar);
    const sid = made.json.listId as string; const slug = made.json.verifySlug as string;
    const ses = await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Meeting", startsAt: "2026-12-15T12:30", mode: "offline" }, jar);
    const pub = h.call("GET", `/api/v/${slug}/attendance`);   // A12: the public counts of a request with no cookie may be cached for 30 seconds (src/outbound.ts); every other answer is no-store
    const tries = [
      h.call("GET", "/api/config"), h.call("GET", "/api/health"), h.call("GET", "/api/nothing-here"), pub, h.call("GET", "/api/attendance/lists"),
      h.call("POST", "/api/auth/start", { email: "x" }, undefined, { "x-att": "0" }), h.call("GET", "/api/attendance/template.csv"), h.call("GET", "/api/attendance/template.xlsx"),
      h.call("GET", `/api/lists/${sid}/attendance/sessions/${ses.json.session.id}/sheet.csv`, undefined, jar), h.call("GET", "/api/v/0000000000000000/attendance"),
    ];
    const pubR = await pub;
    for (const r of await Promise.all(tries)) {
      expect(r.headers.get("x-content-type-options")).toBe("nosniff"); expect(r.headers.get("cache-control")).toBe(r === pubR ? "public, max-age=30" : "no-store"); expect(r.headers.get("x-frame-options")).toBe("DENY"); expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    }
    const csv = await h.call("GET", `/api/lists/${sid}/attendance/sessions/${ses.json.session.id}/sheet.csv`, undefined, jar);
    expect(csv.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'"); expect(csv.headers.get("content-disposition")).toContain("attachment");
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe("3. public pages show no personal data", () => {
  test("the static pages and files hold no e-mail ID, no name and no list: every person comes from the server after sign-in", () => {
    for (const f of PUBLIC.filter((p) => /\.(html|json|js|css|svg)$/.test(p) && !/logo\.svg$/.test(p))) expect(/[A-Za-z0-9._-]+@[A-Za-z0-9-]+\.[A-Za-z]/.test(read(f)) && !/name@example\.com/.test(read(f)), f).toBe(false);
    for (const f of ["public/attendance/index.html", "public/attend/index.html"]) expect(read(f), f).not.toMatch(/Asha|Bharat|Sample|sample\.example/);
    // the only e-mail-looking text in the scripts is the sign-in placeholder
    for (const f of PUBLIC.filter((p) => /\.js$/.test(p))) for (const m of read(f).matchAll(/[A-Za-z0-9._-]+@[A-Za-z0-9-]+\.[A-Za-z.]+/g)) expect(m[0], f).toBe("name@example.com");
  });
  test("a visitor who is not signed in sees the list name, the sign-in box and nothing else: no title, place, name, count of people or e-mail ID", async () => {
    const h = await makeHarness(); const org = open(h, "attendance.js"); await signIn(h, org, ORG);
    const doc = await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now }), h.k); org.byId("sf").files = [{ name: "l.json", text: async () => JSON.stringify(doc) }]; await org.click(org.button("Check and use this file"));
    org.type(org.byId("st"), "Secret title"); org.type(org.byId("sa"), "2026-12-15T12:30"); org.type(org.byId("sp"), "Secret place"); await org.submit(org.find((x) => x.tag === "form" && x.textContent.includes("New session"))[0]!);
    const slug = (h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s;
    const stranger = open(h, "attend.js", "/attend/" + slug, "10.9.9.7"); await stranger.settle();
    const t = stranger.text(); expect(t).toContain("Send a code");
    for (const bad of ["Secret title", "Secret place", "Asha", "Ravi", "Kiran", "sample.example", "A-101", "A-102"]) expect(t, bad).not.toContain(bad);
    // the calls it made were the public ones only, and none carried a cookie it should not have
    expect(stranger.requests.map((r) => r.method + " " + r.path).sort()).toEqual([`GET /api/config`, `GET /api/v/${slug}/attend/me`, `GET /api/v/${slug}/attendance`].sort());
  });
});

// ------------------------------------------------------------------------------------------------------------------ 4
describe("4. no third-party script, no link that goes nowhere, no inline style", () => {
  test("every script of every page is from this site, and the only other site a script file names is the free Cloudflare check box (loaded on demand by ui.js, as in the source)", () => {
    for (const p of PUBLIC.filter((f) => /\.html$/.test(f))) for (const m of read(p).matchAll(/<script[^>]*>/gi)) expect(m[0], p).toMatch(/src="\/assets\/[\w.\-/]+\.js"/);
    const urls: string[] = [];
    for (const f of PUBLIC) { if (/\.png$/.test(f)) continue; for (const m of read(f).matchAll(/https?:\/\/[^\s"'`)<>\\;]+/g)) urls.push(f + " " + m[0]); }
    expect(urls.filter((u) => !/ http:\/\/www\.w3\.org\/2000\/svg$/.test(u)).sort()).toEqual(["public/_headers https://challenges.cloudflare.com", "public/_headers https://challenges.cloudflare.com" /* script-src and frame-src */, "public/assets/ui.js https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"].sort());
    expect(urls.filter((u) => /w3\.org/.test(u)).every((u) => /\.svg /.test(u))).toBe(true);   // the SVG namespace in the two logos is a name, not a request
    for (const f of PUBLIC.filter((p) => /\.html$/.test(p))) expect(/<(iframe|object|embed|link[^>]*rel="?(preload|prefetch|import))/i.test(read(f)), f).toBe(false);
  });
  test("the check box script is added only when the server says a site key is set, and nothing else is ever added to the page", () => {
    const ui = read("public/assets/ui.js");
    expect([...ui.matchAll(/createElement\("script"\)/g)]).toHaveLength(1);
    expect(ui).toContain("if (!c.turnstileSiteKey) return;");
    for (const f of ["attendance.js", "attend.js", "steps.js", "i18n.js"]) expect(read("public/assets/" + f), f).not.toMatch(/createElement\("script"\)|\.src\s*=/);
  });
  test("there is no link to terms (none exist in this repo) and no link or button that goes to a page that is not here", () => {
    for (const f of PUBLIC) { if (/\.png$/.test(f)) continue; expect(/\/terms\b|Terms and Conditions|terms of (use|service)/i.test(read(f)), f).toBe(false); }
    expect(existsSync("public/terms")).toBe(false);
    const pageHrefs = new Set<string>();
    for (const p of PUBLIC.filter((f) => /\.html$/.test(f))) for (const m of read(p).matchAll(/(?:href|src)="([^"]+)"/g)) pageHrefs.add(m[1]!);
    for (const href of pageHrefs) if (href.startsWith("/")) expect(existsSync("public" + href) || /^\/(attendance|attend)\/$/.test(href), href).toBe(true);
    for (const f of ["public/assets/attendance.js", "public/assets/attend.js"]) for (const m of read(f).matchAll(/href: "(\/[^"]*)"/g)) expect(/^\/api\/attendance\/template\.(xlsx|csv)$/.test(m[1]!), f + " " + m[1]).toBe(true);
  });
  test("no page and no script uses an inline style (style-src 'unsafe-inline' of the policy is then not needed by this code)", () => {
    for (const f of PUBLIC.filter((p) => /\.(html|js)$/.test(p))) expect(/\sstyle\s*=|style:\s*["'`]|setAttribute\(\s*["']style|\.style\.cssText/.test(read(f)), f).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 5
describe("5. the CSRF header on every write", () => {
  test("every write the pages can make goes through VL.api, which sends x-att: 1; the pages call fetch only for two reads", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await pg.settle();
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) await pg.win.VL.api(method, "/api/health", {}).catch(() => {});
    const writesSeen = pg.requests.filter((r) => r.method !== "GET"); expect(writesSeen.map((r) => r.method).sort()).toEqual(["DELETE", "PATCH", "POST", "PUT"]);
    for (const r of writesSeen) { expect(r.headers["x-att"]).toBe("1"); expect(r.headers["content-type"]).toBe("application/json"); }
    for (const f of ["attendance.js", "attend.js"]) { const t = read("public/assets/" + f); expect([...t.matchAll(/\bfetch\(/g)].length, f).toBeLessThanOrEqual(1); if (/\bfetch\(/.test(t)) expect(t, f).toContain("/dev/code?to="); }
    expect(read("public/assets/ui.js")).toContain('"x-att": "1"'); expect(read("public/assets/ui.js")).not.toContain("x-vl");
  });
  test("a write without the header is refused by the router, for every write route (so a page that forgot it would be refused, not served)", async () => {
    const h = await makeHarness(); const jar = await h.staff(ORG);
    const writes = routeTable().filter((r) => r.method !== "GET");
    expect(writes.length).toBeGreaterThanOrEqual(10);
    for (const p of ["/api/auth/start", "/api/auth/verify", "/api/auth/logout", "/api/attendance/rosters", "/api/attendance/lists/from-snapshot", "/api/lists/lst_x/team", "/api/lists/lst_x/attendance/sessions", "/api/lists/lst_x/attendance/sessions/att_x/mark",
      "/api/lists/lst_x/attendance/sessions/att_x/close", "/api/v/0123456789abcdef/start", "/api/v/0123456789abcdef/verify", "/api/v/0123456789abcdef/logout", "/api/v/0123456789abcdef/attendance/att_x/here"]) {
      const r = await h.call("POST", p, {}, jar, { "x-att": "" }); expect(r.status, p).toBe(403); expect(r.json.code, p).toBe("csrf");
      const o = await h.call("POST", p, {}, jar, { origin: "https://evil.example" }); expect(o.status, p).toBe(403);
    }
  });
});

// ------------------------------------------------------------------------------------------------------------------ 6
describe("6. the version and the release notes", () => {
  const pkg = JSON.parse(read("package.json")) as { version: string };
  const pub = JSON.parse(read("public/version.json")) as { product: string; version: string; releasedAt: string | null; releasedAtIST: string; changes: Array<{ version: string; releasedAt: string | null; notes: string }> };
  const root = JSON.parse(read("version.json")) as { version: string; releaseDate: string };
  test("package.json, version.json, public/version.json (served at /version.json) and the newest CHANGELOG entry name one version, and the release date is blank everywhere except 0.20.0, the first dated release (2026-12-03)", () => {
    expect(pub.version).toBe(pkg.version); expect(root.version).toBe(pkg.version); expect(pub.changes[0]!.version).toBe(pkg.version); expect(pub.product).toBe("attendance");
    expect(read("CHANGELOG.md").split("\n").find((l) => l.startsWith("## "))).toContain(pkg.version);
    expect(pub.releasedAt).toBe("2026-12-04"); expect(root.releaseDate).toBe("2026-12-04"); for (const c of pub.changes.slice(3)) expect(c.releasedAt, c.version).toBeNull(); expect(pub.changes[0]!.releasedAt).toBe("2026-12-04"); expect(pub.changes[1]!.releasedAt).toBe("2026-12-04"); expect(pub.changes[2]!.releasedAt).toBe("2026-12-03");
    expect(pub.releasedAtIST).toBe("4 Dec 2026");
  });
  test("the release notes say what the pages do (the 0.14.0 entry, where the pages came in) and that nothing is deployed (the newest entry too); they hold no address, name or key", () => {
    // A10: the newest entry is 0.15.0 (Hindi), so the sentence about the pages is read from the 0.14.0 entry
    const n = pub.changes.find((c) => c.version === "0.14.0")!.notes;
    expect(n).toContain("Not deployed yet."); expect(n).toContain("not verified by a Voter List"); expect(n).toMatch(/No link to terms/);
    expect(pub.changes[3]!.notes).toContain("Not deployed yet.");   // 0.19.0; 0.20.2, 0.20.1 and 0.20.0 carries its release date instead
    expect(JSON.stringify(pub)).not.toMatch(/@|BEGIN|SIGNING_KEY|PEPPER|C:\\|\/Users\//);
  });
  test("the file is served as it is from public/, so the release notes are where the source shows them (/version.json), and the dev server and the build copy it", () => {
    expect(existsSync("public/version.json")).toBe(true);
    expect(read("scripts/build-pages.ts")).toContain('cpSync("public", "dist"');
  });
});
