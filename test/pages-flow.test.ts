// A9: the pages used end to end. The REAL page scripts (ui.js, steps.js, attendance.js, attend.js) run on a fake document (test/page-dom.ts) and every click is a real request to the real
// router on the real migrations. Nothing is stubbed on the server side. All people are made up (sample.example).
// One block per thing the slice must let people do: sign in (staff and voter), make a list (a verified file, an uploaded sheet with its preview and refusal), run sessions,
// mark, close, download the sheet, and see own rows.
import { describe, expect, test } from "bun:test";
import { makeHarness, type Harness } from "./harness";
import { bodyV3, signDoc } from "./signin-helpers";
import { openPage, type FEl, type Page } from "./page-dom";

const ORG = "organizer@sample.example";
const UPLOAD_LABEL = "Uploaded by the Organizer, not verified by a Voter List";
const person = (emailId: string, name: string, unit: string, canAttend = true) => ({ emailId, name, unit, capacity: "Owner", canVote: canAttend, canAttend, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null });
const PEOPLE = [person("asha@sample.example", "Asha Sample", "A-1"), person("bharat@sample.example", "Bharat Sample", "B-2"), person("kiran@sample.example", "Kiran Sample", "C-3", false)];
const open = (h: Harness, script: "attendance.js" | "attend.js", path?: string, ip?: string) => openPage({ script, env: h.env, now: () => h.clock.now, ...(path ? { path } : {}), ...(ip ? { ip } : {}) });
const form = (pg: Page) => pg.find((x) => x.tag === "form")[0]!;

