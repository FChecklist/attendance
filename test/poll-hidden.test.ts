// 0.19.0: the count refresh rests while the tab is hidden, and what it reads is the counts only.
// The server tests run through the real handler (src/router.ts) on the real migrations; the page tests run the REAL page scripts on the fake document (test/page-dom.ts),
// whose tab can be hidden and shown again. All people are made up (sample.example).
import { describe, expect, test } from "bun:test";
import { enrolVoter, keyOf, makeHarness, newList, removeVoter, waiting, type Harness } from "./harness";
import { openPage, timerHook, type Page } from "./page-dom";
import { bodyV3, signDoc } from "./signin-helpers";

const ORG = "organizer@sample.example";

// ------------------------------------------------------------------------------------------------ the server
async function society(extra = 0) {
  const h = await makeHarness(); const { jar, sid, slug } = await newList(h);
  await enrolVoter(h, slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample" });
  await enrolVoter(h, slug, "bharat@sample.example", { unit: "B-2", name: "Bharat Sample" });
  for (let i = 0; i < extra; i++) await enrolVoter(h, slug, `member${String(i).padStart(3, "0")}@sample.example`, { unit: `M-${String(i).padStart(3, "0")}`, name: `Member ${i} Sample` });
  await h.call("POST", `/api/lists/${sid}/records/decide`, { items: await waiting(h, sid, jar), decision: "approve" }, jar);
  await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, jar);
  const coJar = await h.staff("co@sample.example");
  return { h, jar, coJar, sid, slug, asha: keyOf(h, sid, { email: "asha@sample.example" }), bharat: keyOf(h, sid, { email: "bharat@sample.example" }) };
}
type S = Awaited<ReturnType<typeof society>>;
const mk = async (s: S, mode = "online") => (await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode }, s.jar)).json.session.id as string;
const cnt = (s: S, id: string, jar: any = s.jar) => s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${id}/count`, undefined, jar);
const detail = (s: S, id: string, jar: any = s.jar) => s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${id}`, undefined, jar);
const teamMark = (s: S, id: string, key: string) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/mark`, { voterId: key }, s.jar);
const close = (s: S, id: string) => s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/close`, {}, s.jar);

