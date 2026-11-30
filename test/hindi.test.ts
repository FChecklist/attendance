// Ported from voter-list test/hindi.test.ts (A10), and grown: the Hindi file of Attendance (public/assets/lang/hi.js) and the lists that say which lines still need a native Hindi reader.
// Source: two tests over a list of strings from a Voter List pull request. Those strings are Voter List screens; the list here is the strings of the Attendance pages (so the tests still ask the same two things).
// Added: the file is plain data (no HTML, no code that touches a page), the lines written in A10 are listed three times (a comment block in hi.js, the words and patterns after it, and docs/HINDI-NEW.md) and the
// three lists must agree, and nothing in the file claims a native reader has checked it.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CONSENT_ANY, HI_PATH, hasHindi, hi, hindiConsentHits, hindiOf, reviewBlocks } from "./hindi-helpers";

const read = (p: string) => readFileSync(p, "utf8");
const DEVANAGARI = /[ऀ-ॿ]/;

// Strings of the two Attendance pages, as the page writes them (and their number patterns).
const STRINGS = [
  "Organizer", "Co-organizer", "Attendance", "Mark present", "Present", "Sessions", "Step 1. Sign in", "Step 2. Sessions", "Step 1. Choose or make the list",
  "Create the session", "New session", "Close the session", "Close this session?", "Session created.", "Session closed.", "Marked present.", "Already marked present.",
  "Skip to the content", "Loading…", "Try again", "This page could not be opened just now. Nothing was changed. Please try again.",
  "Limited view: names and e-mail IDs are partly hidden, here and in the downloaded sheet. Only the Organizer sees them in full.",
  "Full view: names and e-mail IDs are shown in full, here and in the downloaded sheet.",
  "Uploaded by the Organizer, not verified by a Voter List", "From a Voter List file, checked against its signature", "Check and use this file",
  "This is not a voter list file (we could not read it as JSON), so nothing was imported.",
  "This file was not signed by the Voter List this service trusts, so we have not used it.",
  "That person is not a co-organizer of this list.",
  "Row 3: The ID is too long (40 characters at most).",
  "3 of 10 present.", "3 of 10", "1 session", "4 sessions", "1 person", "2 people", "1 row", "5 rows",
  "Test mode: the code is 123456", "Mark present: A-1", "Change: Step 1. Sign in",
  "Please do not write phone numbers or e-mail IDs in the title.", "A list can have at most 10 co-organizers, and the Organizer cannot be one.",
];