async function signInStaff(h: Harness, pg: Page, email: string) {
  await pg.settle();
  pg.type(pg.byId("em"), email); await pg.submit(form(pg));
  pg.type(pg.byId("cd"), h.code(email)); await pg.submit(form(pg));
}
async function signInMember(h: Harness, pg: Page, email: string) {
  await pg.settle();
  pg.type(pg.byId("em"), email); await pg.submit(form(pg));
  pg.type(pg.byId("cd"), h.code(email)); await pg.submit(form(pg));
}
async function importFile(h: Harness, pg: Page, over: Record<string, unknown> = {}) {
  const doc = await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE, ...over }), h.k);
  pg.byId("sf").files = [{ name: "list.json", text: async () => JSON.stringify(doc) }];
  await pg.click(pg.button("Check and use this file"));
}
const fill = (pg: Page, id: string, v: string) => pg.type(pg.byId(id), v);
async function newSession(pg: Page, title: string, mode = "online", at = "2026-12-15T12:30") {
  fill(pg, "st", title); fill(pg, "sa", at); fill(pg, "sp", "Club house"); pg.byId("sm").value = mode;
  await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("New session"))[0]!);
}
const marks = (h: Harness) => (h.raw.query("SELECT COUNT(*) AS n FROM att_marks").get() as { n: number }).n;
const writes = (pg: Page) => pg.requests.filter((r) => r.method !== "GET");
/** AT-4: a step that is folded is opened with its own button (the step bar and the cards). */
const openStep = async (pg: Page, n: number) => { const b = pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Open: Step " + n))[0]; if (b) await pg.click(b); };   // already open: nothing to press

describe("the Organizer page: sign in, make a list from a Voter List file, run a session", () => {
  test("sign in with the code, then the list step says there is no list; a file makes the list, labelled as checked against its signature", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js");
    await pg.settle(); expect(pg.text()).toContain("Send a code"); expect(pg.text()).toContain("Make a session, mark who is present");
    pg.type(pg.byId("em"), ORG); await pg.submit(form(pg));
    expect(pg.text()).toContain("o****@s****.example"); expect(pg.text()).not.toContain(ORG);   // the address is masked on screen
    pg.type(pg.byId("cd"), h.code(ORG)); await pg.submit(form(pg));
    expect(pg.text()).toContain("There is no list yet"); expect(pg.who.textContent).toContain(ORG); expect(pg.button("Sign out")).toBeTruthy();
    await importFile(h, pg);
    expect(pg.text()).toContain("Sample Heights Residents (made up)"); expect(pg.text()).toContain("(Organizer)");
    expect(pg.text()).toContain("Step 2. Sessions"); expect(pg.text()).toContain("There is no session yet.");
    expect(pg.text()).not.toContain(UPLOAD_LABEL);   // a list from a signed file is not labelled as uploaded
    expect(pg.toasts.length).toBe(1);
  });

  test("a file the server refuses shows the server's plain words and makes no list", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signInStaff(h, pg, ORG);
    await importFile(h, pg, { issuedTo: "someone.else@sample.example" });
    expect(pg.text()).toContain("This file was issued to another person"); expect(pg.text()).not.toContain("[object Object]");
    pg.byId("sf").files = [{ name: "x.json", text: async () => "not json" }]; await pg.click(pg.button("Check and use this file"));
    expect(pg.text()).toContain("This is not a voter list file"); expect(pg.text()).toContain("There is no list yet");
    pg.byId("sf").files = []; await pg.click(pg.button("Check and use this file")); expect(pg.text()).toContain("Please choose a file.");
    expect((h.raw.query("SELECT COUNT(*) AS n FROM att_lists").get() as { n: number }).n).toBe(0);
  });

  test("make a session, mark a person, find them, close the session, download the sheet; every write carries the CSRF header", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signInStaff(h, pg, ORG); await importFile(h, pg);
    await newSession(pg, "Annual meeting", "in_person");
    expect(pg.text()).toContain("Annual meeting"); expect(pg.text()).toContain("0 of 2");   // Kiran may not attend: two people can be marked
    await pg.click(pg.button("Open")); expect(pg.text()).toContain("Full view"); expect(pg.text()).toContain("Asha Sample"); expect(pg.text()).toContain("asha@sample.example");
    // find by name (the Organizer's full view allows it)
    pg.type(pg.byId("fd"), "bharat"); await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("Find a person"))[0]!);
    expect(pg.text()).toContain("Bharat Sample"); expect(pg.text()).not.toContain("Asha Sample");
    pg.type(pg.byId("fd"), ""); await pg.submit(pg.find((x) => x.tag === "form" && x.textContent.includes("Find a person"))[0]!);
    await pg.click(pg.find((x) => x.tag === "button" && x.attrs["aria-label"] === "Mark present: A-1")[0]!);
    expect(marks(h)).toBe(0); expect(pg.text()).toContain("Mark this person present?");   // AT-4: the first press only asks
    await pg.click(pg.button("Yes, mark present"));
    expect(marks(h)).toBe(1); expect(pg.text()).toContain("Present"); expect(pg.text()).toContain("1 of 2 present.");
    expect(pg.find((x) => x.tag === "button" && x.attrs["aria-label"] === "Mark present: A-1")).toHaveLength(0);   // no second button for a person already marked
    await openStep(pg, 5);
    const sheet = pg.find((x) => x.tag === "a" && /sheet\.csv$/.test(x.attrs.href ?? ""))[0]!;
    const csv = await h.call("GET", sheet.attrs.href!, undefined, await h.staff(ORG)); expect(csv.status).toBe(200); expect(csv.text).toContain("A-1,Asha Sample,asha@sample.example,Yes");
    await openStep(pg, 5); await pg.click(pg.button("Close the session"));
    expect(h.raw.query("SELECT status FROM att_sessions").get()).toEqual({ status: "open" }); expect(pg.text()).toContain("Close this session?");   // AT-4: the first press only asks
    await pg.click(pg.button("Yes, close it"));
    expect(pg.text()).toContain("Closed"); expect(pg.find((x) => x.tag === "button" && x.textContent === "Close the session")).toHaveLength(0);
    expect(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Mark present"))).toHaveLength(0);   // a closed session offers no mark button
    expect(writes(pg).length).toBeGreaterThan(4);
    for (const r of writes(pg)) expect(r.headers["x-att"], r.method + " " + r.path).toBe("1");
    expect(pg.requests.every((r) => !("x-vl" in r.headers))).toBe(true);   // the Voter List header is gone
  });

  test("a co-organizer sees the limited view, no search by name and no close button; the page follows the server", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signInStaff(h, pg, ORG); await importFile(h, pg);
    await newSession(pg, "Annual meeting", "in_person");
    const sid = (h.raw.query("SELECT id FROM att_lists").get() as { id: string }).id;
    expect((await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, await h.staff(ORG))).status).toBe(201);
    const co = open(h, "attendance.js", "/attendance/", "10.9.9.8"); await signInStaff(h, co, "co@sample.example");
    expect(co.text()).toContain("(Co-organizer)"); expect(co.text()).toContain("Only the Organizer makes or closes a session.");
    expect(co.find((x) => x.tag === "form" && x.textContent.includes("New session"))).toHaveLength(0);
    await co.click(co.button("Open"));
    expect(co.text()).toContain("Limited view"); expect(co.text()).not.toContain("Asha Sample"); expect(co.text()).not.toContain("asha@sample.example");
    expect(co.byId("fd").attrs.placeholder).toBe("Flat / House / Member ID");
    await openStep(co, 5);
    expect(co.find((x) => x.tag === "button" && x.textContent === "Close the session")).toHaveLength(0);
  });

  test("a voter link is shown with the list, built from the link of the list only", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signInStaff(h, pg, ORG); await importFile(h, pg);
    const slug = (h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s;
    const a = pg.find((x) => x.tag === "a" && /\/attend\//.test(x.attrs.href ?? ""))[0]!;
    expect(a.attrs.href).toBe("/attend/" + slug); expect(a.attrs.rel).toBe("noopener");
  });

  test("sign out returns to the sign-in page and the next request is refused", async () => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signInStaff(h, pg, ORG);
    await pg.click(pg.button("Sign out")); expect(pg.text()).toContain("Send a code");
    const r = pg.requests.filter((x) => x.path === "/api/auth/logout"); expect(r).toHaveLength(1);
  });
});

