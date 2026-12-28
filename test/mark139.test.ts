// The Devanagari mark (owner rule of 2 Dec 2026): first element of every page, top centre, 6px bold, and at the top of every e-mail.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { markedMail } from "../src/mail";

const D = '\u0967\u0969\u096f';
const MARK = '<div class="mark139 notranslate" lang="hi" translate="no" aria-hidden="true">' + D + '</div>';
const firstInBody = (html: string) => html.slice(html.indexOf('>', html.indexOf('<body')) + 1).trimStart().startsWith(MARK);

test("the mark is the first element of body on both pages, once, in Devanagari", () => {
  for (const p of ["public/attendance/index.html", "public/attend/index.html"]) {
    const html = readFileSync(p, "utf8");
    expect(firstInBody(html)).toBe(true);
    expect(html.split("mark139").length - 1).toBe(1);
  }
});

test("the mark style is top centre, 6px bold", () => {
  const rule = /\.mark139\{[^}]*\}/.exec(readFileSync("public/assets/app.css", "utf8"))![0];
  for (const p of ["text-align:center", "font-size:6px", "font-weight:700"]) expect(rule).toContain(p);
});

test("the mark is in no translation file", () => {
  const files = ["public/assets/i18n.js", ...readdirSync("public/assets/lang").map((f) => "public/assets/lang/" + f)];
  for (const f of files) expect(readFileSync(f, "utf8")).not.toMatch(/\u0967\u0969\u096f|mark139/);
});

test("every e-mail starts with the mark, in the text part and the HTML part", () => {
  const sent = markedMail("a <b> & c");
  expect(sent.text.startsWith(D + '\n\n')).toBe(true);
  expect(/<body><div [^>]*translate="no"[^>]*text-align:center;font-size:6px;font-weight:700[^>]*>\u0967\u0969\u096f<\/div>/.test(sent.html)).toBe(true);
  expect(sent.html.includes('a &lt;b&gt; &amp; c')).toBe(true);
  const src = readFileSync("src/mail.ts", "utf8");
  expect(src.split("subject, ...parts })").length - 1).toBe(2); // both providers
  expect(src).not.toContain("subject, text })");
});
