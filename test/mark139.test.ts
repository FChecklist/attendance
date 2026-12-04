// 0.20.2: the Devanagari number U+0967 U+0969 U+096F ("139") on every page and at the end of every e-mail, once, and only that.
import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { sendMail, MARK139, type MailKind } from "../src/mail";
import { makeWorld, ORG, restoreFetch, sent } from "./signin-helpers";

afterEach(() => restoreFetch());
const MARK = "१३९";
const SPAN = `<span class="mark139" lang="hi" aria-hidden="true">${MARK}</span>`;
const read = (p: string) => readFileSync(join(import.meta.dir, "..", p), "utf8");
const count = (s: string, needle: string) => s.split(needle).length - 1;
function walk(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const n of readdirSync(join(import.meta.dir, "..", dir))) {
    const rel = dir + "/" + n;
    if (statSync(join(import.meta.dir, "..", rel)).isDirectory()) walk(rel, ext, out); else if (ext.test(n)) out.push(rel);
  }
  return out;
}
/** How many <a> elements are still open at a position of the page. */
const openLinksAt = (html: string, at: number) => { let d = 0; for (const m of html.slice(0, at).matchAll(/<(\/?)a(?=[\s>])/gi)) d += m[1] ? -1 : 1; return d; };

describe("the mark on every served page", () => {
  const pages = walk("public", /\.html$/);
  test("there are pages to check", () => { expect(pages).toContain("public/attendance/index.html"); expect(pages).toContain("public/attend/index.html"); });
  for (const p of pages) {
    test(`${p}: the mark is there once, in its own aria-hidden lang=hi element, outside every link, with no Latin 139`, () => {
      const html = read(p);
      expect(count(html, MARK), "the three characters").toBe(1);
      expect(count(html, SPAN), "the element").toBe(1);
      expect(openLinksAt(html, html.indexOf(SPAN)), "an <a> still open at the mark").toBe(0);
      expect(/139/.test(html.replaceAll("mark139", "")), "Latin 139 (the class name apart)").toBe(false);
      expect(html.indexOf(SPAN), "at the end of the page, in the footer").toBeGreaterThan(html.indexOf("<footer"));
    });
  }
  test("the shared stylesheet has the .mark139 rule: small, quiet, a line of its own", () => {
    const css = read("public/assets/app.css");
    const m = /\.mark139\{([^}]*)\}/.exec(css); expect(m).not.toBeNull();
    expect(m![1]).toContain("display:block"); expect(m![1]).toMatch(/opacity:\.\d+/); expect(m![1]).toMatch(/font-size:1\d?px/);
  });
});

describe("the mark at the end of every e-mail", () => {
  const KINDS: MailKind[] = ["otp-staff", "otp-member"];
  const endsOnce = (t: string) => { expect(t.endsWith("\n\n" + MARK)).toBe(true); expect(count(t, MARK)).toBe(1); };
  for (const kind of KINDS) {
    test(`${kind}: what the provider gets and what the outbox keeps end with a blank line and the mark, once`, async () => {
      const live = await makeWorld("live");
      await sendMail(live.env, ORG, "A subject", "Some words.\n", kind, null, live.clock.now);
      expect(sent.length).toBe(1); endsOnce(sent[0]!.text);
      const row = live.raw.query("SELECT body FROM mail_outbox").get() as { body: string }; endsOnce(row.body);
      const test_ = await makeWorld("test");
      await sendMail(test_.env, ORG, "A subject", "Some words.", kind, null, test_.clock.now);
      endsOnce((test_.raw.query("SELECT body FROM mail_outbox").get() as { body: string }).body);
    });
  }
  test("a body that already ends with the mark does not get it twice", async () => {
    const w = await makeWorld("live");
    await sendMail(w.env, ORG, "s", "Words.\n\n" + MARK, "otp-staff", null, w.clock.now);
    endsOnce(sent[0]!.text);
  });
  test("the real sign-in mails (staff and member) end with the mark once", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList();
    await w.staff(ORG); await w.member(slug, "asha@sample.example");
    expect(sent.length).toBeGreaterThanOrEqual(2);
    for (const m of sent) endsOnce(m.text);
  });
  test("the constant is the three Devanagari digits", () => { expect(MARK139).toBe(MARK); expect([...MARK].map((c) => c.codePointAt(0))).toEqual([0x967, 0x969, 0x96f]); });
});

describe("no e-mail leaves except through the marked function", () => {
  const providers = /api\.resend\.com|email\/sending|nodemailer|smtp|sendgrid|mailgun|postmark|ses\.amazonaws|mailchannels/i;
  test("no file of src, functions or scripts names a mail provider, except src/mail.ts", () => {
    const files = [...walk("src", /\.ts$/), ...walk("functions", /\.ts$/), ...walk("scripts", /\.ts$/)].filter((f) => f !== "src/mail.ts");
    expect(files.filter((f) => providers.test(read(f)))).toEqual([]);
  });
  test("in src/mail.ts the provider call is in one function, called once, and only after the mark is put on the body", () => {
    const m = read("src/mail.ts");
    expect(count(m, "api.resend.com")).toBe(1); expect(count(m, "email/sending/send")).toBe(1);
    expect(count(m, "deliver(")).toBe(2);   // its definition and its one call
    const send = m.slice(m.indexOf("export async function sendMail"));
    expect(send.indexOf("body = withMark(body)")).toBeGreaterThan(-1);
    expect(send.indexOf("body = withMark(body)")).toBeLessThan(send.indexOf("deliver("));
    expect(send.indexOf("body = withMark(body)")).toBeLessThan(send.indexOf("INSERT INTO mail_outbox"));
  });
  test("every sendMail call outside src/mail.ts goes to that function (it is the only one that exists)", () => {
    const callers = walk("src", /\.ts$/).filter((f) => f !== "src/mail.ts" && /\bsendMail\(/.test(read(f)));
    expect(callers).toEqual(["src/auth.ts"]);
  });
});
