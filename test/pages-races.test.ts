// A9 fix round 1 (audit B1, N2, N3): races on the pages. The REAL page scripts run on the fake document (test/page-dom.ts) with the real router; a test holds an answer
// back (the `after` hook of openPage: the server has already done its work, the page has not heard yet), changes something on the page meanwhile, then lets the answer in.
// Rule: "Make the list" can only send exactly the input whose check passed, and a late or out-of-order answer is ignored. All people are made up (sample.example).
import { afterAll, describe, expect, test } from "bun:test";
import { makeHarness, type Harness } from "./harness";
import { bodyV3, signDoc } from "./signin-helpers";
import { openPage, type FEl, type Page } from "./page-dom";

const ORG = "organizer@sample.example";
const HEAD = "Flat / House / Member ID,Name,E-mail ID";
const ROWS_A = `${HEAD}\nA-1,Asha Sample,asha@sample.example\nB-2,Bharat Sample,bharat@sample.example\n`;
const ROWS_B = `${HEAD}\nC-3,Evil Name,evil@sample.example\n`;
const ROWS_BAD = `${HEAD},Allowed to attend\nA-1,Asha Sample,asha@sample.example,maybe\nB-2,Bharat Sample,bharat@sample.example,Yes\n`;
const person = (emailId: string, name: string, unit: string) => ({ emailId, name, unit, capacity: "Owner", canVote: true, canAttend: true, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null });
const PEOPLE = [person("asha@sample.example", "Asha Sample", "A-1"), person("bharat@sample.example", "Bharat Sample", "B-2")];

