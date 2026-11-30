// Ported from voter-list test/attendance-round7.test.ts (A7): sections 1 to 3, the parts that read the API and the sheet. One block per audit finding, numbered as in the source.
//   1 the public session list shows no title or place for a Voter List link
//   2 one e-mail ID marks one person in a session, even on several flats
//   3 the co-organizer's view (CSV, find box, view label)
// Sections 4 and 5 (Hindi, my/your words) are A10 (written at the end of this slice: see the notes above each). The page tests of section 3, all of section 6 and the voter page header were added in A9 (at the end of this file). See TEST-MAP.md. Assertions are the source's; what changed is the set-up (the harness
// stands in for the Voter List), the column names, and the cases that A6 or the schema made impossible (said where they are).
import { describe, expect, test } from "bun:test";
import * as EM from "../src/error-messages";
import { zipStored } from "../src/vendor/zip";
import { enrolVoter, keyOf, makeHarness, newList, SEED, waiting } from "./harness";
import { ALLOWED_SENTENCE, callLiterals, pageTexts, possessivesIn, read, sentences, stringLiterals } from "./scan";
import { CONSENT_ANY, HI_CONSENT, HI_POSSESSIVE, hasHindi, hi, hindiConsentHits, hindiOf, reviewBlocks } from "./hindi-helpers";
import { PAGES_HTML, PAGES_JSON, SCANNED_CODE } from "./wording-files";
import { FULL_LINE, LIMITED_LINE, LOAD_FAILED, MANY_FLATS_LINE, TRY_AGAIN, httpErr, retryButtons, runPage, tick } from "./page-run";

// ------------------------------------------------------------------------------------------------------------------ a list with one e-mail ID on two flats
const START = Date.UTC(2026, 11, 5, 12, 30); // 2026-12-05T18:00 in India
async function society() {
  const h = await makeHarness(); const { jar, sid, slug } = await newList(h);
  await enrolVoter(h, slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample", mobile: "9000000201" });
  await enrolVoter(h, slug, "bharat@sample.example", { unit: "B-2", name: "Bharat Sample", mobile: "9000000202" });
  await enrolVoter(h, slug, "family@sample.example", { unit: "C-3", name: "Chitra Family", mobile: "9000000203" }); // one e-mail ID on two flats
  await enrolVoter(h, slug, "family@sample.example", { unit: "D-4", name: "Dev Family", mobile: "9000000204" });
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, jar);
  const coJar = await h.staff("co@sample.example");
  const idOf = (unit: string) => keyOf(h, sid, { unit });
  return { h, jar, coJar, sid, slug, a1: idOf("A-1"), c3: idOf("C-3"), d4: idOf("D-4") };
}
type S = Awaited<ReturnType<typeof society>>;
const mk = (s: S, mode: string, extra: object = {}) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode, ...extra }, s.jar);
const marks = (s: S) => (s.h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get() as { n: number }).n;

