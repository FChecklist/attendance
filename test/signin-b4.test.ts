// NOTE (fourth round, B5): the defaults changed (place share 30 members / 8 staff, list share = the whole members' pool, counted in MAILS; fifth round, B6: the place share now counts REQUESTS). The assertions below that named the old 10 / 4 / a third (20) now name the new numbers or set the old ones explicitly; each is listed in CHANGELOG.
// A6 third fix round (audit of 750c0c0), B4: the daily mail pools (staff 20, members 60 by default) are shared by the whole service, so one place could drain them and a capped mail was silent.
// Now: each place has a small share of each pool a day (staff 4, members 10), each list may use at most a third of the members' pool (20), and when the pool or the list share is used up the
// answer says so (503 mail_capped) BEFORE the address is looked up, so it is the same for known and unknown addresses. A place over its share is refused (429) and takes nothing from the pool.
// Made-up data only, no network (test/signin-helpers.ts). None of this lets anyone in; it only decides who gets a MAIL.
import { afterEach, describe, expect, test } from "bun:test";
import { sendMail } from "../src/mail";
import { restoreFetch, sent, makeWorld, ORG, PEOPLE, type World } from "./signin-helpers";

afterEach(() => restoreFetch());
const count = (w: World, sql: string, ...v: unknown[]) => (w.raw.query(sql).get(...(v as never[])) as { n: number }).n;
const at = (w: World, path: string, ip: string, email: string) => w.call("POST", path, { email }, undefined, { "cf-connecting-ip": ip });
const place = (n: number) => `203.0.113.${n}`;
const voters = (n: number) => Array.from({ length: n }, (_, i) => ({ ...PEOPLE[0]!, emailId: `v${i}@sample.example`, unit: "U" + i }));
const staffNames = (n: number) => Array.from({ length: n }, (_, i) => `s${i}@sample.example`);