describe("the Hindi file of Attendance", () => {
  test("every string of the Attendance pages handled here has a Hindi entry (exact English key, or a matching pattern)", () => {
    expect(STRINGS.filter((s) => !hasHindi(s))).toEqual([]);
  });
  test("the Hindi value is not the English text, and is written in Devanagari", () => {
    for (const s of STRINGS) { const h = hindiOf(s); expect(h, s).not.toBe(s.trim()); expect(h, s).toMatch(DEVANAGARI); }
  });
  test("the file names itself, and every entry is a non-empty text", () => {
    expect(hi.name).toBe("हिन्दी"); expect(hi.tag).toBe("hi-IN");
    for (const [k, v] of Object.entries(hi.words)) { expect(k.trim(), "key " + k).toBe(k); expect(k.length, k).toBeGreaterThan(0); expect(typeof v, k).toBe("string"); expect(v.length, k).toBeGreaterThan(0); }
    expect(Object.keys(hi.words).length).toBeGreaterThan(200);
    expect(hi.patterns.length).toBeGreaterThan(15);
  });
  test("a key that is only English words has Hindi that holds Devanagari (apart from Excel and CSV, which are names)", () => {
    for (const [k, v] of Object.entries(hi.words)) if (!/^(Excel|CSV)$/.test(k)) expect(v, k).toMatch(DEVANAGARI);
  });
  test("the file is data: no HTML, no markup characters in a value, no code that reaches the page", () => {
    const src = read(HI_PATH);
    expect(/innerHTML|outerHTML|insertAdjacentHTML|document\.|eval\(|fetch\(|XMLHttpRequest|localStorage|<script|<\/|\bimport\s/.test(src.replace(/\/\/[^\n]*/g, ""))).toBe(false);
    for (const [k, v] of Object.entries(hi.words)) { expect(/[<>]/.test(v), "value of " + k).toBe(false); expect(/\$\{|\{\{|%s|undefined|NaN|\[object/.test(v), "value of " + k).toBe(false); }
    // what each line writes, for the English it was written for (the two lists below and the strings above)
    const blocks = reviewBlocks(src);
    const english = [...STRINGS, ...blocks.flatMap((x) => x.rows.map((r) => r.text))];
    expect(english.length).toBeGreaterThan(150);
    for (const e of english) { const out = hindiOf(e); expect(/[<>]|undefined|NaN|\[object|\$\{/.test(out), e + " -> " + out).toBe(false); }
  });
  test("the file has no consent line (no Hindi or English word of consent, agreeing, accepting, rules or permission) and needs no exemption list", () => {
    expect(hindiConsentHits(hi)).toEqual([]);
    expect(CONSENT_ANY.test("सहमति")).toBe(true);
  });
});

describe("the lines a native Hindi reader still has to check", () => {
  const src = read(HI_PATH);
  const blocks = reviewBlocks(src);
  const carried = blocks.find((b) => b.title.startsWith("version 0.3.3"))!, written = blocks.find((b) => b.title === "version 0.15.0")!, stepwise = blocks.find((b) => b.title === "version 0.18.0")!;

  test("there are exactly three lists: the source's of version 0.3.3 (38 lines Attendance still shows), the one written in version 0.15.0 (97 lines) and the one written in version 0.18.0 (46 lines), each numbered 1, 2, 3 ... with no gap", () => {
    expect(blocks.map((b) => b.title.slice(0, 14).replace(/,$/, ""))).toEqual(["version 0.3.3", "version 0.15.0", "version 0.18.0"]);
    expect(carried.rows).toHaveLength(38); expect(written.rows).toHaveLength(97); expect(stepwise.rows).toHaveLength(46);
    for (const b of [carried, written, stepwise]) {
      expect(b.rows.map((r) => r.n)).toEqual(b.rows.map((_, i) => i + 1));
      expect(new Set(b.rows.map((r) => r.text)).size).toBe(b.rows.length);
      for (const r of b.rows) { expect(hasHindi(r.text), "listed but no Hindi: " + r.text).toBe(true); expect(hindiOf(r.text), r.text).toMatch(DEVANAGARI); }
    }
    // no line is in both lists
    const both = carried.rows.filter((r) => written.rows.some((w) => w.text === r.text));
    expect(both).toEqual([]);
    expect(stepwise.rows.filter((r) => [...carried.rows, ...written.rows].some((w) => w.text === r.text))).toEqual([]);
  });

  test("the lines of the 0.15.0 list are exactly the words and patterns written after it: a line dropped, added or changed fails here", () => {
    const endAt = src.indexOf("// END NEEDS NATIVE REVIEW", src.indexOf("    // NEEDS NATIVE REVIEW (version 0.15.0)")); const after = src.slice(src.indexOf("\n", endAt) + 1);
    const wordsAfter = [...after.slice(0, after.indexOf("    // ---- written for the stepwise screen")).matchAll(/^\s{4}("(?:[^"\\]|\\.)*"):\s*"/gm)].map((m) => JSON.parse(m[1]!) as string);
    const listedWords = written.rows.map((r) => r.text).filter((t) => Object.prototype.hasOwnProperty.call(hi.words, t));
    expect([...wordsAfter].sort()).toEqual([...listedWords].sort());
    expect(wordsAfter).toHaveLength(85);
    // the rest of the list (12 rows) are English samples of the patterns written after "written for Attendance (version 0.15.0)" in the patterns
    const patternPart = src.slice(src.indexOf("// ---- written for Attendance (version 0.15.0): the same list as above"), src.indexOf("// ---- written for the stepwise screen and the self-mark window (version 0.18.0): the same list as above"));
    const patternCount = [...patternPart.matchAll(/^\s{4}\[\/|^\s{4}\(\(\) => \{/gm)].length;
    expect(patternCount).toBe(12);
    const samples = written.rows.map((r) => r.text).filter((t) => !Object.prototype.hasOwnProperty.call(hi.words, t));
    expect(samples).toHaveLength(12);
    const newPatterns = hi.patterns.slice(-14, -2);   // the last two patterns are the 0.18.0 ones (next test)
    for (const s of samples) expect(newPatterns.filter(([re]) => re.test(s)).length, s).toBeGreaterThan(0);
    for (const [re] of newPatterns) expect(samples.some((s) => re.test(s)), String(re)).toBe(true);
  });

  test("the lines of the 0.18.0 list are exactly the words and patterns written for it: a line dropped, added or changed fails here", () => {
    const start = src.indexOf("    // END NEEDS NATIVE REVIEW", src.indexOf("    // NEEDS NATIVE REVIEW (version 0.18.0)"));
    const after = src.slice(src.indexOf("\n", start) + 1);
    const wordsAfter = [...after.slice(0, after.indexOf("\n  },")).matchAll(/^\s{4}("(?:[^"\\]|\\.)*"):\s*"/gm)].map((m) => JSON.parse(m[1]!) as string);
    const listedWords = stepwise.rows.map((r) => r.text).filter((x) => Object.prototype.hasOwnProperty.call(hi.words, x));
    expect([...wordsAfter].sort()).toEqual([...listedWords].sort());
    expect(wordsAfter).toHaveLength(44);
    const samples = stepwise.rows.map((r) => r.text).filter((x) => !Object.prototype.hasOwnProperty.call(hi.words, x));
    expect(samples).toHaveLength(2);
    const newPatterns = hi.patterns.slice(-2);
    for (const s of samples) expect(newPatterns.filter(([re]) => re.test(s)).length, s).toBe(1);
    for (const [re] of newPatterns) expect(samples.some((s) => re.test(s)), String(re)).toBe(true);
    // the two patterns read "1 hour" and "2 hours" too
    expect(hindiOf("This session has not started yet. Please try again 1 hour before it starts.")).toMatch(/1 घंटा/);
    expect(hindiOf("This session started more than 2 hours ago. Please ask the Organizer or a co-organizer to mark you present.")).toMatch(/2 घंटे/);
  });

  test("docs/HINDI-NEW.md lists the same 97 lines, in the same order, and says plainly that no native reader has checked them", () => {
    const whole = read("docs/HINDI-NEW.md"); const md = whole.slice(0, whole.indexOf("\n## Version 0.18.0"));
    const rows = [...md.matchAll(/^\| (\d+) \| (.*) \| (.*) \|$/gm)].map((m) => ({ n: Number(m[1]), en: m[2]!.replace(/\\\|/g, "|"), hi: m[3]!.replace(/\\\|/g, "|") }));
    expect(rows).toHaveLength(97);
    expect(rows.map((r) => r.en)).toEqual(written.rows.map((r) => r.text));
    expect(rows.map((r) => r.n)).toEqual(written.rows.map((r) => r.n));
    for (const r of rows) expect(r.hi, r.en).toBe(hindiOf(r.en));
    expect(md).toMatch(/NOT reviewed by a native Hindi reader/);
    expect(/native (Hindi )?reader (has|have) (read|checked|reviewed) (them|it|these)|has been reviewed|were reviewed|is reviewed/i.test(md)).toBe(false);
    // the file itself makes no such claim either
    expect(/NO line of this file has been read by a native Hindi reader yet/.test(src)).toBe(true);
    expect(/(has|have|was|were) (been )?(read|checked|reviewed) by a native/i.test(src.replace(/NO line of this file has been read by a native Hindi reader yet/, ""))).toBe(false);
  });

  test("docs/HINDI-NEW.md lists the 46 lines of version 0.18.0 in the same order, with the Hindi they have, and says that no native reader has checked them", () => {
    const whole = read("docs/HINDI-NEW.md"); const at = whole.indexOf("\n## Version 0.18.0"); expect(at).toBeGreaterThan(0);
    const md = whole.slice(at);
    const rows = [...md.matchAll(/^\| (\d+) \| (.*) \| (.*) \|$/gm)].map((m) => ({ n: Number(m[1]), en: m[2]!.replace(/\\\|/g, "|"), hi: m[3]!.replace(/\\\|/g, "|") }));
    expect(rows).toHaveLength(46);
    expect(rows.map((r) => r.en)).toEqual(stepwise.rows.map((r) => r.text));
    for (const r of rows) expect(r.hi, r.en).toBe(hindiOf(r.en));
    expect(md).toMatch(/NOT reviewed by a native Hindi reader/);
  });

  test("the list names the lines Attendance leaves in English on purpose: the two notice lines (no Hindi), and the pages need no key for them", () => {
    for (const s of ["Pressing Mark present records the entry in the signed log.", "Pressing Mark present records this e-mail ID as present in this session."]) expect(hasHindi(s), s).toBe(false);
    expect(read("docs/HINDI-NEW.md")).toContain("Pressing Mark present records the entry in the signed log.");
  });
});