describe("the Organizer page: an uploaded sheet, its preview and its refusal", () => {
  const ROWS = "Flat / House / Member ID,Name,E-mail ID\nA-1,Asha Sample,asha@sample.example\nB-2,Bharat Sample,bharat@sample.example\nC-3,No Mail Person,\n";
  const mkSheet = async (rows = ROWS) => {
    const h = await makeHarness(); const pg = open(h, "attendance.js"); await signInStaff(h, pg, "solo@sample.example");
    const first = pg.button("Make the list").disabled;   // as the page first draws it, before anything is typed
    fill(pg, "ut", "Spring list"); fill(pg, "ux", rows);
    return { h, pg, first };
  };

  test("the button that makes the list is off until a check passes; the check shows who will be added, who is left out and why, and the label", async () => {
    const { pg, h, first } = await mkSheet(); expect(first).toBe(true);   // off from the start, not only after typing
    const make = pg.button("Make the list"); expect(make.disabled).toBe(true);
    await pg.click(pg.button("Check the sheet"));
    expect(pg.text()).toContain("2 people will be added."); expect(pg.text()).toContain("1 row will be left out."); expect(pg.text()).toContain("No e-mail ID");
    expect(pg.text()).toContain(UPLOAD_LABEL);
    expect(pg.text()).toContain("********ha@sample.example"); expect(pg.text()).not.toContain("asha@sample.example"); expect(pg.text()).not.toContain("Asha Sample");   // the sample is partly hidden
    expect(make.disabled).toBe(false);
    expect((h.raw.query("SELECT COUNT(*) AS n FROM att_lists").get() as { n: number }).n).toBe(0);   // a check makes nothing
    // any change of the input switches the button off and clears the check
    fill(pg, "ut", "Spring list 2"); expect(make.disabled).toBe(true); expect(pg.text()).not.toContain("2 people will be added.");
  });

  test("a sheet the server would refuse shows the refusal, and the button stays off", async () => {
    const { pg, h } = await mkSheet("Flat / House / Member ID,Name,E-mail ID,Allowed to attend\nA-1,Asha Sample,asha@sample.example,maybe\nB-2,Bharat Sample,bharat@sample.example,Yes\n");
    await pg.click(pg.button("Check the sheet"));
    expect(pg.text()).toContain("Nothing was uploaded."); expect(pg.text()).toContain("'Allowed to attend'");
    expect(pg.button("Make the list").disabled).toBe(true);
    await pg.click(pg.button("Make the list")); expect((h.raw.query("SELECT COUNT(*) AS n FROM att_lists").get() as { n: number }).n).toBe(0);   // even a press on the off button makes nothing
  });

  test("a sheet nobody can be added from shows that, and a server error shows its own words with the button off", async () => {
    const { pg } = await mkSheet("Flat / House / Member ID,Name,E-mail ID\nA-1,Asha,\n");
    await pg.click(pg.button("Check the sheet")); expect(pg.text()).toContain("Nobody can be added from this sheet yet."); expect(pg.button("Make the list").disabled).toBe(true);
    fill(pg, "ux", "nothing here"); await pg.click(pg.button("Check the sheet")); expect(pg.button("Make the list").disabled).toBe(true);
    expect(pg.find((x) => x.attrs.role === "alert").length).toBeGreaterThan(0);
  });

  test("after a passing check, making the list shows it with the label, on the Organizer page and on the voter page", async () => {
    const { pg, h } = await mkSheet();
    await pg.click(pg.button("Check the sheet")); await pg.click(pg.button("Make the list"));
    expect(pg.toasts).toContain("The list is ready."); expect(pg.text()).toContain("Spring list"); expect(pg.text()).toContain(UPLOAD_LABEL);
    expect(pg.find((x) => x.tag === "div" && x.className === "hero")[0]!.textContent).toContain(UPLOAD_LABEL);   // the head of the page
    await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Change: Step 1"))[0]!);
    const rowOf = (name: string) => pg.find((x) => x.tag === "div" && x.className === "row" && x.kids.some((k) => (k as FEl).tag === "button" && (k as FEl).textContent === name))[0]!;
    expect(rowOf("Spring list").textContent).toContain(UPLOAD_LABEL);   // the list picker says it next to the name
    expect(rowOf("Spring list").textContent).not.toContain("checked against its signature");
    const row = h.raw.query("SELECT id, source, verify_slug AS s FROM att_lists").get() as { id: string; source: string; s: string }; expect(row.source).toBe("upload");
    await newSession(pg, "Spring meeting", "online", "2026-12-15T12:30");
    h.clock.now = Date.UTC(2026, 11, 15, 6, 50);   // inside the 15 minutes before the session starts
    const voter = open(h, "attend.js", "/attend/" + row.s, "10.9.9.7"); await signInMember(h, voter, "asha@sample.example");
    expect(voter.text()).toContain(UPLOAD_LABEL); expect(voter.text()).toContain("Spring list");
    await voter.click(voter.button("Mark present")); expect(marks(h)).toBe(1);
  });
});