// ------------------------------------------------------------------------------------------------------------------ 1
describe("1. the public session list of a Voter List link", () => {
  test("a visitor who is not signed in sees the time, how, state and counts, but no title and no place", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    for (const url of [`/api/v/${s.slug}/attendance`, `/api/v/${s.slug}/attendance/${id}`]) {
      const r = await s.h.call("GET", url); expect(r.status).toBe(200);
      for (const word of ["Annual meeting", "Club house"]) expect(r.text, url).not.toContain(word);
      const one = r.json.sessions ? r.json.sessions[0] : r.json.session;
      expect(one).toMatchObject({ id, startsAt: "2026-12-05T18:00", mode: "online", modeText: "Online", status: "open", counts: { eligible: 4, present: 0 } });
      expect(one).not.toHaveProperty("title"); expect(one).not.toHaveProperty("place");
      expect(String(r.headers.get("vary")).toLowerCase(), url).toContain("cookie"); // the answer can differ by who asks, so no cache may mix them up
    }
  });

  test("signed in with a code but not on the list: still no title and no place", async () => {
    const s = await society(); await mk(s, "online");
    // changed (A6): a stranger cannot sign in at all, so "signed in but not on the list" is the person who is on the file but may not attend (the seed person of the harness)
    const stranger = await s.h.member(s.slug, SEED.emailId);
    const r = await s.h.call("GET", `/api/v/${s.slug}/attendance`, undefined, stranger);
    expect(r.status).toBe(200); expect(r.text).not.toContain("Annual meeting"); expect(r.text).not.toContain("Club house");
  });

  test("a voter who is on the list and signed in for this link sees the title and place; that answer is never cached", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    const v = await s.h.member(s.slug, "asha@sample.example");
    const list = await s.h.call("GET", `/api/v/${s.slug}/attendance`, undefined, v);
    expect(list.json.sessions[0]).toMatchObject({ id, title: "Annual meeting", place: "Club house" });
    const one = await s.h.call("GET", `/api/v/${s.slug}/attendance/${id}`, undefined, v);
    expect(one.json.session).toMatchObject({ title: "Annual meeting", place: "Club house" });
    for (const r of [list, one]) { const cc = String(r.headers.get("cache-control")); expect(cc).toContain("no-store"); expect(cc).not.toContain("public"); expect(String(r.headers.get("vary")).toLowerCase()).toContain("cookie"); }
    // what is shown to everyone stays shown to everyone
    expect(list.json.sessions[0].counts).toEqual({ eligible: 4, present: 0 });
  });

  test("being verified for another list does not unlock this one", async () => {
    const s = await society(); await mk(s, "online");
    const other = await newList(s.h, { email: "organizer2@sample.example" });
    await enrolVoter(s.h, other.slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample", mobile: "9000000201" });
    await s.h.call("POST", `/api/lists/${other.sid}/records/decide`, { items: await waiting(s.h, other.sid, other.jar), decision: "approve" }, other.jar);
    const ashaThere = await s.h.member(other.slug, "asha@sample.example"); // verified, and on the list, but on the other list
    const r = await s.h.call("GET", `/api/v/${s.slug}/attendance`, undefined, ashaThere);
    expect(r.status).toBe(200); expect(r.text).not.toContain("Annual meeting");
  });

  // (a list made from an uploaded sheet showed its titles here until round 8; it now follows the Voter List: see test/attendance-round8.test.ts, block 1)

  test("the staff pages still see every title and place", async () => {
    const s = await society(); await mk(s, "in_person");
    for (const jar of [s.jar, s.coJar]) expect((await s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions`, undefined, jar)).json.sessions[0]).toMatchObject({ title: "Annual meeting", place: "Club house" });
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2
describe("2. one e-mail ID marks one person in a session, even when it is on more than one flat", () => {
  const here = (s: S, id: string, jar: object, voterId?: string) => s.h.call("POST", `/api/v/${s.slug}/attendance/${id}/here`, voterId ? { voterId } : {}, jar);
  /** A mark written straight into the database, for the tests that prove the DATABASE refuses it: the session's snapshot and the person's flat are read from the rows. */
  const rawMark = (s: S, session: string, key: string, method: string, who: string) => {
    const x = s.h.raw.query("SELECT list_id, snapshot_id FROM att_sessions WHERE id = ?").get(session) as { list_id: string; snapshot_id: string };
    const unit = (s.h.raw.query("SELECT unit FROM att_people WHERE snapshot_id = ? AND person_key = ?").get(x.snapshot_id, key) as { unit: string }).unit;
    return s.h.raw.query("INSERT INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (?, ?, ?, ?, ?, ?, 1, ?)").run(session, x.list_id, x.snapshot_id, key, method, who, unit);
  };

  test("the second flat of the same e-mail ID is refused with a plain message, and nothing is written", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    s.h.clock.now = START - 10 * 60_000;
    const f = await s.h.member(s.slug, "family@sample.example");
    expect((await s.h.call("GET", `/api/v/${s.slug}/attend/me`, undefined, f)).json.rows).toHaveLength(2);
    expect((await here(s, id, f, s.c3)).status).toBe(200);
    const second = await here(s, id, f, s.d4);
    expect(second.status).toBe(409); expect(second.json.code).toBe("one_per_email"); expect(second.json.error).toBe(EM.ERR.onePerEmail);
    expect(marks(s)).toBe(1);
    expect(s.h.raw.query("SELECT person_key FROM att_marks").get()).toEqual({ person_key: s.c3 });
    // the same flat again is still the old answer
    expect((await here(s, id, f, s.c3)).json.code).toBe("already_present");
  });

  test("the message explains the rule and the way out, in plain words", () => {
    const m = EM.ERR.onePerEmail as string;
    expect(typeof m).toBe("string");
    expect(m).toContain("one person"); expect(m).toContain("more than one flat"); expect(m).toContain("Organizer or a co-organizer");
    expect(possessivesIn(m)).toEqual([]);
    for (const g of [EM.ERR.onePerEmail, EM.ERR.alreadyPresent, EM.ERR.closedMeanwhile, EM.ERR.alreadyClosed]) expect(g.length, g).toBeLessThanOrEqual(200); // a guard keeps 200 letters, so a longer message would be cut when two requests meet
  });

  test("the database refuses it too, whatever the code does", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    s.h.clock.now = START - 10 * 60_000;
    const f = await s.h.member(s.slug, "family@sample.example"); await here(s, id, f, s.c3);
    const by = (s.h.raw.query("SELECT marked_by FROM att_marks").get() as { marked_by: string }).marked_by;
    const ins = (method: string, voter: string, who: string) => rawMark(s, id, voter, method, who);
    expect(() => ins("email", s.d4, by)).toThrow(); // the same e-mail ID, another flat
    expect(() => ins("email", s.d4, "p_someoneelse")).not.toThrow(); // another e-mail ID is another person
    expect(() => ins("organizer", s.a1, by)).not.toThrow(); // a team member marks many people: the rule is for e-mail marks only
  });

  test("two requests at the same moment still give one mark", async () => {
    const s = await society(); const id = (await mk(s, "online")).json.session.id;
    s.h.clock.now = START - 10 * 60_000;
    const f = await s.h.member(s.slug, "family@sample.example");
    const both = await Promise.all([here(s, id, f, s.c3), here(s, id, f, s.d4)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 409)!.json.error).toBe(EM.ERR.onePerEmail);
    expect(marks(s)).toBe(1);
  });

  test("two requests for the same flat at the same moment keep the old answer, already marked present, for an e-mail ID on one flat and for one on two flats", async () => {
    const s = await society(); const one = (await mk(s, "online")).json.session.id, two = (await mk(s, "online", { title: "Second meeting" })).json.session.id;
    s.h.clock.now = START - 10 * 60_000;
    const a = await s.h.member(s.slug, "asha@sample.example"), f = await s.h.member(s.slug, "family@sample.example");
    for (const both of [await Promise.all([here(s, one, a), here(s, one, a)]), await Promise.all([here(s, two, f, s.c3), here(s, two, f, s.c3)])]) {
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(both.find((r) => r.status === 409)!.json.error).toBe(EM.ERR.alreadyPresent); // not the one-person message: it is the same person, pressed twice
    }
    expect(marks(s)).toBe(2);
  });

  test("the team is not held to the e-mail rule: an Organizer who is also on the list and marked themselves by e-mail code can still mark other people", async () => {
    const s = await society();
    // changed: the Organizer is on the list BEFORE the session is made, because a session keeps the list it was made on (PLAN-AT1 M7); a newer file does not add anyone to an older session
    await enrolVoter(s.h, s.slug, "organizer@sample.example", { unit: "E-5", name: "Eshan Organizer", mobile: "9000000205" });
    await s.h.call("POST", `/api/lists/${s.sid}/records/decide`, { items: await waiting(s.h, s.sid, s.coJar), decision: "approve" }, s.coJar); // a reviewer cannot approve their own record, so the co-organizer does
    const id = (await mk(s, "online")).json.session.id;
    const e5 = keyOf(s.h, s.sid, { unit: "E-5" });
    s.h.clock.now = START - 10 * 60_000;
    expect((await here(s, id, await s.h.member(s.slug, "organizer@sample.example"))).status).toBe(200); // by e-mail code
    const org = await s.h.staff("organizer@sample.example"); const team = (voterId: string) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId }, org);
    expect((await team(s.a1)).status).toBe(200); expect((await team(s.c3)).status).toBe(200); // as the Organizer, more than one
    expect((await team(e5)).json.code).toBe("already_present");
    expect(marks(s)).toBe(3);
  });

  test("the team can still mark the other flat; another session allows one mark again; other e-mail IDs are not affected", async () => {
    const s = await society(); const one = (await mk(s, "online")).json.session.id, two = (await mk(s, "online", { title: "Second meeting" })).json.session.id;
    s.h.clock.now = START - 10 * 60_000;
    const f = await s.h.member(s.slug, "family@sample.example"), a = await s.h.member(s.slug, "asha@sample.example");
    expect((await here(s, one, f, s.c3)).status).toBe(200);
    expect((await here(s, two, f, s.d4)).status).toBe(200); // another session, one more mark
    expect((await here(s, one, a)).status).toBe(200); // someone else
    const co = await s.h.staff("co@sample.example"); // a new sign-in: the clock moved on
    expect((await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${one}/mark`, { voterId: s.d4 }, co)).status).toBe(200);
    expect(marks(s)).toBe(4);
  });

  test("the same-moment close and the already-closed answers come from the one message list", () => {
    expect(EM.ERR.closedMeanwhile).toBe("This session was closed at the same moment."); expect(EM.ERR.alreadyClosed).toBe("This session is already closed.");
    const src = read("src/attendance.ts");
    expect(callLiterals(src, /guard(?:Exists|Changed)/)).not.toContain("This session was closed at the same moment.");
    expect(sentences(callLiterals(src, /guard(?:Exists|Changed)/))).toEqual([]); // no message text of its own in the guards
  });
  // (migration 0012 can run twice: dropped, 0012 is folded into migrations/0001_core.sql; the schema tests of A4 cover the one-self-mark index)
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe("3. the co-organizer's view: CSV, find box and the page", () => {
  const detail = (s: S, id: string, jar: object, find = "") => s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${id}?find=${encodeURIComponent(find)}`, undefined, jar);
  const csvOf = (s: S, id: string, jar: object) => s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${id}/sheet.csv`, undefined, jar);

  test("the session says which view it is: full for the Organizer, limited for a co-organizer", async () => {
    const s = await society(); const id = (await mk(s, "in_person")).json.session.id;
    expect((await detail(s, id, s.jar)).json.view).toBe("full");
    expect((await detail(s, id, s.coJar)).json.view).toBe("limited");
  });

  test("the co-organizer's sheet is the limited view and says so in its column names and file name; the Organizer's sheet is as before", async () => {
    const s = await society(); const id = (await mk(s, "in_person")).json.session.id;
    const full = await csvOf(s, id, s.jar), limited = await csvOf(s, id, s.coJar);
    const head = (t: string) => t.split("\r\n")[0];
    expect(head(full.text)).toBe("Flat / House / Member ID,Name,E-mail ID,Present,Marked how,Marked at");
    expect(full.headers.get("content-disposition")).toContain('filename="attendance-sheet.csv"');
    expect(full.text).toContain("Asha Sample,asha@sample.example");
    expect(head(limited.text)).toBe("Flat / House / Member ID,Name (partly hidden),E-mail ID (partly hidden),Present,Marked how,Marked at");
    expect(limited.headers.get("content-disposition")).toContain('filename="attendance-sheet-limited.csv"');
    for (const hidden of ["Asha Sample", "asha@sample.example", "Bharat Sample", "family@sample.example", "Chitra", "Dev Family"]) expect(limited.text).not.toContain(hidden);
    expect(limited.text.trim().split("\r\n")).toHaveLength(5); // the head and the four people, as before
    const trail = s.h.raw.query("SELECT entry_json FROM audit_entries WHERE type = 'attendance.sheet_exported' ORDER BY seq").all() as { entry_json: string }[];
    expect(trail.map((r) => JSON.parse(r.entry_json).payload.full)).toEqual([true, false]); // the signed log records which view each download was
  });

  test("a co-organizer finds a person by flat or member ID only, not by name; the Organizer can use both", async () => {
    const s = await society(); const id = (await mk(s, "in_person")).json.session.id;
    expect((await detail(s, id, s.coJar, "asha")).json.people).toEqual([]); // typing a name must not show which row holds it
    expect((await detail(s, id, s.coJar, "sample")).json.people).toEqual([]);
    const byFlat = (await detail(s, id, s.coJar, "A-1")).json.people; expect(byFlat).toHaveLength(1); expect(byFlat[0].unit).toBe("A-1"); expect(byFlat[0].name).not.toContain("Asha Sample");
    expect((await detail(s, id, s.jar, "asha")).json.people.map((p: any) => p.unit)).toEqual(["A-1"]);
    expect((await detail(s, id, s.jar, "A-1")).json.people).toHaveLength(1);
  });
  // (the four tests that run the page on a fake page were added in A9: see "3. the co-organizer's view: the page" at the end of this file)
});

