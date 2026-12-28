// The Devanagari mark (owner rule of 2 Dec 2026) is on both pages and on the mail hand-over.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const MARK = "\u0967\u0969\u096f";

test("both pages carry the mark as a static, untranslated symbol", () => {
  for (const p of ["public/attendance/index.html", "public/attend/index.html"]) {
    expect(readFileSync(p, "utf8")).toContain('<span class="mark139 notranslate" lang="hi" translate="no" aria-hidden="true">' + MARK + "</span>");
  }
});

test("the one mail hand-over adds the mark", () => {
  expect(readFileSync("src/mail.ts", "utf8")).toContain("const text = `${body}\\n\\n\\u0967\\u0969\\u096f`;");
});