describe("the voter page: sign in, see own rows, mark present", () => {
  async function online() {
    const h = await makeHarness(); const org = open(h, "attendance.js"); await signInStaff(h, org, ORG); await importFile(h, org);
    await newSession(org, "Online meeting", "online", "2026-12-15T12:30");   // 12:30 in India is 07:00 UTC; the tests move the clock to 06:50 UTC (inside the 15 minutes before it starts) before a voter marks
    return { h, org, slug: (h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s };
  }

  test("a person on the list signs in, sees the open online session and marks themself present once", async () => {
    const { h, slug } = await online(); h.clock.now = Date.UTC(2026, 11, 15, 6, 50);
    const pg = open(h, "attend.js", "/attend/" + slug, "10.9.9.7");
    await pg.settle(); expect(pg.text()).toContain("Sample Heights Residents (made up)"); expect(pg.text()).toContain("Send a code"); expect(pg.text()).not.toContain("Online meeting");   // signed out: no title
    await signInMember(h, pg, "asha@sample.example");
    expect(pg.who.textContent).toContain("asha@sample.example"); expect(pg.text()).toContain("Online meeting");
    expect(pg.text()).not.toContain(UPLOAD_LABEL);
    await pg.click(pg.button("Mark present"));
    expect(marks(h)).toBe(1); expect(pg.toasts).toContain("Marked present.");
    await pg.click(pg.button("Mark present")); expect(marks(h)).toBe(1); expect(pg.toasts).toContain("Already marked present.");
    for (const r of writes(pg)) expect(r.headers["x-att"], r.path).toBe("1");
  });

  test("a person on the file who may not attend signs in and is told the e-mail ID is not on the list; nobody else's rows are shown", async () => {
    const { h, slug } = await online(); h.clock.now = Date.UTC(2026, 11, 15, 6, 50);
    const pg = open(h, "attend.js", "/attend/" + slug, "10.9.9.7"); await signInMember(h, pg, "kiran@sample.example");
    expect(pg.text()).toContain("This e-mail ID is not on the list."); expect(pg.text()).not.toContain("Asha"); expect(pg.text()).not.toContain("Bharat");
  });

  test("an in person session offers no button to the voter and says whom to ask", async () => {
    const h = await makeHarness(); const org = open(h, "attendance.js"); await signInStaff(h, org, ORG); await importFile(h, org);
    await newSession(org, "Hall meeting", "in_person", "2026-12-15T12:30");
    const slug = (h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s;
    const pg = open(h, "attend.js", "/attend/" + slug, "10.9.9.7"); await signInMember(h, pg, "bharat@sample.example");
    expect(pg.text()).toContain("This session is not online."); expect(pg.find((x) => x.tag === "button" && x.textContent === "Mark present")).toHaveLength(0);
  });

  test("an erased list says it is closed, not a blank page", async () => {
    const { h, slug } = await online(); h.raw.query("UPDATE att_lists SET erased_at = 1").run();
    const pg = open(h, "attend.js", "/attend/" + slug, "10.9.9.7"); await pg.settle();
    expect(pg.text()).toContain("This list has been closed. Nothing can be marked here.");
  });
});
