// Ported from voter-list test/wording.test.ts (A10). Owner decisions of 24 Nov 2026: no "my / mine / your / yours" in any text people read, and "host" reads "co-organizer".
// The scan reads the string literals of the page scripts and the server (labels, errors, mail templates, CSV text), skipping comments.
// Changed from the source, on purpose (TEST-MAP.md):
//   * the source scanned "every .js/.ts file under public/assets and src". Here the list of files is WRITTEN OUT in test/wording-files.ts and a test checks that it is exactly what the folders hold, so the
//     scan cannot get weaker by having fewer files, and a new file cannot be skipped without someone deciding so (PLAN-AT1 section 5, row A10).
//   * the three library files (src/checkin.ts, params.ts, quorum.ts) are left out of the my / your scan, with the reason in wording-files.ts, and a test shows that nothing a page or a route uses imports them.
//   * the page HTML list is this repo's two pages (the source named five pages of the Voter List).
//   * the Hindi rule is the same, and is also run over the values, the patterns and the review lists (test/hindi.test.ts has the rest).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { filesUnder } from "./scan";
import { HI_POSSESSIVE } from "./hindi-helpers";
import { HINDI_FILE, LIBRARY_FILES, PAGES_HTML, PAGES_JSON, SCANNED_CODE, SCANNED_OTHER_TS, SCANNED_PAGE_JS, SCANNED_SRC } from "./wording-files";

/** The string literals of a JS/TS source, with comments skipped. */
export function literals(src: string): string[] {
  const out: string[] = []; let i = 0;
  while (i < src.length) {
    const c = src[i]!, n = src[i + 1];
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1; let buf = "";
      while (j < src.length && src[j] !== c) { if (src[j] === "\\") { buf += src.slice(j, j + 2); j += 2; continue; } if (c !== "`" && src[j] === "\n") break; buf += src[j]; j++; }
      out.push(c === "`" ? buf.replace(/\$\{[^}]*\}/g, " ") : buf); i = j + 1; continue;
    }
    i++;
  }
  return out;
}

/** Each string literal with the few characters just before its opening quote (to see a `label:` or `text:` field name). */
export function literalsWithContext(src: string): { text: string; before: string }[] {
  const all = literals(src); const out: { text: string; before: string }[] = []; let from = 0;
  for (const t of all) {
    // find this literal in the source after the previous one; fall back to no context if it cannot be found
    const raw = t.replace(/\$\{[^}]*\}/g, "");
    const at = raw ? src.indexOf(raw, from) : -1;
    if (at < 0) { out.push({ text: t, before: "" }); continue; }
    out.push({ text: t, before: src.slice(Math.max(0, at - 30), at - 1) }); from = at + raw.length;
  }
  return out;
}
/** A one-word "host" used as the value of a field that people read. */
export const SHOWN_FIELD = /\b(label|title|text|placeholder)\s*:\s*$/;

const read = (p: string) => readFileSync(p, "utf8");
const files = [...SCANNED_CODE];

const POSSESSIVE = /\b(my|mine|your|yours)\b/i;
// Allow-list: literal text that is not shown to people. Each entry needs a reason.
const ALLOW_POSSESSIVE: { file: string; text: RegExp; why: string }[] = [];
// Allow-list for "host": stored role values, SQL, internal names and the configured standing address are not read by people.
const HOST_WORD = /\bhosts?\b/i;
const INTERNAL_TOKENS = new Set(["host", "hosts", "permanentHostEmail", "hostsUsed", "hosts_skipped", "actor_role", "PERMANENT_HOST"]);
export const isInternalHost = (s: string) => INTERNAL_TOKENS.has(s) || /^team\.host_\w+$/.test(s) || /^(SELECT|INSERT|UPDATE|DELETE) /.test(s);

