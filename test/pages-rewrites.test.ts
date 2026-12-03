// 0.20.1 (first deploy, 4 Dec 2026): Cloudflare Pages does not serve a rewrite to /attend/index.html,
// so /attend/<id> answered 404. Every rewrite must target the folder, never an index.html file.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const rules = readFileSync("public/_redirects", "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

describe("public/_redirects on Cloudflare Pages", () => {
  test("/attend/* rewrites (200) to the folder /attend/", () => {
    const rule = rules.find((l) => l.split(/\s+/)[0] === "/attend/*");
    expect(rule, "a rule for /attend/*").toBeDefined();
    expect(rule!.split(/\s+/)).toEqual(["/attend/*", "/attend/", "200"]);
  });
  test("no rule rewrites to an index.html file", () => {
    for (const l of rules) expect(l, l).not.toMatch(/index\.html/);
  });
});