describe("the count-only route", () => {
  test("it answers the counts and the status of one session and nothing personal, privately (no-store), like the detail route", async () => {
    const s = await society(); const id = await mk(s); await teamMark(s, id, s.asha);
    const r = await cnt(s, id); expect(r.status).toBe(200);
    expect(r.json).toEqual({ id, status: "open", counts: { eligible: 2, present: 1 }, window: { earlyMin: 15, lateMin: 720, earlyFrom: "default", lateFrom: "default" } });
    for (const w of ["Asha", "Bharat", "sample.example", "A-1", "B-2", "Annual meeting", "Club house", "name", "email", "title", "place", "unit", s.asha]) expect(r.text, w).not.toContain(w);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("cache-control")).toBe((await detail(s, id)).headers.get("cache-control"));
  });
  test("the window it answers is the detail route's, as the session's own value and as the list's value, and as the built-in one", async () => {
    const s = await society(); const id = await mk(s);
    const same = async () => { const c = (await cnt(s, id)).json, d = (await detail(s, id)).json; expect(c.window).toEqual(d.window); return c.window; };
    await same();
    await s.h.call("POST", `/api/lists/${s.sid}/attendance/window`, { selfMarkEarlyMin: "11", selfMarkLateMin: "30" }, s.jar); expect((await same()).earlyFrom).toBe("list");
    await s.h.call("POST", `/api/lists/${s.sid}/attendance/sessions/${id}/window`, { selfMarkEarlyMin: "7", selfMarkLateMin: "" }, s.jar); const w = await same(); expect(w).toMatchObject({ earlyMin: 7, earlyFrom: "session", lateMin: 30, lateFrom: "list" });
  });
  test("not signed in, a person of another list, a session of another list, and an unknown session are each refused, as the detail route refuses them", async () => {
    const s = await society(); const id = await mk(s); const o2 = await newList(s.h, { email: "second@sample.example" }); const idT = (await s.h.call("POST", `/api/lists/${o2.sid}/attendance/sessions`, { title: "Other", startsAt: "2026-12-05T18:00", place: "x", mode: "online" }, o2.jar)).json.session.id as string;
    const none = await s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${id}/count`); expect(none.status).toBe(401); expect(none.status).toBe((await s.h.call("GET", `/api/lists/${s.sid}/attendance/sessions/${id}`)).status);
    const other = await cnt(s, id, o2.jar); expect(other.status).toBe(404); expect(other.status).toBe((await detail(s, id, o2.jar)).status);
    const wrongList = await cnt(s, idT); expect(wrongList.status).toBe(404);
    expect((await cnt(s, "att_nope")).status).toBe(404);
    const stranger = await s.h.staff("stranger@sample.example"); expect((await cnt(s, id, stranger)).status).toBe(404);
    for (const r of [none, other, wrongList]) expect(r.text).not.toContain("counts");
  });
  test("the role check is the detail route's: a co-organizer may read it, a voter's sign-in may not, and an erased list is refused the same way", async () => {
    const s = await society(); const id = await mk(s);
    expect((await cnt(s, id, s.coJar)).status).toBe(200); expect((await detail(s, id, s.coJar)).status).toBe(200);
    const member = await s.h.member(s.slug, "asha@sample.example");
    const a = await cnt(s, id, member), b = await detail(s, id, member); expect(a.status).toBe(b.status); expect(a.status).toBe(401);
    await s.h.call("POST", `/api/lists/${s.sid}/erase`, {}, s.jar);
    expect((await cnt(s, id)).status).toBe((await detail(s, id)).status);
  });
  test("the numbers equal those of the full read: open and closed, and with people a newer file left out, marked or not", async () => {
    const s = await society(3); const id = await mk(s);
    const same = async () => { const c = (await cnt(s, id)).json, d = (await detail(s, id)).json; expect(c.counts).toEqual(d.session.counts); expect(c.status).toBe(d.session.status); return c.counts; };
    expect(await same()).toEqual({ eligible: 5, present: 0 });
    await teamMark(s, id, s.asha); expect(await same()).toEqual({ eligible: 5, present: 1 });
    await removeVoter(s.h, s.sid, s.asha); await removeVoter(s.h, s.sid, s.bharat);   // a newer file without Asha (marked) and Bharat (not marked)
    expect(await same()).toEqual({ eligible: 4, present: 1 });   // Asha stays (she has a mark), Bharat goes
    await close(s, id); expect(await same()).toEqual({ eligible: 5, present: 1 });   // closed: everyone of its own file
  });
  test("a poll of a list of 1000 is a few small reads and never a list of people; the second look at each row is spared when the session's file is the newest, and the number is the same", async () => {
    const s = await society(); const id = await mk(s);
    const snap = s.h.raw.query("SELECT snapshot_id AS i, list_id AS l FROM att_sessions WHERE id = ?").get(id) as { i: string; l: string };
    const ins = s.h.raw.query("INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, name, can_attend) VALUES (?, ?, ?, 'snapshot', ?, ?, ?, ?, 1)");
    s.h.raw.exec("BEGIN"); for (let i = 0; i < 998; i++) ins.run(snap.l, snap.i, i.toString(16).padStart(64, "0"), "Z-" + i, "z-" + i, `bulk${i}@sample.example`, "Bulk " + i); s.h.raw.exec("COMMIT");
    const log: string[] = []; const real = s.h.env.DB.prepare.bind(s.h.env.DB); (s.h.env.DB as any).prepare = (q: string) => { log.push(q.replace(/\s+/g, " ")); return real(q); };
    let r; try { r = await cnt(s, id); } finally { (s.h.env.DB as any).prepare = real; }
    expect(r.json.counts).toEqual({ eligible: 1000, present: 0 });
    const people = log.filter((q) => /att_people/.test(q)); expect(people).toHaveLength(1);
    expect(people[0]).toMatch(/^SELECT COUNT\(\*\) AS n FROM att_people/); expect(people[0]).not.toMatch(/EXISTS/);   // one counting scan, no look-up per person
    expect(log.filter((q) => /SELECT (p\.|\*)/.test(q) && /att_people/.test(q))).toHaveLength(0);   // no statement fetches a person
    console.log("poll statements for a list of 1000:", log.length, "|", log.map((q) => q.slice(0, 60)).join(" || "));
    // with a newer file the full rule still runs, and gives the same number as the full read
    await removeVoter(s.h, s.sid, s.bharat);
    expect((await cnt(s, id)).json.counts).toEqual((await detail(s, id)).json.session.counts);
  });
});

// ------------------------------------------------------------------------------------------------ the page
const PEOPLE = [
  { emailId: "asha@sample.example", name: "Asha Sample", unit: "A-1", capacity: "Owner", canVote: true, canAttend: true, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null },
  { emailId: "bharat@sample.example", name: "Bharat Sample", unit: "B-2", capacity: "Owner", canVote: true, canAttend: true, weightMilli: 1000, weightBasis: null, arrears: false, proxyFor: null },
];
const form = (pg: Page) => pg.find((x) => x.tag === "form")[0]!;
async function signIn(h: Harness, pg: Page, email: string) { await pg.settle(); pg.type(pg.byId("em"), email); await pg.submit(form(pg)); pg.type(pg.byId("cd"), h.code(email)); await pg.submit(form(pg)); }
const byLabel = (pg: Page, label: string) => pg.find((x) => x.tag === "button" && x.attrs["aria-label"] === label)[0];
async function openIt(pg: Page) { await pg.click(pg.find((x) => x.tag === "button" && x.textContent.trim() === "Open" && !x.attrs["aria-label"])[0]!); }
const step = async (pg: Page, n: number) => { const b = pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Open: Step " + n))[0]; if (b) await pg.click(b); };
/** The session opened and the count step (4) shown. */
const openLive = async (pg: Page) => { await openIt(pg); await step(pg, 4); };
const pages: Page[] = [];   // every page of a test: hidden at its end, so a read still in flight cannot plan a timer in the next test
async function screen(mode = "in_person") {
  const h = await makeHarness(); const pg = openPage({ script: "attendance.js", env: h.env, now: () => h.clock.now }); pages.push(pg); await signIn(h, pg, ORG);
  pg.byId("sf").files = [{ name: "list.json", text: async () => JSON.stringify(await signDoc(bodyV3({ issuedTo: ORG, issuedAt: h.clock.now, people: PEOPLE }), h.k)) }];
  await pg.click(pg.button("Check and use this file"));
  const sid = (h.raw.query("SELECT id FROM att_lists").get() as { id: string }).id;
  const id = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Club house", mode }, await h.staff(ORG))).json.session.id as string;
  const change = pg.find((x) => x.tag === "button" && !!x.attrs["aria-label"]?.startsWith("Change: Step 1"))[0]; if (change) await pg.click(change);
  await pg.click(pg.find((x) => x.tag === "button" && x.textContent.trim() === "Sample Heights Residents (made up)")[0]!);
  return { h, pg, sid, id };
}
/** Take over the 20-second timer of the pages THIS test opens (see `timerHook` in page-dom.ts): `live()` counts the timers that are set and neither fired nor cleared. A page that is not this test's (left open by another test or file) keeps its real timer and is never counted. */
async function withTimers<T>(fn: (t: { live: () => number; fire: () => Promise<void>; last: () => () => unknown }) => Promise<T>): Promise<T> {
  let n = 100; const m = new Map<number, () => unknown>(); let lastFn: () => unknown = () => {};
  timerHook.on = {
    set: (pg, f) => { if (!pages.includes(pg)) return undefined; const i = ++n; m.set(i, f); lastFn = f; return i; },   // only the pages of this test
    clear: (pg, i) => (pages.includes(pg) ? m.delete(i as number) : false),
  };
  try { return await fn({ last: () => lastFn, live: () => m.size, fire: async () => { const e = [...m.entries()].pop(); if (e) { m.delete(e[0]); await e[1](); } } }); } finally { for (const p of pages.splice(0)) { p.setVisible(false); await p.settle(); } timerHook.on = null; }
}
const sessionReads = (pg: Page) => pg.requests.filter((r) => r.method === "GET" && /\/attendance\/sessions\/att_[0-9a-z]+(\/count|\?)/.test(r.path));
const counts = (pg: Page) => sessionReads(pg).filter((r) => r.path.endsWith("/count"));
const fulls = (pg: Page) => sessionReads(pg).filter((r) => !r.path.endsWith("/count"));

describe("the page: a hidden tab rests", () => {
  test("hidden: the waiting timer is cancelled and nothing is sent", async () => {
    await withTimers(async (t) => {
      const { pg } = await screen(); await openLive(pg); expect(t.live()).toBe(1); const before = pg.requests.length;
      pg.setVisible(false); expect(t.live()).toBe(0); await pg.settle(); expect(pg.requests.length).toBe(before);
    });
  });
  test("a timer that still fires while hidden (one already on its way) sends nothing and plans nothing", async () => {
    await withTimers(async (t) => {
      const { pg } = await screen(); await openLive(pg); const late = t.last(); pg.setVisible(false); const before = pg.requests.length;
      await late(); await pg.settle(); expect(pg.requests.length).toBe(before); expect(t.live()).toBe(0);
    });
  });
  test("visible again: exactly one count read at once, then a timer for the next, then every 20 seconds", async () => {
    await withTimers(async (t) => {
      const { pg } = await screen(); await openLive(pg); pg.setVisible(false); const c0 = counts(pg).length;
      pg.setVisible(true); await pg.settle();
      expect(counts(pg).length).toBe(c0 + 1); expect(t.live()).toBe(1);
      await t.fire(); await pg.settle(); expect(counts(pg).length).toBe(c0 + 2); expect(t.live()).toBe(1);
    });
  });
  test("however often the tab flips, there is never more than one timer, and flips in a row send one read", async () => {
    await withTimers(async (t) => {
      const { pg } = await screen(); await openLive(pg);
      for (let i = 0; i < 6; i++) { pg.setVisible(false); expect(t.live()).toBe(0); pg.setVisible(true); pg.setVisible(true); pg.setVisible(false); pg.setVisible(true); expect(t.live()).toBeLessThanOrEqual(1); }
      await pg.settle(); expect(t.live()).toBe(1);
      const before = counts(pg).length; pg.setVisible(false); await pg.settle(); pg.setVisible(true); pg.setVisible(true); pg.setVisible(true); await pg.settle();
      expect(counts(pg).length - before).toBe(1); expect(t.live()).toBe(1);
    });
  });
  test("a session closed while the tab was hidden is noticed when it is shown, and no timer is kept; after sign-out showing the tab starts nothing", async () => {
    await withTimers(async (t) => {
      const { pg, h, sid, id } = await screen("online"); await openLive(pg); pg.setVisible(false); await h.call("POST", `/api/lists/${sid}/attendance/sessions/${id}/close`, {}, await h.staff(ORG));
      pg.setVisible(true); await pg.settle(); expect(pg.text()).toContain("Closed"); expect(t.live()).toBe(0);
      const n = sessionReads(pg).length; pg.setVisible(false); pg.setVisible(true); await pg.settle(); expect(sessionReads(pg).length).toBe(n);
    });
    await withTimers(async (t) => {
      const { pg } = await screen("online"); await openLive(pg); await pg.click(pg.button("Sign out")); expect(t.live()).toBe(0); const n = pg.requests.length;
      pg.setVisible(false); pg.setVisible(true); await pg.settle(); expect(pg.requests.length).toBe(n); expect(t.live()).toBe(0);
    });
  });
});

describe("the page: timers are the test's own", () => {
  test("a page left open by another test or file (it plans and clears its own timers late) is not a timer of this test", async () => {
    const other = await screen(); await openLive(other.pg); pages.splice(pages.indexOf(other.pg), 1);   // not this test's page: it keeps its real timer
    try {
      await withTimers(async (t) => {
        const mine = await screen(); await openLive(mine.pg); expect(t.live()).toBe(1);
        other.pg.setVisible(false); other.pg.setVisible(true); await other.pg.settle();   // the other page reads and plans its next timer now, while this test counts
        expect(t.live()).toBe(1); await t.fire(); await mine.pg.settle(); expect(t.live()).toBe(1);
      });
    } finally { other.pg.setVisible(false); await other.pg.settle(); }
  });
});

describe("the page: the small read, and the rows", () => {
  test("a poll with nothing changed is one count read and no list of people", async () => {
    await withTimers(async (t) => {
      const { pg } = await screen(); await openLive(pg); const f0 = fulls(pg).length, c0 = counts(pg).length;
      await t.fire(); await pg.settle();
      expect(counts(pg).length).toBe(c0 + 1); expect(fulls(pg).length).toBe(f0); expect(t.live()).toBe(1);
    });
  });
  test("after a mark by someone else the full read follows once and the row changes in place; the find box, what was typed and the other nodes stay", async () => {
    await withTimers(async (t) => {
      const { h, pg, sid, id } = await screen(); await openLive(pg); const findBox = pg.byId("fd"); pg.type(findBox, "b"); const btn = byLabel(pg, "Mark present: B-2")!; const live = pg.byId("live");
      const key = (h.raw.query("SELECT person_key AS k FROM att_people WHERE unit = 'B-2'").get() as { k: string }).k;
      await h.call("POST", `/api/lists/${sid}/attendance/sessions/${id}/mark`, { voterId: key }, await h.staff(ORG));
      const f0 = fulls(pg).length; await t.fire(); await pg.settle();
      expect(fulls(pg).length).toBe(f0 + 1);
      expect(btn.parent!.kids).toHaveLength(0); expect(btn.parent!.parent!.kids.map((k) => (k as any).textContent)).toContain("Present");
      expect(pg.byId("live")).toBe(live); expect(live.textContent).toBe("1 of 2 present."); expect(pg.byId("fd")).toBe(findBox); expect(findBox.value).toBe("b"); expect(t.live()).toBe(1);
    });
  });
  test("a session closed by someone else is noticed through the count read: the page says Closed and plans no more", async () => {
    await withTimers(async (t) => {
      const { h, pg, sid, id } = await screen(); await openLive(pg);
      await h.call("POST", `/api/lists/${sid}/attendance/sessions/${id}/close`, {}, await h.staff(ORG));
      await t.fire(); await pg.settle(); expect(pg.text()).toContain("Closed"); expect(pg.status.textContent).toBe("Closed"); expect(t.live()).toBe(0);
    });
  });
  test("the line on the screen says the count refreshes while the page is open and in view", async () => {
    await withTimers(async () => { const { pg } = await screen(); await openLive(pg); expect(pg.text()).toContain("The count refreshes by itself every 20 seconds while this page is open and in view."); });
  });
});

describe("the page: a window saved on another device", () => {
  const win = (h: Harness, sid: string, id: string | null, e: string, l: string) => h.staff(ORG).then((jar) => h.call("POST", id ? `/api/lists/${sid}/attendance/sessions/${id}/window` : `/api/lists/${sid}/attendance/window`, { selfMarkEarlyMin: e, selfMarkLateMin: l }, jar));
  const shown = (pg: Page) => pg.find((x) => x.tag === "li").map((x) => x.textContent).filter((x) => /^Minutes (before|after) the start/.test(x));
  const openMark = async (pg: Page) => { await openIt(pg); await step(pg, 3); };
  test("the session's window saved on a second device shows on the first page after one poll: the numbers and the two boxes, with no full read and no redraw", async () => {
    await withTimers(async (t) => {
      const { h, pg, sid, id } = await screen("online"); await openMark(pg);
      expect(shown(pg)).toEqual(["Minutes before the start: 15", "Minutes after the start: 720"]); expect(pg.byId("swe").value).toBe(""); const box = pg.byId("swe");
      expect((await win(h, sid, id, "7", "40")).status).toBe(200);
      const f0 = fulls(pg).length, c0 = counts(pg).length; await t.fire(); await pg.settle();
      expect(counts(pg).length).toBe(c0 + 1); expect(fulls(pg).length).toBe(f0);
      expect(shown(pg)).toEqual(["Minutes before the start: 7", "Minutes after the start: 40"]); expect(pg.text()).toContain("Set for this session.");
      expect(pg.byId("swe")).toBe(box); expect(box.value).toBe("7"); expect(pg.byId("swl").value).toBe("40"); expect(t.live()).toBe(1);
    });
  });
  test("the window of the whole list saved on a second device shows on the first page after one poll (the session follows the list)", async () => {
    await withTimers(async (t) => {
      const { h, pg, sid } = await screen("online"); await openMark(pg); expect(shown(pg)).toEqual(["Minutes before the start: 15", "Minutes after the start: 720"]);
      expect((await win(h, sid, null, "21", "60")).status).toBe(200);
      await t.fire(); await pg.settle();
      expect(shown(pg)).toEqual(["Minutes before the start: 21", "Minutes after the start: 60"]); expect(pg.text()).toContain("Set for the list."); expect(pg.byId("swe").value).toBe(""); expect(pg.byId("swl").value).toBe("");
    });
  });
  test("a value typed but not saved is kept; the box that was not typed in follows; the numbers shown are the server's; saving then sends exactly what is in the boxes", async () => {
    await withTimers(async (t) => {
      const { h, pg, sid, id } = await screen("online"); await openMark(pg);
      const e = pg.byId("swe"), l = pg.byId("swl"); pg.type(e, "33"); const typed = e.value;
      await win(h, sid, id, "7", "40"); await t.fire(); await pg.settle();
      expect(pg.byId("swe")).toBe(e); expect(e.value).toBe(typed); expect(l.value).toBe("40"); expect(shown(pg)).toEqual(["Minutes before the start: 7", "Minutes after the start: 40"]);
      await win(h, sid, id, "8", "50"); await t.fire(); await pg.settle();   // a second change: the typed box is still the person's, the other still follows
      expect(e.value).toBe("33"); expect(l.value).toBe("50"); expect(shown(pg)).toEqual(["Minutes before the start: 8", "Minutes after the start: 50"]);
      await pg.submit(pg.find((x) => x.tag === "form" && x.kids.some((k: any) => k === e || (k.kids && k.kids.includes(e))))[0]!); await pg.settle();
      expect(shown(pg)).toEqual(["Minutes before the start: 33", "Minutes after the start: 50"]);
    });
  });
});