describe("wording: neutral, short, imperative", () => {
  test("the scan itself finds literals and skips comments", () => {
    expect(literals('const a = "your x"; // "my y"\n/* "mine" */ const b = `z ${q} yours`;')).toEqual(["your x", "z   yours"]);
  });

  test("no my / mine / your / yours in any user-facing string literal", () => {
    const found: string[] = [];
    for (const f of files) for (const s of literals(read(f))) {
      if (POSSESSIVE.test(s) && !ALLOW_POSSESSIVE.some((a) => a.file === f && a.text.test(s))) found.push(f + ": " + s.slice(0, 90));
    }
    expect(found).toEqual([]);
  });

  test("the page HTML has no my / mine / your / yours either", () => {
    expect(PAGES_HTML.length).toBe(2);
    for (const f of PAGES_HTML) expect(POSSESSIVE.test(read(f).replace(/<[^>]*>/g, " ")), f).toBe(false);
  });

  test("the word host reads co-organizer wherever people read it", () => {
    const found: string[] = [];
    for (const f of files) for (const { text: s, before } of literalsWithContext(read(f))) if (HOST_WORD.test(s) && (!isInternalHost(s) || SHOWN_FIELD.test(before))) found.push(f + ": " + s.slice(0, 90));
    expect(found).toEqual([]);
  });

  test("the list of scanned files is written out, and is exactly what the folders hold (so the scan cannot quietly read fewer files)", () => {
    const held = (dir: string, re: RegExp) => filesUnder(dir, re);
    const srcHeld = held("src", /\.ts$/);
    expect([...SCANNED_SRC, ...LIBRARY_FILES].sort()).toEqual(srcHeld.sort());
    expect([...SCANNED_PAGE_JS, HINDI_FILE].sort()).toEqual(held("public", /\.js$/).sort());
    expect([...SCANNED_OTHER_TS].sort()).toEqual([...held("functions", /\.ts$/), ...held("scripts", /\.ts$/), "dev.ts"].sort());
    expect([...PAGES_HTML].sort()).toEqual(held("public", /\.html$/).sort());
    expect([...PAGES_JSON].sort()).toEqual(held("public", /\.json$/).filter((f) => f !== "public/_routes.json").sort());
    // and the counts are pinned too, so a list that shrinks on purpose has to change this line as well
    expect([SCANNED_SRC.length, SCANNED_OTHER_TS.length, SCANNED_PAGE_JS.length, LIBRARY_FILES.length, files.length]).toEqual([31, 9, 5, 3, 45]);
    expect(files.some((f) => /node_modules/.test(f))).toBe(false);
    expect(files).toContain("public/assets/steps.js"); expect(files).toContain("src/vendor/xlsx.ts"); expect(files).toContain("src/intake.ts");
    expect(files).not.toContain(HINDI_FILE);
  });

  test("the library files are left out only because nothing a route or a page uses imports them", () => {
    const users: string[] = [];
    for (const f of [...SCANNED_SRC, ...SCANNED_OTHER_TS, "src/checkin.ts", "src/params.ts", "src/quorum.ts"]) {
      for (const m of read(f).matchAll(/from\s+["']([^"']+)["']/g)) if (/(^|\/)(checkin|params|quorum)$/.test(m[1]!)) users.push(f + " -> " + m[1]);
    }
    expect(users.sort()).toEqual(["src/index.ts -> ./checkin", "src/index.ts -> ./quorum", "src/quorum.ts -> ./params"]);
    // the pages and the router call no library function either
    for (const f of [...SCANNED_PAGE_JS, "src/router.ts"]) expect(/\b(computeQuorum|offerCheckIn|confirmCheckIn|effectiveRows|presentFromRows|readParams)\b/.test(read(f)), f).toBe(false);
  });

  test("the host check exempts only internal tokens and SQL", () => {
    for (const ok of ["host", "team.host_added", "permanentHostEmail", "hostsUsed", "PERMANENT_HOST", "SELECT * FROM hosts"]) expect(isInternalHost(ok), ok).toBe(true);
    for (const bad of ["Please select a host", "Ask the host", "the host UPDATE", "hosts can see it", "Select the host"]) expect(isInternalHost(bad), bad).toBe(false);
  });

  test("a one-word host in a label, title, text or placeholder field is not exempt", () => {
    const ctx = (src: string) => literalsWithContext(src).map((l) => HOST_WORD.test(l.text) && (!isInternalHost(l.text) || SHOWN_FIELD.test(l.before)));
    expect(ctx('const a = { label: "Host" };')).toEqual([true]);
    expect(ctx("const a = { title: 'host' };")).toEqual([true]);
    expect(ctx('x({ placeholder : "host", text: "hosts" })')).toEqual([true, true]);
    expect(ctx('const r = { role: "host" }; if (m.role === "host") {}')).toEqual([false, false]);
  });

  test("the Hindi file has no personal possessives", () => {
    const hi = read(HINDI_FILE);
    expect(HI_POSSESSIVE.test(hi)).toBe(false);
    expect(POSSESSIVE.test(hi.split("\n").filter((l) => /^\s*"/.test(l)).map((l) => l.slice(0, l.indexOf('": "'))).join("\n"))).toBe(false);
    // the scan sees a planted one
    for (const w of ["आपका", "आपकी", "आपके", "मेरा", "मेरी", "मेरे", "तुम्हारा", "तुम्हारी", "अपना", "अपनी", "अपने"]) expect(HI_POSSESSIVE.test(`यह ${w} है`), w).toBe(true);
  });
});