describe("B4: one place cannot drain the daily mail pools, and a capped mail is said, not silent", () => {
  test("members: one place gets at most 30 mails a day from a list of 40 voters; the 31st is 429 and a voter at another place still gets a mail", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(40) }); sent.length = 0; w.raw.query("DELETE FROM mail_outbox").run();
    const st: number[] = [];
    for (let i = 0; i < 34; i++) st.push((await at(w, `/api/v/${slug}/start`, place(1), `v${i}@sample.example`)).status);
    expect(st.filter((s) => s === 200).length).toBe(30);
    expect(st.slice(30)).toEqual([429, 429, 429, 429]);
    expect(sent.length).toBe(30);
    expect((await at(w, `/api/v/${slug}/start`, place(2), "v35@sample.example")).status).toBe(200);
    expect(sent.length).toBe(31);
  });
  test("staff: one place gets at most 8 mails a day over several Organizer addresses", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(8).join(",") });
    const st: number[] = [];
    for (let i = 0; i < 8; i++) st.push((await at(w, "/api/auth/start", place(1), staffNames(8)[i]!)).status);
    expect(st.filter((s) => s === 200).length).toBe(8);
    expect(sent.length).toBe(8);
    expect((await at(w, "/api/auth/start", place(1), "nobody@sample.example")).status).toBe(429);
  });
  test("staff pool: five places of 4 use up the 20 (default place share 8; set to 4 here); the next place is told 503 mail_capped, and the answer is the same for a known and an unknown address", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(30).join(","), MAIL_PLACE_STAFF_DAY: "4" });
    for (let p = 0; p < 5; p++) for (let i = 0; i < 4; i++) expect((await at(w, "/api/auth/start", place(p), staffNames(30)[p * 4 + i]!)).status).toBe(200);
    expect(sent.length).toBe(20);
    const known = await at(w, "/api/auth/start", place(50), staffNames(30)[25]!);
    const unknown = await at(w, "/api/auth/start", place(51), "nobody-at-all@sample.example");
    expect(known.status).toBe(503); expect(known.json.code).toBe("mail_capped");
    expect(unknown.status).toBe(known.status); expect(unknown.text).toBe(known.text);
    expect(sent.length).toBe(20);
    expect(count(w, "SELECT count(*) n FROM otp_codes WHERE email = ?", staffNames(30)[25]!)).toBe(0);   // no code was made for the known address either
  });
  test("members: the same, and the answer is identical for a voter on the list and a stranger", async () => {
    const w = await makeWorld("live", { MAIL_DAILY_CAP: "12", MAIL_STAFF_RESERVE: "6" });   // members' pool: 6, one list may use 2 of it
    const lists = [];
    for (let k = 0; k < 4; k++) lists.push(await w.makeList({ listId: "soc_made_up_00" + (10 + k), frozenList: { id: "pub_made_up_00" + (10 + k), seq: 1, fingerprint: String(k + 3).repeat(64), cutoffAt: 1796104800000, auditSeq: 7 }, people: voters(10) }));
    sent.length = 0; w.raw.query("DELETE FROM mail_outbox").run();
    for (let k = 0; k < 3; k++) for (let i = 0; i < 2; i++) expect((await at(w, `/api/v/${lists[k]!.slug}/start`, place(k * 2 + i), `v${i}@sample.example`)).status).toBe(200);
    expect(sent.length).toBe(6);   // the pool is used up; the fourth list has used none of its own share
    const known = await at(w, `/api/v/${lists[3]!.slug}/start`, place(20), "v5@sample.example");
    const unknown = await at(w, `/api/v/${lists[3]!.slug}/start`, place(21), "stranger@sample.example");
    expect(known.status).toBe(503); expect(known.json.code).toBe("mail_capped");
    expect(unknown.status).toBe(503); expect(unknown.text).toBe(known.text);
    expect(sent.length).toBe(6);
  });
  test("a place over its share takes nothing from the pool and its extra requests are refused the same way for known and unknown addresses", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(10).join(","), MAIL_PLACE_STAFF_DAY: "4" });
    for (let i = 0; i < 4; i++) await at(w, "/api/auth/start", place(1), staffNames(10)[i]!);
    const before = count(w, "SELECT count(*) n FROM mail_outbox");
    const known = await at(w, "/api/auth/start", place(1), staffNames(10)[5]!);
    const unknown = await at(w, "/api/auth/start", place(1), "nobody@sample.example");
    expect(known.status).toBe(429); expect(unknown.status).toBe(429); expect(unknown.text).toBe(known.text);
    expect(count(w, "SELECT count(*) n FROM mail_outbox")).toBe(before);
    expect(sent.length).toBe(4);
  });
  test("requests for UNKNOWN addresses never touch the pool: 40 places x 4 strangers leave every pool untouched and a real person still gets a mail", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList(); sent.length = 0; w.raw.query("DELETE FROM mail_outbox").run();
    for (let p = 0; p < 40; p++) for (let i = 0; i < 4; i++) { await at(w, "/api/auth/start", place(p), `x${p}-${i}@sample.example`); await at(w, `/api/v/${slug}/start`, place(p), `y${p}-${i}@sample.example`); }
    expect(count(w, "SELECT count(*) n FROM mail_outbox")).toBe(0); expect(sent.length).toBe(0);
    expect((await at(w, "/api/auth/start", place(99), ORG)).status).toBe(200);
    expect((await at(w, `/api/v/${slug}/start`, place(99), "asha@sample.example")).status).toBe(200);
    expect(sent.length).toBe(2);
  });
  test("the place share counts REQUESTS (B6, was: mails): 30 known voters use it, and 30 unknown addresses use it just the same (30 allowed, then 429)", async () => {
    const w = await makeWorld("live");
    const { slug } = await w.makeList({ people: voters(40) });
    const known: number[] = [], unknown: number[] = [];
    for (let i = 0; i < 32; i++) known.push((await at(w, `/api/v/${slug}/start`, place(60), `v${i}@sample.example`)).status);
    for (let i = 0; i < 32; i++) unknown.push((await at(w, `/api/v/${slug}/start`, place(61), `u${i}@sample.example`)).status);
    expect(known).toEqual([...Array(30).fill(200), 429, 429]);
    expect(unknown).toEqual([...Array(30).fill(200), 429, 429]);
  });
  test("per-list share (MAIL_LIST_DAY=20 set here; the default is the whole pool): one list may use at most 20 of the members' 60; another list still gets its mails", async () => {
    const w = await makeWorld("live", { MAIL_LIST_DAY: "20" });
    const a = await w.makeList({ people: voters(40) });
    const b = await w.makeList({ listId: "soc_made_up_0002", frozenList: { id: "pub_made_up_0002", seq: 1, fingerprint: "2".repeat(64), cutoffAt: 1796104800000, auditSeq: 7 }, people: [{ ...PEOPLE[0]!, emailId: "other@sample.example" }] });
    sent.length = 0; w.raw.query("DELETE FROM mail_outbox").run();
    for (let p = 0; p < 2; p++) for (let i = 0; i < 10; i++) expect((await at(w, `/api/v/${a.slug}/start`, place(p), `v${p * 10 + i}@sample.example`)).status).toBe(200);
    expect(sent.length).toBe(20);
    const capped = await at(w, `/api/v/${a.slug}/start`, place(2), "v35@sample.example");
    const cappedUnknown = await at(w, `/api/v/${a.slug}/start`, place(3), "stranger@sample.example");
    expect(capped.status).toBe(503); expect(capped.json.code).toBe("mail_capped"); expect(cappedUnknown.text).toBe(capped.text);
    expect((await at(w, `/api/v/${b.slug}/start`, place(4), "other@sample.example")).status).toBe(200);   // the other list is not hurt
    expect(sent.length).toBe(21);
  });
  test("the atomic claim in sendMail also holds the list's share (MAIL_LIST_DAY=20 here; a race past the read-only check cannot overshoot it)", async () => {
    const w = await makeWorld("live", { MAIL_LIST_DAY: "20" });
    const { listId } = await w.makeList({ people: voters(40) }); w.raw.query("DELETE FROM mail_outbox").run();
    for (let i = 0; i < 20; i++) await sendMail(w.env, `v${i}@sample.example`, "s", "b", "otp-member", listId, w.clock.now);
    await expect(sendMail(w.env, "v21@sample.example", "s", "b", "otp-member", listId, w.clock.now)).rejects.toMatchObject({ status: 503, code: "mail_capped" });
    expect(count(w, "SELECT count(*) n FROM mail_outbox WHERE status = 'capped'")).toBe(1);
    expect(count(w, "SELECT count(*) n FROM mail_outbox WHERE status = 'sent'")).toBe(20);
  });
  test("the next day's pool is new", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(30).join(","), MAIL_PLACE_STAFF_DAY: "4" });
    for (let p = 0; p < 5; p++) for (let i = 0; i < 4; i++) await at(w, "/api/auth/start", place(p), staffNames(30)[p * 4 + i]!);
    expect((await at(w, "/api/auth/start", place(70), ORG)).status).toBe(503);
    w.clock.now += 86_400_000;
    expect((await at(w, "/api/auth/start", place(70), staffNames(30)[0]!)).status).toBe(200);
  });
  test("verifying is not affected by the pools: a person who already holds a code can sign in when the pool is empty", async () => {
    const w = await makeWorld("live", { ORGANIZERS: staffNames(30).join(","), MAIL_PLACE_STAFF_DAY: "4" });
    expect((await at(w, "/api/auth/start", place(0), staffNames(30)[0]!)).status).toBe(200);
    const mine = w.code(staffNames(30)[0]!);
    for (let p = 1; p < 6; p++) for (let i = 0; i < 4; i++) await at(w, "/api/auth/start", place(p), staffNames(30)[p * 4 + i]!);
    expect((await at(w, "/api/auth/start", place(70), ORG)).status).toBe(503);
    expect((await w.call("POST", "/api/auth/verify", { email: staffNames(30)[0]!, code: mine }, undefined, { "cf-connecting-ip": place(80) })).status).toBe(200);
  });
});