// ------------------------------------------------------------------------------------------------------------------ 4
// A10: the whole of section 4, with the Hindi file (public/assets/lang/hi.js). The helpers that read the file and scan it for consent words moved to test/hindi-helpers.ts (the source wrote them in this file).
// Changed from the source (TEST-MAP.md): the "reviewed, not a consent line" exemption list is gone (none of those Voter List lines is in this file; the scan runs with no exemption);
// the files the messages are read from are this repo's (src/vendor/importer.ts, xlsx.ts, csv.ts; auth.ts; audit.ts; router.ts for the entry point); and a new test reads EVERY file that builds a message for the pages.
/** The page texts this round adds (the pages are checked against these exact words in the tests above and below). */
const PAGE_TEXTS_ADDED = [LIMITED_LINE, FULL_LINE, MANY_FLATS_LINE, LOAD_FAILED, TRY_AGAIN];
/** Messages that were built in other files (the sign-in code and the signed log) and had no Hindi line. */
const CODE_LIMIT_HOUR = "Several codes were sent to this e-mail ID already. Please check the inbox (and the spam folder), or try again in an hour.";
const CODE_LIMIT_DAY = "This e-mail ID has had all its codes for today. Please try again tomorrow.";
const CONFLICT = "Someone else changed this at the same moment. Please look again and try once more.";
/** The files that build a message a person can meet on the pages or in an answer to them, one by one (a file that is not here is not scanned: the list is pinned by a test below). */
const MESSAGE_FILES = ["src/attendance.ts", "src/audit.ts", "src/auth.ts", "src/intake.ts", "src/mail.ts", "src/roster.ts", "src/router.ts", "src/snapshot.ts", "src/team.ts", "src/time.ts", "src/vendor/csv.ts", "src/vendor/importer.ts", "src/vendor/xlsx.ts"] as const;
/** Sentence-like literals that are not for a page: SQL that ends in a question mark, and the how-to text written INTO the template file. */
const NOT_A_MESSAGE = (s: string) => /^(SELECT|INSERT|UPDATE|DELETE) /.test(s) || /^HOW TO FILL:/.test(s);
/** A message with a value inside, written for a sample value: a ${...} becomes 7 (the number patterns take it; so do the ones that take any text). */
const withSample = (s: string) => s.replace(/\$\{[^}]*\}/g, "7");