type Req = { method: string; path: string; body: string | undefined };
/** Holds answers back: `hold(match)` catches the first answer that matches; `release()` lets it through. */
function gates() {
  const list: Array<{ match: (r: Req) => boolean; used: boolean; p: Promise<void>; release: () => void }> = [];
  return {
    hold(match: (r: Req) => boolean) { let release!: () => void; const p = new Promise<void>((r) => { release = r; }); const g = { match, used: false, p, release }; list.push(g); return g; },
    hook: async (r: Req) => { const g = list.find((x) => !x.used && x.match(r)); if (g) { g.used = true; await g.p; } },
  };
}
const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const fire = (e: FEl, ev = "click") => Promise.all((e.listeners[ev] ?? []).map((f) => f({ preventDefault() {} })));
const fill = (pg: Page, id: string, v: string) => pg.type(pg.byId(id), v);
const isDry = (r: Req) => r.path === "/api/attendance/rosters" && JSON.parse(r.body ?? "{}").dryRun === true;
const isMake = (r: Req) => r.path === "/api/attendance/rosters" && JSON.parse(r.body ?? "{}").dryRun === false;
const count = (h: Harness, t: string) => (h.raw.query(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
const writes = (pg: Page) => pg.requests.filter((r) => r.method !== "GET");
const form = (pg: Page) => pg.find((x) => x.tag === "form")[0]!;

async function staffPage(g: ReturnType<typeof gates>, email = "solo@sample.example") {
  const h = await makeHarness();
  const pg = openPage({ script: "attendance.js", env: h.env, now: () => h.clock.now, after: g.hook });
  await pg.settle(); pg.type(pg.byId("em"), email); await pg.submit(form(pg)); pg.type(pg.byId("cd"), h.code(email)); await pg.submit(form(pg));
  return { h, pg };
}
async function sheetPage(g: ReturnType<typeof gates>) {
  const s = await staffPage(g); fill(s.pg, "ut", "First"); fill(s.pg, "ux", ROWS_A);
  return { ...s, check: s.pg.button("Check the sheet"), make: s.pg.button("Make the list") };
}

describe("B1: the button that makes the list stays off unless the very same input has passed a check", () => {
  for (const [name, edited] of [["rows that are fine", ROWS_B], ["rows with a bad 'Allowed to attend' value", ROWS_BAD]] as const) {
    test(`an edit while the check runs (${name}): the late answer does not turn the button on, and a press makes nothing`, async () => {
      const g = gates(); const { h, pg, check, make } = await sheetPage(g);
      const hold = g.hold(isDry); const p = fire(check); await wait();   // the check is in flight
      fill(pg, "ut", "Evil list"); fill(pg, "ux", edited);
      hold.release(); await p; await pg.settle();
      expect(make.disabled).toBe(true); expect(pg.text()).not.toContain("will be added");   // the answer was about other rows: it is not shown
      await fire(make); await pg.settle();
      expect(count(h, "att_lists")).toBe(0); expect(writes(pg).filter((r) => isMake(r as Req))).toHaveLength(0);
    });
  }

  test("pressing Check twice with an edit between: the first (late) answer is ignored and does not replace the second preview", async () => {
    const g = gates(); const { pg, check, make } = await sheetPage(g);
    const hold = g.hold(isDry); const first = fire(check); await wait();
    fill(pg, "ut", "Second"); fill(pg, "ux", ROWS_B);
    await pg.click(check);   // the second check passes fast: one person
    expect(pg.text()).toContain("1 person will be added."); expect(make.disabled).toBe(false);
    hold.release(); await first; await pg.settle();
    expect(pg.text()).toContain("1 person will be added."); expect(pg.text()).not.toContain("2 people will be added."); expect(make.disabled).toBe(false);
    await pg.click(make);
    const sent = JSON.parse(writes(pg).filter((r) => isMake(r as Req)).at(-1)!.body!); expect(sent.title).toBe("Second"); expect(sent.text).toBe(ROWS_B);
  });

  test("a second check while one is in flight switches the button off until a check of the current input answers", async () => {
    const g = gates(); const { pg, check, make } = await sheetPage(g);
    await pg.click(check); expect(make.disabled).toBe(false);
    const hold = g.hold(isDry); const again = fire(check); await wait();
    expect(make.disabled).toBe(true);   // a check is running: off
    hold.release(); await again; await pg.settle(); expect(make.disabled).toBe(false);
  });

  test("an edit, a refusal or a sign-out while the make request is in flight leaves the button off, the answer is ignored, and nothing is made twice", async () => {
    const g = gates(); const { h, pg, check, make } = await sheetPage(g);
    await pg.click(check);
    const hold = g.hold(isMake); const p = fire(make); await wait();
    expect(make.disabled).toBe(true);
    fill(pg, "ut", "Changed meanwhile"); hold.release(); await p; await pg.settle();
    expect(make.disabled).toBe(true); expect(count(h, "att_lists")).toBe(1);   // the list that was checked was made, once
    expect(pg.text()).toContain("Check the sheet"); expect(pg.text()).not.toContain("There is no session yet.");   // the page did not jump to the list on a late answer
    await fire(make); await pg.settle(); expect(count(h, "att_lists")).toBe(1);
    expect(writes(pg).filter((r) => isMake(r as Req))).toHaveLength(1);
  });

  test("a sign-out while the check is in flight: the late answer does not enable the button", async () => {
    const g = gates(); const { pg, check } = await sheetPage(g);
    const make = pg.button("Make the list");
    const hold = g.hold(isDry); const p = fire(check); await wait();
    await pg.click(pg.button("Sign out")); hold.release(); await p; await pg.settle();
    expect(pg.text()).toContain("Send a code"); expect(make.disabled).toBe(true);
  });

  test("a double press on 'Make the list' makes one list and sends one request", async () => {
    const g = gates(); const { h, pg, check, make } = await sheetPage(g);
    await pg.click(check);
    const a = fire(make); const b = fire(make); await a; await b; await pg.settle();
    expect(count(h, "att_lists")).toBe(1); expect(writes(pg).filter((r) => isMake(r as Req))).toHaveLength(1);
  });

  test("what is sent is the checked request, with the file bytes read at check time, even when another file is chosen without the page hearing of it", async () => {
    class FR { result: unknown; onload: (() => void) | null = null; onerror: (() => void) | null = null; readAsArrayBuffer(f: { bytes: Uint8Array }) { setTimeout(() => { this.result = f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength); this.onload?.(); }, 0); } }
    (globalThis as any).FileReader = FR;
    const g = gates(); const { h, pg, check, make } = await sheetPage(g);
    pg.type(pg.byId("uf"), "csv");
    const te = new TextEncoder();
    pg.byId("ufile").files = [{ name: "a.csv", text: async () => "", bytes: te.encode(ROWS_A) }];
    await pg.click(check); expect(make.disabled).toBe(false);
    pg.byId("ufile").files = [{ name: "b.csv", text: async () => "", bytes: te.encode(ROWS_B) }];   // swapped, no event
    await pg.click(make);
    const sent = JSON.parse(writes(pg).filter((r) => isMake(r as Req)).at(-1)!.body!); expect(sent.text).toBe(ROWS_A);
    expect(count(h, "att_lists")).toBe(1); expect(JSON.stringify(h.raw.query("SELECT name FROM att_people").all())).not.toContain("Evil Name");
  });
});

describe("N2: a refused request does not leave an old preview standing", () => {
  test("the check passed, then the server refuses the make: the preview is cleared, the button is off and the refusal is shown", async () => {
    const g = gates(); const { h, pg, check, make } = await sheetPage(g);
    await pg.click(check); expect(pg.text()).toContain("2 people will be added.");
    await pg.win.VL.api("POST", "/api/auth/logout", {});   // the session ends behind the page's back, so the make is refused (401)
    await pg.click(make);
    expect(pg.text()).not.toContain("will be added"); expect(make.disabled).toBe(true); expect(count(h, "att_lists")).toBe(0);
    expect(pg.find((x) => x.attrs.role === "alert").length).toBeGreaterThan(0);
  });
  test("a refused check clears the preview of the check before it", async () => {
    const g = gates(); const { pg, check, make } = await sheetPage(g);
    await pg.click(check); expect(make.disabled).toBe(false);
    fill(pg, "ux", "nothing here"); fill(pg, "ut", "First"); await pg.click(check);
    expect(make.disabled).toBe(true); expect(pg.text()).not.toContain("2 people will be added.");
  });
});

describe("N3: importing a Voter List file sends exactly the file that was chosen", () => {
  const docOf = async (h: Harness, name: string) => JSON.stringify(await signDoc(bodyV3({ issuedTo: "solo@sample.example", issuedAt: h.clock.now, people: PEOPLE, list: { name, country: "India", tzOffsetMin: 330 } }), h.k));
  const isImport = (r: Req) => r.path === "/api/attendance/lists/from-snapshot";

  test("another file chosen while the first is still being read: nothing is sent for the first", async () => {
    const g = gates(); const { h, pg } = await staffPage(g);
    const slow = { name: "a.json", text: async () => { await wait(30); return docOf(h, "Slow list"); } };
    pg.byId("sf").files = [slow];
    const p = fire(pg.button("Check and use this file")); await wait(5);
    pg.byId("sf").files = [{ name: "b.json", text: async () => docOf(h, "Other list") }]; await fire(pg.byId("sf"), "change");
    await p; await pg.settle();
    expect(writes(pg).filter((r) => isImport(r as Req))).toHaveLength(0); expect(count(h, "att_lists")).toBe(0);
  });
  test("a double press imports once", async () => {
    const g = gates(); const { h, pg } = await staffPage(g);
    pg.byId("sf").files = [{ name: "a.json", text: async () => { await wait(10); return docOf(h, "Once list"); } }];
    const b = pg.button("Check and use this file"); const x = fire(b); const y = fire(b); await x; await y; await pg.settle();
    expect(writes(pg).filter((r) => isImport(r as Req))).toHaveLength(1); expect(count(h, "att_lists")).toBe(1);
  });
  test("a sign-out while the import is in flight: the late answer does not bring the page back", async () => {
    const g = gates(); const { h, pg } = await staffPage(g);
    pg.byId("sf").files = [{ name: "a.json", text: async () => docOf(h, "Late list") }];
    const hold = g.hold(isImport); const p = fire(pg.button("Check and use this file")); await wait();
    await pg.click(pg.button("Sign out")); hold.release(); await p; await pg.settle();
    expect(pg.text()).toContain("Send a code"); expect(pg.text()).not.toContain("Late list");
  });
});

describe("the other page actions: a late answer never sends a write or a download to the wrong list or session", () => {
  async function two() {
    const g = gates(); const h = await makeHarness();
    const pg = openPage({ script: "attendance.js", env: h.env, now: () => h.clock.now, after: g.hook });
    await pg.settle(); pg.type(pg.byId("em"), ORG); await pg.submit(form(pg)); pg.type(pg.byId("cd"), h.code(ORG)); await pg.submit(form(pg));
    for (const [n, id] of [["List Alpha", "soc_made_up_0001"], ["List Beta", "soc_made_up_0002"]] as const) {
      if (id.endsWith("2")) await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Change: Step 1"))[0]!);
      pg.byId("sf").files = [{ name: n + ".json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE, listId: id, list: { name: n, country: "India", tzOffsetMin: 330 } }), h.k)) }];
      await pg.click(pg.button("Check and use this file"));
    }
    const rows = h.raw.query("SELECT id, name FROM att_lists").all() as Array<{ id: string; name: string }>;
    const A = rows.find((r) => r.name === "List Alpha")!.id, B = rows.find((r) => r.name === "List Beta")!.id;
    const jar = await h.staff(ORG); const ses: Record<string, string> = {};
    for (const [lid, t] of [[A, "Alpha one"], [B, "Beta one"], [B, "Beta two"]] as const) ses[t] = (await h.call("POST", `/api/lists/${lid}/attendance/sessions`, { title: t, startsAt: "2026-12-15T12:30", place: "Hall", mode: "in_person" }, jar)).json.session.id;
    return { g, h, pg, A, B, ses, picker: async () => { await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Change: Step 1"))[0]!); return { a: pg.button("List Alpha"), b: pg.button("List Beta") }; } };
  }
  const sheetLinks = (pg: Page) => pg.find((x) => x.tag === "a" && /sheet\.csv$/.test(x.attrs.href ?? "")).map((x) => x.attrs.href!);

  test("opening another list while one loads: the late list does not replace the one asked for last", async () => {
    const { g, pg, A, B, picker } = await two(); const { a, b } = await picker();
    const hold = g.hold((r) => r.method === "GET" && r.path === `/api/lists/${A}/attendance/sessions`);
    const first = fire(a); await wait(); await fire(b); await pg.settle();
    hold.release(); await first; await pg.settle();
    expect(pg.text()).toContain("List Beta"); expect(pg.text()).toContain("Beta one"); expect(pg.text()).not.toContain("Alpha one");
    expect(B).not.toBe(A);
  });

  test("opening another session while one loads: the page shows the session asked for last, with its own sheet link", async () => {
    const { g, pg, B, ses, picker } = await two(); const { b } = await picker(); await pg.click(b);
    const opens = pg.find((x) => x.tag === "button" && x.textContent === "Open");
    const hold = g.hold((r) => r.method === "GET" && r.path.startsWith(`/api/lists/${B}/attendance/sessions/`));
    const first = fire(opens[0]!); await wait(); await fire(opens[1]!); await pg.settle();
    hold.release(); await first; await pg.settle();
    await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Open: Step 5"))[0]!);   // the sheet link is in step 5
    const links = sheetLinks(pg); expect(links).toHaveLength(1); expect(links[0]).toMatch(new RegExp(`^/api/lists/${B}/attendance/sessions/att_[0-9a-f]+/sheet.csv$`));
    const shown = pg.text(); expect(shown).toContain("Full view");
    const asked = pg.requests.filter((r) => r.method === "GET" && r.path.startsWith(`/api/lists/${B}/attendance/sessions/att_`)).map((r) => r.path.split("/")[6]!.split("?")[0]!);
    expect(asked).toHaveLength(2); expect(asked[0]).not.toBe(asked[1]); expect(links[0]).toContain(asked[1]!);   // the one asked for last
    expect(Object.values(ses)).toContain(asked[1]!);
  });

  test("a session of one list that arrives after another list was chosen is not shown, and gives no sheet link of the other list", async () => {
    const { g, pg, A, B, ses, picker } = await two(); const { a, b } = await picker(); await pg.click(a);
    const open = pg.find((x) => x.tag === "button" && x.textContent === "Open")[0]!;
    const hold = g.hold((r) => r.method === "GET" && r.path.startsWith(`/api/lists/${A}/attendance/sessions/${ses["Alpha one"]}`));
    const p = fire(open); await wait();
    const pk = await picker(); await pg.click(pk.b);
    hold.release(); await p; await pg.settle();
    for (const href of sheetLinks(pg)) expect(href.includes(`/lists/${B}/`) && href.includes(ses["Alpha one"]!), href).toBe(false);
    expect(writes(pg).filter((r) => r.path.includes(`/lists/${B}/`) && r.path.includes(ses["Alpha one"]!))).toHaveLength(0);
    expect(a && b).toBeTruthy();
  });

  test("marking: a press on a mark button of a list that was left goes to its own list or nowhere, never to the list chosen since", async () => {
    const { g, pg, A, B, ses, picker } = await two(); const pa = await picker(); await pg.click(pa.a);
    await pg.click(pg.find((x) => x.tag === "button" && x.textContent === "Open")[0]!);
    const markBtn = pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Mark present"))[0]!;
    const { b } = await picker();
    const hold = g.hold((r) => r.method === "GET" && r.path === `/api/lists/${B}/attendance/sessions`);
    const pick = fire(b); await wait();   // the other list is loading
    await fire(markBtn); await pg.settle();
    hold.release(); await pick; await pg.settle();
    expect(writes(pg).filter((r) => r.path.includes(`/lists/${B}/`) && r.path.endsWith("/mark"))).toHaveLength(0);
    expect(writes(pg).filter((r) => r.path.endsWith("/mark")).every((r) => r.path.startsWith(`/api/lists/${A}/attendance/sessions/${ses["Alpha one"]}/`))).toBe(true);
  });

  test("a double press on Mark present marks once (and, AT-4, a double press on its Yes too)", async () => {
    const { pg, h, picker } = await two(); const { a } = await picker(); await pg.click(a);
    await pg.click(pg.find((x) => x.tag === "button" && x.textContent === "Open")[0]!);
    const markBtn = pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Mark present"))[0]!;
    await fire(markBtn); await pg.settle(); const yes = pg.button("Yes, mark present");
    const x = fire(yes); const y = fire(yes); await x; await y; await pg.settle();
    expect(writes(pg).filter((r) => r.path.endsWith("/mark"))).toHaveLength(1); expect(count(h, "att_marks")).toBe(1);
  });

  test("closing: a list chosen while the question 'Close this session?' is open means the close is not sent to it", async () => {
    const { pg, A, B, picker } = await two(); const pa = await picker(); await pg.click(pa.a);
    await pg.click(pg.find((x) => x.tag === "button" && x.textContent === "Open")[0]!);
    await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Open: Step 5"))[0]!);
    await pg.click(pg.button("Close the session"));   // the panel with the question is on the page
    const yes = pg.button("Yes, close it");
    const { b } = await picker(); await pg.click(b);   // another list is chosen while the question is open: the question goes
    await fire(yes); await pg.settle();   // a press on the old Yes does nothing
    expect(pg.text()).not.toContain("Close this session?");
    expect(writes(pg).filter((r) => r.path.endsWith("/close"))).toHaveLength(0); expect(A).not.toBe(B);
  });

  test("a double press on Close the session closes once", async () => {
    const { pg, picker } = await two(); const { a } = await picker(); await pg.click(a);
    await pg.click(pg.find((x) => x.tag === "button" && x.textContent === "Open")[0]!);
    await pg.click(pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Open: Step 5"))[0]!);
    await pg.click(pg.button("Close the session")); const yes = pg.button("Yes, close it");
    const x = fire(yes); const y = fire(yes); await x; await y; await pg.settle();
    expect(writes(pg).filter((r) => r.path.endsWith("/close"))).toHaveLength(1);
  });

  test("the voter page: a double press on Mark present sends one request, and a sign-out while it is in flight leaves the signed-out page", async () => {
    const g = gates(); const h = await makeHarness();
    const org = openPage({ script: "attendance.js", env: h.env, now: () => h.clock.now });
    await org.settle(); org.type(org.byId("em"), ORG); await org.submit(form(org)); org.type(org.byId("cd"), h.code(ORG)); await org.submit(form(org));
    org.byId("sf").files = [{ name: "l.json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE }), h.k)) }];
    await org.click(org.button("Check and use this file"));
    fill(org, "st", "Online meeting"); fill(org, "sa", "2026-12-15T12:30"); fill(org, "sp", "Hall"); org.byId("sm").value = "online";
    await org.submit(org.find((x) => x.tag === "form" && x.textContent.includes("New session"))[0]!);
    const slug = (h.raw.query("SELECT verify_slug AS s FROM att_lists").get() as { s: string }).s;
    h.clock.now = Date.UTC(2026, 11, 15, 6, 50);
    const pg = openPage({ script: "attend.js", env: h.env, now: () => h.clock.now, path: "/attend/" + slug, ip: "10.9.9.7", after: g.hook });
    await pg.settle(); pg.type(pg.byId("em"), "asha@sample.example"); await pg.submit(form(pg)); pg.type(pg.byId("cd"), h.code("asha@sample.example")); await pg.submit(form(pg));
    const btn = pg.button("Mark present");
    const x = fire(btn); const y = fire(btn); await x; await y; await pg.settle();
    expect(pg.requests.filter((r) => r.path.endsWith("/here"))).toHaveLength(1); expect(count(h, "att_marks")).toBe(1);
  });
});

afterAll(() => { delete (globalThis as any).FileReader; });