describe("4. Hindi for the texts the server builds", () => {
  test("the one list of server-built texts holds the modes, the upload reasons, the country names and every message, and each has Hindi", () => {
    const texts = EM.SERVER_TEXTS as readonly string[];
    expect(Array.isArray(texts)).toBe(true);
    for (const t of [...Object.values(EM.MODE_WORDS), ...Object.values(EM.ROSTER_WHY), ...Object.keys(EM.COUNTRY_TZ), ...EM.UPLOAD_ERRORS, ...EM.NO_CONTACT, ...EM.ERROR_MESSAGES]) expect(texts, t).toContain(t);
    expect(texts.length).toBeGreaterThan(80);
    expect(texts.filter((t) => !hasHindi(t))).toEqual([]);
  });

  test("the mode texts the session views carry (modeText) are the ones in the list, each with its own Hindi", async () => {
    const s = await society();
    for (const mode of ["in_person", "online", "offline"] as const) {
      const made = await mk(s, mode); expect(made.json.session.modeText).toBe(EM.MODE_WORDS[mode]);
      expect(hasHindi(EM.MODE_WORDS[mode]), mode).toBe(true); expect(hindiOf(EM.MODE_WORDS[mode])).toMatch(/[ऀ-ॿ]/);
    }
  });

  test("a server message that is built in another file cannot slip in without Hindi: upload errors, code limits, conflicts, guards", () => {
    const upload = ["src/vendor/importer.ts", "src/vendor/xlsx.ts", "src/vendor/csv.ts"].flatMap((f) => sentences(callLiterals(read(f), /new Error/, true)));
    expect(upload.length).toBeGreaterThan(10);
    for (const m of upload) { expect(EM.SERVER_TEXTS, m).toContain(m); expect(hasHindi(m), m).toBe(true); }
    const limits = sentences(callLiterals(read("src/auth.ts"), /rateLimit/)); expect(limits).toEqual([]);   // changed: this repo's rateLimit calls take their words from two names (tooMany, tooManyToday), checked on the next line
    const authSentences = sentences(stringLiterals(read("src/auth.ts"))); expect(authSentences).toEqual(expect.arrayContaining([CODE_LIMIT_HOUR, CODE_LIMIT_DAY]));
    const signedLog = sentences(callLiterals(read("src/audit.ts"), /new HttpError/)); expect(signedLog).toContain(CONFLICT);
    for (const m of [CODE_LIMIT_HOUR, CODE_LIMIT_DAY, ...signedLog]) { expect(EM.SERVER_TEXTS, m).toContain(m); expect(hasHindi(m), m).toBe(true); }
    // the entry point builds a message itself (not through HttpError): a failure on our side, which the retry screen shows
    const own = sentences(callLiterals(read("src/router.ts"), /json/)); expect(own).toContain(EM.ERROR_MESSAGES.find((m) => m.startsWith("Something went wrong on our side"))!);
    for (const m of own) { expect(EM.SERVER_TEXTS, m).toContain(m); expect(hasHindi(m), m).toBe(true); }
  });

  test("EVERY sentence that the files which build messages write has Hindi: the signed file coming in (intake, snapshot), team, sign-in, mail, upload and the sheet reader (new in A10; with a value inside, the Hindi is a pattern)", () => {
    expect(MESSAGE_FILES.length).toBe(13);
    const found: string[] = []; const missing: string[] = [];
    for (const f of MESSAGE_FILES) {
      for (const raw of sentences(stringLiterals(read(f), true))) {
        if (NOT_A_MESSAGE(raw)) continue;
        // the one message with a word chosen by the caller (the title, the place, the name) has its own pattern
        const candidates = /^Please do not write phone numbers/.test(raw) ? EM.NO_CONTACT : [withSample(raw)];
        for (const m of candidates) { found.push(m); if (!hasHindi(m)) missing.push(f + ": " + m); }
      }
    }
    expect(found.length).toBeGreaterThan(110);
    expect(missing).toEqual([]);
    // the five messages that are built from values by a function (the refusal for "Allowed to attend") are checked with real values in the next test
  });

  test("the refusal of an upload for 'Allowed to attend' has Hindi for every sentence it can be made of, with one row or many, and says nothing in English", () => {
    const samples: [number[], number[], string[]][] = [
      [[3], [], []], [[3, 4, 5], [], []], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [], []], [[], [7, 9], []], [[], [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18], []],
      [[], [], ["Allowed to attend", "Attend ok"]], [[2], [5, 6], ["Allowed to attend", "Attend ok", "Can attend", "Attendance allowed", "fifth"]], [[40, 41], [3, 4], ["A", "B"]],
    ];
    for (const [u, c, h] of samples) {
      const en = EM.attendRefusal(u, c, h)!; expect(typeof en, JSON.stringify([u, c, h])).toBe("string");
      expect(hasHindi(en), en).toBe(true);
      const out = hindiOf(en);
      expect(out, en).toMatch(/[ऀ-ॿ]/); expect(out, en).not.toBe(en);
      expect(/undefined|NaN|\[object|\$\{/.test(out), out).toBe(false);
      expect(/[A-Za-z]{4,}/.test(out.replace(/Allowed to attend|Attend ok|Can attend|Attendance allowed|fifth|Yes|No|Excel/g, "")), "English left in: " + out).toBe(false);
      // the row numbers and the heading names are in the Hindi, as given
      for (const n of [...u.slice(0, 10), ...c.slice(0, 10)]) expect(out, String(n)).toContain(String(n));
      if (u.length > 10) expect(out).toContain("और " + (u.length - 10) + " अन्य");
      expect(HI_CONSENT.test(out), out).toBe(false);
    }
    expect(EM.attendRefusal([], [], [])).toBeNull();
    // a changed English sentence is not matched, so it shows in English (never a raw key)
    expect(hasHindi(EM.attendRefusal([3], [], [])!.replace("Please correct it.", "Please fix it."))).toBe(false);
  });

  test("the messages a person meets when a title, place or list name holds a phone number have Hindi", async () => {
    const s = await society(); const post = (b: object) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { startsAt: "2026-12-05T18:00", mode: "online", title: "Meeting", ...b }, s.jar);
    const bad = [(await post({ title: "Call 9876543210" })).json.error, (await post({ place: "Ring 9876543210" })).json.error];
    const jar = await s.h.staff("solo@sample.example");
    bad.push((await s.h.call("POST", "/api/attendance/rosters", { title: "List 9876543210", format: "paste", text: "x" }, jar)).json.error);
    expect(bad).toEqual(["the title", "the place", "the name"].map((w) => `Please do not write phone numbers or e-mail IDs in ${w}.`));
    for (const m of bad) { expect(EM.SERVER_TEXTS, m).toContain(m); expect(hasHindi(m), m).toBe(true); }
  });

  test("the count in the sessions table (3 of 10) and the country names show in Hindi", () => {
    expect(hindiOf("3 of 10")).toBe("10 में से 3");
    for (const c of Object.keys(EM.COUNTRY_TZ)) { expect(hasHindi(c), c).toBe(true); expect(hindiOf(c)).toMatch(/[ऀ-ॿ]/); }
  });

  test("the Hindi is real Hindi, not the English again", () => {
    for (const t of EM.SERVER_TEXTS as readonly string[]) if (!/^(Excel|CSV)$/.test(t)) { const h = hindiOf(t); expect(h, t).not.toBe(t); expect(h, t).toMatch(/[ऀ-ॿ]/); }
    for (const t of PAGE_TEXTS_ADDED) { expect(hasHindi(t), t).toBe(true); expect(hindiOf(t)).toMatch(/[ऀ-ॿ]/); }
  });

  test("no Hindi on a consent line: none of the added lines is about the Terms, agreeing, accepting, rules or permission, and the notice still has none", () => {
    const added = [...PAGE_TEXTS_ADDED, ...(EM.SERVER_TEXTS as readonly string[])];
    for (const t of added) { expect(/terms|agree|accept|consent|By pressing/i.test(t), t).toBe(false); expect(HI_CONSENT.test(hindiOf(t)), t).toBe(false); }
    for (const t of ["By pressing Mark present, the entry is recorded under the", "By pressing Mark present, this e-mail ID is recorded as present under the", "Terms and Conditions",
      "Pressing Mark present records the entry in the signed log.", "Pressing Mark present records this e-mail ID as present in this session."]) expect(hasHindi(t), t).toBe(false);
  });

  test("the Hindi consent scan catches each of its words: a Hindi line with any one of them fails the scan", () => {
    const words = ["सहमति", "सहमत", "शर्तें", "नियम", "स्वीकार", "अनुमति"]; // consent, agree, conditions, rule, accept, permission
    for (const w of words) {
      expect(HI_CONSENT.test(w), w).toBe(true);
      expect(hindiConsentHits({ words: { "A plain English line": `यह एक सीधी पंक्ति है, इसमें ${w} है।` }, patterns: [] }), w).toEqual(["A plain English line"]); // in a value
      expect(hindiConsentHits({ words: { [`Hindi key ${w}`]: "A plain value" }, patterns: [] }), w).toEqual([`Hindi key ${w}`]); // in a key
      const writes = new Function("x", `return "कुछ ${w} " + x;`) as (x: string) => string; // the word is in the function's own text, as in hi.js
      expect(hindiConsentHits({ words: {}, patterns: [[/^Some (.+)$/, writes]] }), w).toEqual(["/^Some (.+)$/"]); // in what a pattern writes
    }
    // planted: a pattern whose source text holds no consent word but whose output does (built from pieces and a table); the old source-text scan misses it, the executing scan finds it
    const table: Record<string, string> = { a: "सह" + "मति" };
    const planted = (x: string) => ["यह", table.a, x].join(" ");
    expect(CONSENT_ANY.test(planted.toString()), "source text alone shows nothing").toBe(false);
    expect(hindiConsentHits({ words: {}, patterns: [[/^Planted (.+)$/, planted]] })).toEqual(["/^Planted (.+)$/"]);
    expect(hindiConsentHits({ words: {}, patterns: [[/^Planted (.+)$/, (x: string) => "यह सीधी पंक्ति " + x]] })).toEqual([]); // a clean pattern passes
    expect(hindiConsentHits({ words: {}, patterns: [[/^Two (.+) and (.+)$/, (a: string, b: string) => table.a + a + b]] })).toEqual(["/^Two (.+) and (.+)$/"]); // every group gets a sample
    expect(hindiConsentHits({ words: { "Terms and Conditions": "x" }, patterns: [] })).toEqual(["Terms and Conditions"]); // the English words still count
    expect(hindiConsentHits({ words: { "A plain English line": "यह एक सीधी पंक्ति है।" }, patterns: [] })).toEqual([]);
    // changed from the source: no line is exempt any more. A Hindi line of the Voter List about the right to vote ("not allowed to vote") would be a hit here, and none is in this file
    expect(hindiConsentHits({ words: { "As the list stands now, you are not allowed to vote.": "सूची की मौजूदा स्थिति के अनुसार, आपको वोट देने की अनुमति नहीं है।" }, patterns: [] })).toHaveLength(1);
  });

  test("no Hindi key or value anywhere in hi.js is about the Terms, agreeing, accepting, rules or permission, so a Hindi consent line for any page cannot slip in", () => {
    for (const sample of ["By pressing Mark present, this e-mail ID is recorded", "Terms and Conditions", "I agree to the Terms", "You agree to this", "Your consent", "सहमति दें", "शर्तें", "नियम पढ़ें", "स्वीकार करें", "अनुमति दें"]) expect(CONSENT_ANY.test(sample), sample).toBe(true);
    expect(hindiConsentHits(hi)).toEqual([]);
    // the whole text of the file too (comments included), so a consent word cannot hide in a comment that a later edit turns into a line
    expect(HI_CONSENT.test(read("public/assets/lang/hi.js"))).toBe(false);
  });

  test("the English keys of hi.js have no my / mine / your / yours apart from the one allowed sentence, and no Hindi value has a personal possessive", () => {
    expect(possessivesIn("Please give your name.").length).toBeGreaterThan(0); // the scanner sees a planted key
    const keys = [...Object.keys(hi.words), ...hi.patterns.map(([re]) => re.source)];
    expect(keys.filter((k) => possessivesIn(k).length)).toEqual([]);
    expect(Object.values(hi.words).filter((v) => HI_POSSESSIVE.test(v))).toEqual([]);
  });

  test("a fault inside the sheet reader or the decoder shows That file could not be read, never its own words; the reader's own messages still show, each with Hindi", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const post = (b: object) => h.call("POST", "/api/attendance/rosters", { title: "List", format: "xlsx", dryRun: true, ...b }, jar);
    const te = new TextEncoder();
    // changed (A8 fix round 1): the source's crafted workbook (a sheet id of "((", which the source's reader put into a regular expression and so made the ENGINE answer in its own English words) no longer makes a fault:
    // the reader now compares the id as plain text, finds no such sheet and says so in its own words, which are in the list (checked below). The fault that remains possible is a character reference that is no character:
    // "&#x110000;" in a cell makes the engine refuse it, and that must still show only "That file could not be read."
    const faulty = zipStored([
      { name: "xl/workbook.xml", data: te.encode('<workbook><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>') },
      { name: "xl/_rels/workbook.xml.rels", data: te.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
      { name: "xl/worksheets/sheet1.xml", data: te.encode('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&#x110000;</t></is></c></row></sheetData></worksheet>') },
    ]);
    const oldCrafted = zipStored([ // the source's own crafted workbook
      { name: "xl/workbook.xml", data: te.encode('<workbook><sheets><sheet name="S" r:id="(("/></sheets></workbook>') },
      { name: "xl/_rels/workbook.xml.rels", data: te.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
    ]);
    const noSheet = await post({ base64: Buffer.from(oldCrafted).toString("base64") }); expect(noSheet.status).toBe(400); expect(noSheet.json.error).toBe("The first sheet of the Excel file could not be found."); expect(EM.UPLOAD_ERRORS).toContain(noSheet.json.error);
    for (const base64 of ["@@@@", Buffer.from(faulty).toString("base64")]) { const r = await post({ base64 }); expect(r.status, base64.slice(0, 8)).toBe(400); expect(r.json.code).toBe("bad_file"); expect(r.json.error).toBe(EM.ERR.badFile); }
    const own = await post({ base64: "AAAA" }); expect(own.json.error).toBe("This does not look like an Excel (.xlsx) file."); expect(EM.UPLOAD_ERRORS).toContain(own.json.error); expect(hasHindi(own.json.error)).toBe(true);
    // the two size messages A8 adds in front of the reader are in the same list, so they are shown as they are written, and each has a Hindi line (written in A10)
    for (const m of ["This Excel file is larger than 8 MB. Please split the list.", "This file is larger than 3 MB. Please split the list."]) { expect(EM.UPLOAD_ERRORS).toContain(m); expect(hasHindi(m), m).toBe(true); }
    expect(hasHindi(EM.ERR.badFile)).toBe(true);
  });

  test("the lists of lines for a native Hindi reader hold every Hindi line the server builds that this file did not carry over: each text in the code is in exactly one list, or is a source line not on either", () => {
    const src = read("public/assets/lang/hi.js");
    const [carried, written] = [reviewBlocks(src)[0]!, reviewBlocks(src)[1]!];
    const known = new Set([...PAGE_TEXTS_ADDED, EM.ERR.onePerEmail, EM.ERR.closedMeanwhile, EM.ERR.alreadyClosed, CODE_LIMIT_HOUR, CODE_LIMIT_DAY, CONFLICT, ...EM.UPLOAD_ERRORS, ...EM.NO_CONTACT, ...Object.keys(EM.COUNTRY_TZ), "3 of 10"]);
    expect(known.size).toBe(43);   // 5 page texts, 6 messages built in the sign-in code and the log, 19 from the sheet reader and the upload (5 are new in A10), 3 for a phone number or e-mail ID, 9 countries, "3 of 10"
    const inWritten = [...known].filter((t) => written.rows.some((r) => r.text === t));
    const inCarried = [...known].filter((t) => carried.rows.some((r) => r.text === t));
    expect(inWritten.length + inCarried.length).toBe(known.size); // each in exactly one list (the lists share no line: test/hindi.test.ts)
    expect(inWritten).toHaveLength(5);
    expect(carried.rows).toHaveLength(38); expect(inCarried).toHaveLength(38);
    expect(new Set(carried.rows.map((r) => r.text)).size).toBe(38);
    for (const r of [...carried.rows, ...written.rows]) expect(hasHindi(r.text), "listed but no Hindi: " + r.text).toBe(true);
    expect(src).toContain("NEEDS NATIVE REVIEW (version 0.3.3"); expect(src).toContain("NEEDS NATIVE REVIEW (version 0.15.0)"); // a later version that adds Hindi lines opens its own block
    expect(/native/i.test(src)).toBe(true);
  });

  test("the pages use exactly the added page texts, and every one of them is in the page script", () => {
    const src = read("public/assets/attendance.js") + read("public/assets/attend.js");
    for (const t of PAGE_TEXTS_ADDED) expect(src, t).toContain(JSON.stringify(t));
  });
});

// ------------------------------------------------------------------------------------------------------------------ 5
describe("5. my / mine / your / yours in text the server builds", () => {
  test("the scanner finds each word, ignores other words, and allows only the one exact sentence", () => {
    for (const bad of ["Please give your name.", "My record", "That one is mine.", "Yours truly", "YOUR list", "text ${x ? 'your' : 'the'}"]) expect(possessivesIn(bad).length, bad).toBeGreaterThan(0);
    for (const ok of ["Determine the number.", "Mining is fine", "You can add a name.", "Their list", "A yourself-free sentence about the yourselves", ALLOWED_SENTENCE, "Please. " + ALLOWED_SENTENCE + " Thanks."]) expect(possessivesIn(ok), ok).toEqual([]);
    for (const near of ["Copy this link and paste in your AI to work", "Copy this link and paste in your AI.", "copy this link and paste in your ai to work.", ALLOWED_SENTENCE + " Then your turn."]) expect(possessivesIn(near).length, near).toBeGreaterThan(0);
  });

  test("the literal scanner reads template literals properly, so a word inside ${ } cannot hide", () => {
    expect(stringLiterals('const a = "x y"; // "your c"\n/* "mine" */ const b = `t ${ok ? "your" : "the"} u`; const c = \'z\';')).toEqual(expect.arrayContaining(["x y", "your", "the", "t   u", "z"]));
    expect(possessivesIn(stringLiterals("const m = `Hello ${ok ? 'your' : 'the'} list`;").join(" "))).toEqual(["your"]);
  });

  test("no source file or page that builds text for people has one: src, functions, dev server, scripts, scripts of the pages and the pages (the list of files is written out in test/wording-files.ts and checked against the folders in test/wording.test.ts)", () => {
    const found: string[] = [];
    for (const f of SCANNED_CODE) for (const lit of stringLiterals(read(f))) if (possessivesIn(lit).length) found.push(f + ": " + lit.slice(0, 80));
    for (const f of PAGES_HTML) for (const t of pageTexts(read(f))) if (possessivesIn(t).length) found.push(f + ": " + t.replace(/\s+/g, " ").slice(0, 80));
    // the release notes are served at /version.json, so every text in the JSON files of public/ is read too
    const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
    for (const f of PAGES_JSON) for (const t of strings(JSON.parse(read(f)))) if (possessivesIn(t).length) found.push(f + ": " + t.slice(0, 80));
    expect(PAGES_JSON).toContain("public/version.json");
    expect(SCANNED_CODE).toContain("src/intake.ts");   // its three messages with "your" and "yours" were reworded in A10 (CHANGELOG 0.15.0)
    expect(found).toEqual([]);
  });

  // A11: the source's test "the notes the team reads have none: KNOWLEDGE.md, CHANGELOG.md, ASSUMPTIONS.md and README.md". Changed: the list also holds SECURITY.md, MIGRATION-MAP.md and the two new
  // notes of docs/ (SNAPSHOT-USE.md, OPEN-FINDINGS.md); the other files of docs/ are working papers (HINDI-NEW.md quotes the Hindi lines) and TEST-MAP.md names the test titles, so they are left out.
  // A11 flagged and reworded nine lines (eight of README.md, one of KNOWLEDGE.md): eight said a possessive word about the library's caller, one quoted the words.
  const NOTES = ["README.md", "KNOWLEDGE.md", "CHANGELOG.md", "ASSUMPTIONS.md", "SECURITY.md", "MIGRATION-MAP.md", "docs/SNAPSHOT-USE.md", "docs/OPEN-FINDINGS.md"];
  test("the notes the team reads have none: README, KNOWLEDGE, CHANGELOG, ASSUMPTIONS, SECURITY, MIGRATION-MAP and the two new notes in docs/", () => {
    expect(possessivesIn("Check this against your own rules.\nThe caller's storage.\nMine is not.").length).toBe(2);   // the scan sees a planted line and does not see "the caller's"
    for (const f of NOTES) expect(read(f).split("\n").filter((line) => possessivesIn(line).length), f).toEqual([]);
  });

  test("the live texts have none: every message, the modes, the upload reasons, the countries, the CSV sheets, the e-mailed codes and what the API says", async () => {
    const s = await society(); const sid = (await mk(s, "in_person")).json.session.id;
    const texts: string[] = [...(EM.SERVER_TEXTS as readonly string[])];
    // e-mails: a staff code, a voter code and the invitation to a co-organizer
    for (const r of s.h.raw.query("SELECT subject, body FROM mail_outbox").all() as { subject: string; body: string }[]) texts.push(r.subject, r.body);
    // the two sheets (head and words), the session views
    for (const jar of [s.jar, s.coJar]) texts.push((await s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${sid}/sheet.csv`, undefined, jar)).text);
    texts.push(JSON.stringify((await s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${sid}`, undefined, s.coJar)).json));
    texts.push(JSON.stringify((await s.h.call("GET", "/api/attendance/lists", undefined, s.jar)).json));
    // what the API says to mistakes a person can make
    const jar = await s.h.staff("solo@sample.example");
    const tries: [string, string, unknown, object?][] = [
      ["POST", "/api/auth/start", { email: "nope" }], ["POST", "/api/auth/verify", { email: "a@b.example", code: "000000" }], ["GET", `/api/lists/${s.sid}/attendance/sessions`, undefined],
      ["POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "x" }, s.coJar], ["POST", `/api/lists/${s.sid}/attendance/sessions/${sid}/mark`, { voterId: "nobody" }, s.jar],
      ["POST", "/api/attendance/rosters", { title: "List", format: "paste", text: "nothing here" }, jar], ["POST", "/api/attendance/rosters", { title: "List", format: "paste", text: "Flat / House / Member ID,Name,E-mail ID\nA-1,Asha,\n", dryRun: true }, jar],
      ["GET", `/api/v/${s.slug}/attend/me`, undefined], ["GET", "/api/v/0123456789abcdef/attendance", undefined],
      ["POST", "/api/attendance/lists/from-snapshot", { not: "a file" }, jar], ["POST", `/api/lists/${s.sid}/team`, { email: "co@sample.example" }, s.coJar], ["POST", `/api/lists/${s.sid}/team`, { email: "a@" }, s.jar],
    ];
    for (const [m, p, b, j] of tries) texts.push((await s.h.call(m, p, b, j ?? (p.startsWith("/api/attendance") ? jar : undefined))).text);
    expect(texts.length).toBeGreaterThan(100);
    expect(texts.filter((t) => possessivesIn(t).length)).toEqual([]);
  });
});


// ------------------------------------------------------------------------------------------------------------------ A9: the page tests of sections 3 and 6, and the header
// Ported from the source (TEST-MAP.md): the pages run on the tiny fake page of test/page-run.ts. Changed: the lists the page is given have this repo shape (source, verifySlug).
describe("3. the co-organizer's view: the page", () => {
  // ---- the page (run on a tiny fake page, as in the earlier round tests)
  const OPEN = { id: "att_1", title: "Meeting", status: "open", startsAt: "2026-12-05T18:00", place: "Hall", modeText: "Online", mode: "online", counts: { present: 0, eligible: 2 } };
  async function pageAt(role: "organizer" | "co-organizer", view?: string) {
    const pg = runPage("public/assets/attendance.js", async (_m, p) => {
      if (p === "/api/attendance/lists") return { email: "o@x.com", countries: ["India"], lists: [{ id: "lst_1", name: "L", source: "snapshot", role, verifySlug: "0123456789abcdef" }] };
      if (p.includes("/attendance/sessions/att_1")) return { session: OPEN, people: [{ voterId: "v1", unit: "A-1", name: "Asa", email: "a", present: false }], ...(view ? { view } : {}) };
      if (p.endsWith("/attendance/sessions")) return { sessions: [OPEN] };
      return {};
    });
    await tick(); await tick();
    await pg.find((n) => n.tag === "button" && n.kids.join("") === "Open")[0].attrs.on.click(); await tick();
    return pg;
  }
  test("the page shows the limited view to a co-organizer, and the find box asks for a flat or member ID only", async () => {
    const pg = await pageAt("co-organizer", "limited");
    expect(pg.text()).toContain(LIMITED_LINE); expect(pg.text()).not.toContain(FULL_LINE);
    expect(pg.find((n) => n.tag === "input" && n.attrs.id === "fd")[0].attrs.placeholder).toBe("Flat / House / Member ID");
  });
  test("the page shows the full view to the Organizer, and the find box also takes a name", async () => {
    const pg = await pageAt("organizer", "full");
    expect(pg.text()).toContain(FULL_LINE); expect(pg.text()).not.toContain(LIMITED_LINE);
    expect(pg.find((n) => n.tag === "input" && n.attrs.id === "fd")[0].attrs.placeholder).toBe("Flat / House / Member ID, Name or E-mail ID");
  });
  test("the page follows the view the server names, not the role: when they differ, the server's view is the one shown", async () => {
    expect((await pageAt("organizer", "limited")).text()).toContain(LIMITED_LINE);
    expect((await pageAt("co-organizer", "full")).text()).toContain(FULL_LINE);
  });
  test("when the answer has no view, the page follows the role (a co-organizer is shown the limited view)", async () => {
    expect((await pageAt("co-organizer")).text()).toContain(LIMITED_LINE);
    expect((await pageAt("organizer")).text()).toContain(FULL_LINE);
  });
});

describe("6. a failed first load shows a kind error with a retry, not a stuck Loading", () => {
  const PAGES = [
    { name: "organizer page", file: "public/assets/attendance.js", ok: async (_m: string, p: string) => { if (p === "/api/attendance/lists") throw httpErr(401); return {}; }, drawn: "Send a code", firstPath: "/api/attendance/lists" },
    { name: "voter page", file: "public/assets/attend.js", ok: async (_m: string, p: string) => { if (p.endsWith("/attend/me")) throw httpErr(401); return { list: "Hall list", sessions: [] }; }, drawn: "Hall list", firstPath: "/api/v/abc/attendance" },
  ];
  for (const P of PAGES) for (const status of [500, 503, 404, 403, 0]) {
    test(`${P.name}: a ${status || "dropped connection"} answer shows the kind line and a Try again button; pressing it loads the page`, async () => {
      let failing = true; const calls: string[] = [];
      const pg = runPage(P.file, async (m, p) => { calls.push(m + " " + p); if (failing) throw httpErr(status, status ? "Something went wrong on our side. Nothing was lost; please try again." : "The connection dropped. Nothing was changed. Please try again."); return P.ok(m, p); });
      await tick();
      expect(pg.root.kids.length, "the page is no longer the bare Loading line").toBeGreaterThan(0);
      expect(pg.text()).toContain(LOAD_FAILED);
      expect(pg.text()).toContain(status ? "Something went wrong on our side." : "The connection dropped.");
      const retry = retryButtons(pg); expect(retry).toHaveLength(1); expect(retry[0].attrs.type).toBe("button");
      failing = false; calls.length = 0; await retry[0].attrs.on.click(); await tick();
      expect(calls[0]).toContain(P.firstPath);
      expect(pg.text()).not.toContain(LOAD_FAILED); expect(pg.text()).toContain(P.drawn);
    });
  }

  test("a retry that fails again shows the line and the button again, and a later success loads the page", async () => {
    let fails = 2;
    const pg = runPage("public/assets/attendance.js", async (_m, p) => { if (fails > 0) { fails--; throw httpErr(502); } if (p === "/api/attendance/lists") throw httpErr(401); return {}; });
    await tick(); expect(retryButtons(pg)).toHaveLength(1);
    await retryButtons(pg)[0].attrs.on.click(); await tick(); expect(pg.text()).toContain(LOAD_FAILED); expect(retryButtons(pg)).toHaveLength(1);
    await retryButtons(pg)[0].attrs.on.click(); await tick(); expect(pg.text()).toContain("Send a code");
  });

  test("organizer page: the sessions of the chosen list failing to load also shows the line and the button", async () => {
    let ok = false;
    const pg = runPage("public/assets/attendance.js", async (_m, p) => {
      if (p === "/api/attendance/lists") return { email: "o@x.com", countries: [], lists: [{ id: "lst_1", name: "L", source: "snapshot", role: "organizer", verifySlug: "0123456789abcdef" }] };
      if (p.endsWith("/attendance/sessions")) { if (!ok) throw httpErr(500); return { sessions: [] }; }
      return {};
    });
    await tick(); expect(pg.text()).toContain(LOAD_FAILED); expect(retryButtons(pg)).toHaveLength(1);
    ok = true; await retryButtons(pg)[0].attrs.on.click(); await tick(); expect(pg.text()).not.toContain(LOAD_FAILED); expect(pg.text()).toContain("There is no session yet.");
  });

  test("voter page: the call for this e-mail ID failing (not 401) also shows the line and the button", async () => {
    const pg = runPage("public/assets/attend.js", async (_m, p) => { if (p.endsWith("/attend/me")) throw httpErr(500); return { list: "Hall list", sessions: [] }; });
    await tick(); expect(pg.text()).toContain(LOAD_FAILED); expect(retryButtons(pg)).toHaveLength(1);
  });

  test("a fault in the page itself (not an answer from the server) shows the same kind line and button, without the script's own words", async () => {
    const a = runPage("public/assets/attendance.js", async (_m, p) => (p === "/api/attendance/lists" ? {} : {})); await tick(); // an answer with no lists: the page code trips
    expect(a.text()).toContain(LOAD_FAILED); expect(a.text()).not.toMatch(/undefined|Cannot read|TypeError|is not a function/); expect(retryButtons(a)).toHaveLength(1);
    const v = runPage("public/assets/attend.js", async (_m, p) => (p.endsWith("/attend/me") ? { email: "a@b.com" } : { list: "Hall list" })); await tick();
    expect(v.text()).toContain(LOAD_FAILED); expect(v.text()).not.toMatch(/undefined|Cannot read|TypeError|is not a function/); expect(retryButtons(v)).toHaveLength(1);
  });

  test("the answers that already had their own page are unchanged: 401 opens sign-in, 410 says the list is closed, neither shows the retry", async () => {
    const a = runPage("public/assets/attendance.js", async () => { throw httpErr(401); }); await tick();
    expect(a.text()).toContain("Send a code"); expect(retryButtons(a)).toHaveLength(0);
    const v = runPage("public/assets/attend.js", async () => { throw httpErr(410, "This list has been closed and its details erased."); }); await tick();
    expect(v.text()).toContain("This list has been closed. Nothing can be marked here."); expect(retryButtons(v)).toHaveLength(0); expect(v.errs).toEqual([]);
  });

  test("the error words are plain and kind: no my / your, and the line is in the message list", () => {
    expect(possessivesIn(LOAD_FAILED + " " + TRY_AGAIN)).toEqual([]);
    expect(EM.ERROR_MESSAGES).toContain(LOAD_FAILED);
  });

  test("the voter page explains the one-person rule to an e-mail ID that is on more than one flat, and not to one that is on a single flat", async () => {
    const api = (rows: object[]) => async (_m: string, p: string) => {
      if (p.endsWith("/attend/me")) return { email: "a@b.com", rows };
      return { list: "Hall list", sessions: [{ id: "att_1", title: "Meeting", place: "Hall", mode: "online", modeText: "Online", status: "open", startsAt: "2026-12-05T18:00" }] };
    };
    const two = runPage("public/assets/attend.js", api([{ voterId: "v1", unit: "A-1" }, { voterId: "v2", unit: "B-2" }])); await tick();
    expect(two.text()).toContain(MANY_FLATS_LINE);
    const one = runPage("public/assets/attend.js", api([{ voterId: "v1", unit: "A-1" }])); await tick();
    expect(one.text()).not.toContain(MANY_FLATS_LINE); expect(one.text()).toContain("Mark present");
  });
});

// ------------------------------------------------------------------------------------------------------------------ found while checking the pages in a browser (not one of the six findings)
describe("the voter page header", () => {
  test("a signed-in voter sees the e-mail ID and a Sign out button, not the names of page parts (replaceChildren takes children, not an array)", async () => {
    const calls: unknown[][] = [];
    const errs: string[] = [];
    const el = (tag: string, attrs: any = {}, ...kids: any[]) => ({ tag, attrs: attrs || {}, kids: kids.flat(9), addEventListener() {}, append(...k: any[]) { (this as any).kids.push(...k.flat(9)); } });
    const root: any = { kids: [] as any[], replaceChildren(...k: any[]) { this.kids = k.flat(9); } };
    const who: any = { replaceChildren(...k: unknown[]) { calls.push(k); } }; // as in a real page: the arguments are kept as given, an array is NOT unpacked
    const api = async (_m: string, p: string) => (p.endsWith("/attend/me") ? { email: "a@b.com", rows: [{ voterId: "v1", unit: "A-1" }] } : { list: "Hall list", sessions: [] });
    const VL: any = { el, api, toast() {}, fail: (e: any) => errs.push(String(e)), busy: async (_b: any, f: () => Promise<void>) => f(), captcha: () => ({ node: null, token: () => "t", reset() {} }), err: () => ({ clear() {}, show() {} }), localTime: String, stepbar: () => null, plural: (n: number, a: string) => n + " " + a, stepcards: (steps: any[]) => steps.map((st) => [st.title, st.state === "locked" ? st.lockedNote : st.body()]) };
    new Function("window", "document", "location", "fetch", read("public/assets/attend.js"))({ VL }, { getElementById: (id: string) => (id === "app" ? root : who) }, { pathname: "/attend/abc", hash: "" }, () => { throw new Error("no fetch"); });
    await tick();
    const last = calls[calls.length - 1]!;
    expect(last.some((x) => Array.isArray(x))).toBe(false);
    expect(last.map((x: any) => (typeof x === "string" ? x : x.tag))).toEqual(["span", " ", "button"]);
    expect((last[2] as any).kids.join("")).toBe("Sign out"); expect(errs).toEqual([]);
  });
});

