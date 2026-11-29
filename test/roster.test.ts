// A8 tests for the upload lists (src/roster.ts, src/template.ts, the four routes in src/router.ts). New tests, no source test: each one tries to get something the duties of the slice refuse,
// against the real router and the real migrations. One block per duty:
//   1 the template                        5 hostile files (zip bomb, broken or huge XML, formulas, odd text)
//   2 who may upload                      6 addresses only in the addressOf form, and what a row may hold
//   3 CSRF, Origin, the session           7 an upload never overwrites a list; the ten-list rule
//   4 size and row limits before parsing  8 rate limit, audit lines, no mail, an erased list
// All people are made up (sample.example); keys are generated per run.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { auditAll, commit, staffActor, verifyAudit } from "../src/audit";
import { eraseListStatements } from "../src/erase";
import { UPLOAD_ERRORS } from "../src/error-messages";
import { addressOf } from "../src/person";
import { handle } from "../src/router";
import { buildTemplateXlsx as buildOldTemplate } from "../src/vendor/xlsx";
import { mapHeaders } from "../src/vendor/importer";
import { parseDelimited } from "../src/vendor/csv";
import { readXlsx } from "../src/vendor/xlsx";
import { crc32, zipStored } from "../src/vendor/zip";
import { buildTemplateXlsx, TEMPLATE_CSV, TEMPLATE_HEADINGS } from "../src/template";
import { entryText } from "./audit-text";
import { enrolVoter, makeHarness, newList, waiting, type Harness, type Jar } from "./harness";
import { makeWorld, ORG, sent, BIG_POOL } from "./signin-helpers";

const te = new TextEncoder();
const HEAD = "Flat / House / Member ID,Name,Mobile,E-mail\n";
const csvOf = (...rows: string[]) => HEAD + rows.join("\n") + "\n";
const upload = (h: Harness, jar: Jar, body: object) => h.call("POST", "/api/attendance/rosters", { title: "Spring list", format: "paste", ...body }, jar);
const count = (h: Harness, table: string) => (h.raw.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

// ---- sheets made by hand
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const colL = (i: number) => String.fromCharCode(65 + i);
/** A small, valid .xlsx (stored zip) whose cells are inline strings. `cells` may hold hand-written <c> XML for the odd cases. */
function xlsxOf(rows: string[][], sheetExtra = ""): Uint8Array {
  const body = rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => `<c r="${colL(j)}${i + 1}" t="inlineStr"><is><t>${xmlEsc(c)}</t></is></c>`).join("")}</row>`).join("");
  return zipStored([
    { name: "xl/workbook.xml", data: te.encode('<workbook xmlns:r="x"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>') },
    { name: "xl/_rels/workbook.xml.rels", data: te.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
    { name: "xl/worksheets/sheet1.xml", data: te.encode(`<worksheet><sheetData>${body}${sheetExtra}</sheetData></worksheet>`) },
  ]);
}
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
/** A zip whose entries are really deflated. `declared` lets the directory lie about the inflated size. */
function deflateZip(files: Array<{ name: string; data: Uint8Array; declared?: number }>): Uint8Array {
  const u16 = (v: number) => [v & 255, (v >> 8) & 255], u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const parts: number[][] = [], central: number[][] = []; let off = 0;
  for (const f of files) {
    const name = [...te.encode(f.name)], comp = [...deflateRawSync(f.data)], crc = crc32(f.data), size = f.declared ?? f.data.length;
    const lh = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(comp.length), ...u32(size), ...u16(name.length), ...u16(0), ...name];
    central.push([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(comp.length), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off), ...name]);
    parts.push(lh, comp); off += lh.length + comp.length;
  }
  const cd = central.flat(); const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cd.length), ...u32(off), ...u16(0)];
  return new Uint8Array([...parts.flat(), ...cd, ...end]);
}
const WB = { name: "xl/workbook.xml", data: te.encode("<workbook><sheets><sheet name='a' r:id='rId1'/></sheets></workbook>") };

/** The router asked directly (the harness always sends the CSRF header): for the cases that leave a header out or add one. */
const direct = (h: Harness, method: string, path: string, o: { jar?: Jar; headers?: Record<string, string>; body?: BodyInit | null; https?: boolean } = {}) => {
  const headers: Record<string, string> = { "content-type": "application/json", ...(o.headers ?? {}) };
  if (o.jar?.att) headers.cookie = `att=${o.jar.att}`;
  return handle(new Request((o.https ? "https://t.local" : "http://t.local") + path, { method, headers, ...(o.body === undefined ? {} : { body: o.body }) }), h.env, h.clock.now);
};
const rosterBody = (extra: object = {}) => JSON.stringify({ title: "Spring list", format: "paste", text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example"), ...extra });

// ------------------------------------------------------------------------------------------------------------------ 1
describe("1. the blank template", () => {
  test("it has only the headings the upload reads, as .xlsx and as .csv, and none of Capacity, Authorized to vote, Weight, Allowed to vote, Dues or Reason", async () => {
    const h = await makeHarness();
    const x = await handle(new Request("http://t.local/api/attendance/template.xlsx"), h.env, h.clock.now);
    expect(x.status).toBe(200); expect(x.headers.get("content-type")).toContain("spreadsheetml"); expect(x.headers.get("cache-control")).toContain("no-store");
    const bytes = new Uint8Array(await x.arrayBuffer());
    const rows = await readXlsx(bytes); const hm = mapHeaders(rows);
    expect(rows[hm.headerIndex]).toEqual([...TEMPLATE_HEADINGS]);
    expect(Object.keys(hm.map).sort()).toEqual(["attend", "email", "mobile", "name", "unit"]); expect(hm.unknown).toEqual([]);
    const all = new TextDecoder().decode(bytes);   // a stored zip: the XML is readable in it
    for (const word of ["Weight", "Dues", "Reason", "Authorized to vote", "Allowed to vote", "Capacity"]) expect(all, word).not.toContain(word);
    const csv = await h.call("GET", "/api/attendance/template.csv");
    expect(csv.status).toBe(200); expect(csv.headers.get("content-type")).toContain("text/csv"); expect(csv.headers.get("content-disposition")).toContain("attendance-list-template.csv");
    expect(parseDelimited(csv.text)[0]).toEqual([...TEMPLATE_HEADINGS]); expect(csv.text).toBe(TEMPLATE_CSV);
    for (const word of ["Weight", "Dues", "Reason", "vote", "Capacity"]) expect(csv.text, word).not.toContain(word);
  });

  test("the template needs no sign-in, holds no person, and every heading in it is one the upload reads (a person written under each is stored)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    expect((await h.call("GET", "/api/attendance/template.xlsx")).status).toBe(200);
    // fill the template's own headings: the same words, a person under each
    const text = TEMPLATE_HEADINGS.map((x) => (x.includes(",") ? `"${x}"` : x)).join(",") + "\nA-1,Asha Sample,9000000201,asha@sample.example,No\n";
    const up = await upload(h, jar, { text }); expect(up.status).toBe(201); expect(up.json).toMatchObject({ added: 1, cannotAttend: 1, unknownColumns: [], problems: [] });
    expect(h.raw.query("SELECT unit, name, mobile, email_id, can_attend FROM att_people").all()).toEqual([{ unit: "A-1", name: "Asha Sample", mobile: "9000000201", email_id: "asha@sample.example", can_attend: 0 }]);
  });

  test("a sheet made from the OLD eleven-heading template still uploads: its extra columns are dropped (Capacity, Authorized to vote, Allowed to vote are read and ignored; Weight, Dues and Reason are unknown to the cut reader), nothing of them is stored", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const old = await readXlsx(buildOldTemplate({ rows: 3 }));
    const hm = mapHeaders(old); expect(Object.keys(hm.map)).toHaveLength(8); expect(hm.unknown).toEqual(["Weight", "Dues paid on (date)", "Reason (if not allowed to vote)"]);   // the cut importer maps eight and lists the three it cut as unknown
    const filled = [...old.slice(0, hm.headerIndex + 1), ["A-1", "Asha Sample", "Owner", "9000000201", "asha@sample.example", "Yes", "2", "Yes", "No", "2026-01-01", "Dues unpaid"]];
    const up = await upload(h, jar, { format: "xlsx", base64: b64(xlsxOf(filled)) }); expect(up.status).toBe(201); expect(up.json.added).toBe(1);
    const row = h.raw.query("SELECT * FROM att_people").get() as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual(["can_attend", "capacity", "email_id", "list_id", "mobile", "name", "person_key", "snapshot_id", "source", "unit", "unit_key"]);
    expect(row.capacity).toBeNull(); expect(row.can_attend).toBe(1);   // "Allowed to vote: No" and "Reason" change nothing: Attendance does not read them
  });

  test("the router serves this slice's template, not the vendored one: no file outside src/vendor/ imports the vendored buildTemplateXlsx or TEMPLATE_HEADERS", () => {
    for (const f of ["src/router.ts", "src/roster.ts", "src/template.ts", "src/attendance.ts"]) expect(readFileSync(f, "utf8").replace(/\/\/.*$/gm, ""), f).not.toMatch(/from "\.\/vendor\/xlsx"/);
    expect(readFileSync("src/router.ts", "utf8")).toContain('from "./template"');
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2
describe("2. only the allowed signed-in role can upload", () => {
  async function live() {
    const w = await makeWorld("live", { ...BIG_POOL, PERMANENT_HOST_EMAIL: "host.seat@sample.example" });   // a server that looks real: sign-up closed, ORGANIZERS = the one Organizer
    const made = await w.makeList();
    const invite = await w.call("POST", `/api/lists/${made.listId}/team`, { email: "co@sample.example" }, made.jar); expect(invite.status).toBe(201);
    return { w, ...made, co: await w.staff("co@sample.example"), host: await w.staff("host.seat@sample.example"), member: await w.member(made.slug, "asha@sample.example") };
  }
  const post = (w: Awaited<ReturnType<typeof makeWorld>>, jar: Jar, dryRun?: boolean) => w.call("POST", "/api/attendance/rosters", { title: "Spring list", format: "paste", text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example"), ...(dryRun === undefined ? {} : { dryRun }) }, jar);

  test("a co-organizer, the standing host seat, a voter's token and nobody are refused, preview and upload alike, and nothing is written or counted", async () => {
    const t = await live(); const before = { lists: (t.w.raw.query("SELECT COUNT(*) AS n FROM att_lists").get() as any).n, hits: (t.w.raw.query("SELECT COUNT(*) AS n FROM rate_hits WHERE k LIKE 'roster:%'").get() as any).n };
    for (const dryRun of [true, false, undefined]) {
      for (const [who, jar, status, code] of [["co-organizer", t.co, 403, "not_organizer"], ["host seat", t.host, 403, "not_organizer"], ["voter token as staff cookie", { att: t.member.attm }, 401, "signed_out"], ["nobody", {}, 401, "signed_out"]] as const) {
        const r = await post(t.w, jar, dryRun); expect(r.status, `${who} ${dryRun}`).toBe(status); expect(r.json.code, who).toBe(code); expect(r.text, who).not.toContain("willAdd");
      }
    }
    expect((t.w.raw.query("SELECT COUNT(*) AS n FROM att_lists").get() as any).n).toBe(before.lists);
    expect((t.w.raw.query("SELECT COUNT(*) AS n FROM rate_hits WHERE k LIKE 'roster:%'").get() as any).n).toBe(before.hits);   // a refused person uses none of the allowance
    const ok = await post(t.w, t.jar, true); expect(ok.status).toBe(200);   // the listed Organizer
    expect((await post(t.w, t.jar)).status).toBe(201);
  });

  test("a person who is not listed and works on no list cannot even keep a staff session when sign-up is closed (401), and a removed co-organizer loses the right with the seat", async () => {
    const t = await live();
    const stray = await t.w.call("POST", "/api/auth/start", { email: "stray@sample.example" }, {}); expect(stray.status).toBe(200);   // the same answer for every address
    expect(() => t.w.code("stray@sample.example")).toThrow();                                                                     // ...but no code is sent
    await t.w.call("DELETE", `/api/lists/${t.listId}/team/${encodeURIComponent("co@sample.example")}`, undefined, t.jar);
    expect((await post(t.w, t.co)).status).toBe(401);
  });

  test("the list's Organizer role does not matter, only the listing: an Organizer of a snapshot list who is not listed is refused when sign-up is closed", async () => {
    const t = await live();
    t.w.env.ORGANIZERS = "someone.else@sample.example";   // the Organizer is no longer on the list of Organizers, but still organizes the snapshot list (a known staff person)
    const r = await post(t.w, t.jar); expect(r.status).toBe(403); expect(r.json.code).toBe("not_organizer");
    expect(t.w.raw.query("SELECT COUNT(*) AS n FROM att_lists WHERE source = 'upload'").get()).toEqual({ n: 0 });
    t.w.env.ORGANIZERS = `${ORG}`; expect((await post(t.w, t.jar)).status).toBe(201);
  });

  test("the listing of upload lists is the signed-in person's own: a voter's token, a stranger and nobody get 401; another Organizer sees none of it", async () => {
    const h = await makeHarness(); const a = await h.staff("a.org@sample.example"), b = await h.staff("b.org@sample.example");
    const up = await upload(h, a, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") }); expect(up.status).toBe(201);
    expect((await h.call("GET", "/api/attendance/rosters", undefined, a)).json.lists).toEqual([{ id: up.json.list.id, name: "Spring list", role: "organizer", link: up.json.list.link }]);
    expect((await h.call("GET", "/api/attendance/rosters", undefined, b)).json.lists).toEqual([]);
    expect((await h.call("GET", "/api/attendance/rosters")).status).toBe(401);
    const member = await h.member(up.json.list.link.split("/").pop(), "asha@sample.example");
    expect((await h.call("GET", "/api/attendance/rosters", undefined, { att: member.attm })).status).toBe(401);
    expect((await h.call("GET", "/api/attendance/rosters", undefined, member)).status).toBe(401);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe("3. CSRF header, Origin and the session on the writing route", () => {
  test("a write without the x-att header, from another Origin, or from a look-alike host is refused; the same host passes; nothing is written", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const path = "/api/attendance/rosters";
    const cases: Array<[string, Record<string, string>, number]> = [
      ["no header", {}, 403], ["wrong header value", { "x-att": "0" }, 403], ["the Voter List's header", { "x-vl": "1" }, 403],
      ["foreign Origin", { "x-att": "1", origin: "https://evil.example" }, 403], ["look-alike host", { "x-att": "1", origin: "http://t.local.evil.example" }, 403], ["Origin null", { "x-att": "1", origin: "null" }, 403],
      ["same host", { "x-att": "1", origin: "http://t.local" }, 201],
    ];
    for (const [name, headers, want] of cases) { const r = await direct(h, "POST", path, { jar, headers, body: rosterBody() }); expect(r.status, name).toBe(want); }
    expect(count(h, "att_lists")).toBe(1);   // only the last one made a list
    // a cross-site form post cannot set the header or send JSON: a plain form body with no header is refused before the body is read
    const form = await direct(h, "POST", path, { jar, headers: { "content-type": "application/x-www-form-urlencoded" }, body: "title=x&format=paste" }); expect(form.status).toBe(403);
    // reads need no header (they change nothing)
    expect((await direct(h, "GET", "/api/attendance/rosters", { jar })).status).toBe(200);
  });

  test("the staff cookie is needed: the member cookie name, a made-up token and an expired session are 401", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const h1 = { "x-att": "1" };
    expect((await direct(h, "POST", "/api/attendance/rosters", { headers: { ...h1, cookie: "attm=" + "a".repeat(64) }, body: rosterBody() })).status).toBe(401);
    expect((await direct(h, "POST", "/api/attendance/rosters", { headers: { ...h1, cookie: "att=" + "b".repeat(64) }, body: rosterBody() })).status).toBe(401);
    h.clock.now += 8 * 86_400_000;   // past the staff session
    expect((await direct(h, "POST", "/api/attendance/rosters", { jar, headers: h1, body: rosterBody() })).status).toBe(401);
    expect(count(h, "att_lists")).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 4
describe("4. size and row limits come before the file is decoded or read", () => {
  test("a body over 12 MB is 413 whether or not it says how big it is; a signed-out caller's body is never read; the other routes keep their 100 kB", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const huge = JSON.stringify({ title: "x", format: "xlsx", base64: "A".repeat(12_100_000) });
    const declared = await direct(h, "POST", "/api/attendance/rosters", { jar, headers: { "x-att": "1", "content-length": String(huge.length) }, body: huge }); expect(declared.status).toBe(413);
    // no size given and a stream longer than the limit: cut off at the limit (the body is never read to its end)
    let pulled = 0; const chunk = te.encode("x".repeat(1_000_000));
    const stream = new ReadableStream({ pull(c) { pulled++; if (pulled > 60) c.close(); else c.enqueue(chunk); } });
    const streamed = await handle(new Request("http://t.local/api/attendance/rosters", { method: "POST", headers: { "x-att": "1", cookie: `att=${jar.att}` }, body: stream, duplex: "half" } as RequestInit), h.env, h.clock.now);
    expect(streamed.status).toBe(413); expect(pulled).toBeLessThan(20);
    // not signed in: refused before any of the body is asked for
    let asked = 0; const lazy = new ReadableStream({ pull(c) { asked++; c.enqueue(chunk); if (asked > 3) c.close(); } });
    const out = await handle(new Request("http://t.local/api/attendance/rosters", { method: "POST", headers: { "x-att": "1" }, body: lazy, duplex: "half" } as RequestInit), h.env, h.clock.now);
    expect(out.status).toBe(401); expect(asked).toBeLessThanOrEqual(1);
    // every other route is still 100 kB: the same upload sent to the team route is too large there, and 150 kB is fine here
    const org = await newList(h);
    expect((await h.call("POST", `/api/lists/${org.sid}/team`, { email: "x".repeat(150_000) }, org.jar)).status).toBe(413);
    expect((await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") + "\n".repeat(150_000) })).status).toBe(201);
  });

  test("an Excel file whose base64 is too long for 8 MB is refused with its plain message before it is decoded, and the person's allowance is not used", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { format: "xlsx", base64: "A".repeat(11_000_000) });
    expect(r.status).toBe(400); expect(r.json).toMatchObject({ code: "bad_file", error: "This Excel file is larger than 8 MB. Please split the list." }); expect(UPLOAD_ERRORS).toContain(r.json.error);
    // it was refused before the decoder: text that is not base64 at all is refused by length first (the decoder would have said "That file could not be read.")
    const junk = await upload(h, jar, { format: "xlsx", base64: "@".repeat(11_000_000) }); expect(junk.json.error).toBe("This Excel file is larger than 8 MB. Please split the list.");
    expect(h.raw.query("SELECT COUNT(*) AS n FROM rate_hits WHERE k LIKE 'roster:%'").get()).toEqual({ n: 0 });
  });

  test("a text sheet over 3 MB is refused with its plain message; 6001 rows are refused, 6000 are taken; an Excel file with a row number past the limit is refused", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const big = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") + "#".repeat(3_000_001) });
    expect(big.status).toBe(400); expect(big.json.error).toBe("This file is larger than 3 MB. Please split the list."); expect(h.raw.query("SELECT COUNT(*) AS n FROM rate_hits WHERE k LIKE 'roster:%'").get()).toEqual({ n: 0 });
    const people = (n: number) => csvOf(...Array.from({ length: n }, (_, i) => `U-${i + 1},Person ${i + 1},9${String(i).padStart(9, "0")},p${i + 1}@sample.example`));
    const over = await upload(h, jar, { text: people(6001) }); expect(over.status).toBe(400); expect(over.json.error).toBe("More than 6000 rows. Please split the list.");
    const ok = await upload(h, jar, { text: people(6000) }); expect(ok.status).toBe(201); expect(ok.json.added).toBe(6000);
    expect(h.raw.query("SELECT COUNT(*) AS n FROM att_people WHERE list_id = ?").get(ok.json.list.id)).toEqual({ n: 6000 });
    expect(h.raw.query("SELECT people_count FROM att_snapshots WHERE list_id = ?").get(ok.json.list.id)).toEqual({ people_count: 6000 });
    const rowNo = xlsxOf([["Flat / House / Member ID", "Name", "E-mail"]], `<row r="7000"><c r="A7000" t="inlineStr"><is><t>A-1</t></is></c></row>`);
    const far = await upload(h, jar, { format: "xlsx", base64: b64(rowNo) }); expect(far.status).toBe(400); expect(far.json.error).toBe("More than 6000 rows. Please split the list.");
  });

  test("a title, text, country or base64 that is not text (an object, an array, a number, a boolean) is a plain 400, never a 500 and never \"[object Object]\" as a list name", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    for (const bad of [{ title: { a: 1 } }, { title: ["Spring"] }, { title: 12345 }, { title: true }, { title: null }, { format: ["paste"] }, { format: { x: 1 } }, { country: { a: 1 } }, { country: ["India"] }, { text: { a: 1 } }, { text: 5 }, { base64: ["AAAA"] }, { base64: { a: 1 } }]) {
      const r = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example"), ...bad });
      expect([400], JSON.stringify(bad)).toContain(r.status); expect(r.json.code).toMatch(/bad_/);
    }
    expect(count(h, "att_lists")).toBe(0);
    for (const raw of ["[1,2]", "null", "\"x\"", "{", "", "   "]) { const r = await direct(h, "POST", "/api/attendance/rosters", { jar, headers: { "x-att": "1" }, body: raw }); expect(r.status, raw).toBe(400); }
  });
});

// ------------------------------------------------------------------------------------------------------------------ 5
describe("5. hostile files are refused plainly, and what is read is only text", () => {
  const post = (h: Harness, jar: Jar, bytes: Uint8Array) => upload(h, jar, { format: "xlsx", base64: b64(bytes), dryRun: true });
  const plainOnly = (r: { status: number; json: any }) => { expect(r.status).toBe(400); expect(r.json.code).toBe("bad_file"); expect(UPLOAD_ERRORS.concat(["That file could not be read."])).toContain(r.json.error); };

  test("a zip bomb (a sheet of 40 MB that deflates to 40 KB), true or with a lying directory, and a directory of 60,000 parts, are refused", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const big = new Uint8Array(40_000_000);
    const honest = await post(h, jar, deflateZip([WB, { name: "xl/worksheets/sheet1.xml", data: big }])); plainOnly(honest); expect(honest.json.error).toBe("This Excel file expands to an unreasonable size.");
    const lie = await post(h, jar, deflateZip([WB, { name: "xl/worksheets/sheet1.xml", data: big, declared: 100 }])); plainOnly(lie); expect(lie.json.error).toBe("This Excel file expands to an unreasonable size.");   // the directory says 100 bytes
    // 60,000 entries in the directory
    const u16 = (v: number) => [v & 255, (v >> 8) & 255], u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(60000), ...u16(60000), ...u32(0), ...u32(0), ...u16(0)]);
    const many = await post(h, jar, end); plainOnly(many); expect(many.json.error).toBe("This Excel file has too many parts.");
    expect(count(h, "att_lists")).toBe(0);
  });

  test("not a zip, garbage, a truncated zip, a directory pointing outside the file, an unknown compression, a missing sheet: each refused with a plain message", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const good = xlsxOf([["Flat / House / Member ID", "Name", "E-mail"], ["A-1", "Asha Sample", "asha@sample.example"]]);
    expect((await post(h, jar, good)).status).toBe(200);
    const garbage = new Uint8Array(5000).map((_, i) => (i * 37 + 11) & 255);
    for (const [name, bytes] of [["text", te.encode("this is not a spreadsheet at all, just some words")], ["garbage", garbage], ["3 bytes", new Uint8Array([1, 2, 3])], ["truncated", good.slice(0, Math.floor(good.length / 2))], ["header only", good.slice(0, 30)]] as const) plainOnly(await post(h, jar, bytes as Uint8Array));
    const badOffset = good.slice(); const dv = new DataView(badOffset.buffer); dv.setUint32(badOffset.length - 22 + 16, 0x7fffffff, true);   // central directory offset out of range
    plainOnly(await post(h, jar, badOffset));
    const unknownMethod = good.slice(); for (let i = 0; i + 4 < unknownMethod.length; i++) if (unknownMethod[i] === 0x50 && unknownMethod[i + 1] === 0x4b && unknownMethod[i + 2] === 1 && unknownMethod[i + 3] === 2) { unknownMethod[i + 10] = 99; }
    plainOnly(await post(h, jar, unknownMethod));
    plainOnly(await post(h, jar, zipStored([WB])));   // a workbook with no sheet
    expect((await post(h, jar, zipStored([{ name: "x.txt", data: te.encode("hi") }]))).json.error).toBe("This does not look like an Excel (.xlsx) file.");
  });

  test("broken or hostile XML, one case each, never makes a 500 or a stored row and is answered in under 5 s (best of 3 runs; a hang is also caught by the 60 s timeout of this test): a single unterminated tag, 200,000 empty rows, deep nesting, an entity bomb, a DOCTYPE (the worst cases at full size, many unterminated tags and long punctuation runs, are in test/sheet-stress.test.ts: one case each here proves nothing about time that grows with the square)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const wrap = (sheet: string) => deflateZip([WB, { name: "xl/worksheets/sheet1.xml", data: te.encode(sheet) }]);
    const sheets: Array<[string, string]> = [
      ["unterminated row", `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Flat / House / Member ID`],
      ["unterminated cell", `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is>`],
      ["a million empty rows", `<worksheet><sheetData>${'<row r="1"/>'.repeat(200_000)}</sheetData></worksheet>`],
      ["deep nesting", "<a>".repeat(200_000) + "x" + "</a>".repeat(200_000)],
      ["entity bomb", `<!DOCTYPE lolz [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&c;&c;&c;&c;</t></is></c></row></sheetData></worksheet>`],
      ["external entity", `<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&e;</t></is></c><c r="B1" t="inlineStr"><is><t>Name</t></is></c></row></sheetData></worksheet>`],
      ["cell reference out of range", `<worksheet><sheetData><row r="1"><c r="ZZZZ99999" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>`],
      ["row numbers backwards and huge", `<worksheet><sheetData><row r="99999999999"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`],
    ];
    for (const [name, sheet] of sheets) {
      // A11 fix: a real time bound that cannot fail by chance: the best of 3 runs must be under 5 s (a slow machine is slow once, a regression is slow every time)
      const zip = wrap(sheet); let best = Infinity, r = await post(h, jar, zip);
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now(); r = await post(h, jar, zip); best = Math.min(best, performance.now() - t0);
        if (best < 5000) break;
        expect(r.status, name).not.toBe(500);
      }
      expect(best, `${name}: best of 3 runs, ms`).toBeLessThan(5000);
      expect(r.status, name).not.toBe(500); expect([200, 400], name).toContain(r.status);
      if (r.status === 400) plainOnly(r);
      expect(r.text, name).not.toMatch(/etc\/passwd|root:|lolz|aaaaaaaaaa/);   // nothing of the entity is echoed
    }
    expect(count(h, "att_lists")).toBe(0); expect(count(h, "att_people")).toBe(0);
  }, 60_000);

  test("formulas and spreadsheet-command text are only text: a cell value is never evaluated, a formula cell gives its stored value, and the exported sheet defuses every one", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const rows = [["Flat / House / Member ID", "Name", "E-mail"],
      ["A-1", "=HYPERLINK(\"http://evil.example\",\"x\")", "asha@sample.example"], ["A-2", "+cmd|' /C calc'!A0", "bharat@sample.example"], ["A-3", "@SUM(1+1)", "chitra@sample.example"], ["A-4", "-2+3", "dev@sample.example"],
      ["=1+1", "Bad Unit", "e@sample.example"], ["+B-5", "Bad Unit Two", "f@sample.example"], ["A-6", "Formula Mail", "=a@sample.example"], ["A-7", "Tab\tPrefixed", "g@sample.example"]];
    // a formula cell: <f> is there, the stored <v> is what a reader sees; the reader never computes
    const formulaRow = `<row r="${rows.length + 1}"><c r="A${rows.length + 1}" t="inlineStr"><is><t>A-8</t></is></c><c r="B${rows.length + 1}"><f>CONCATENATE("Eve"," Formula")</f><v>Eve Formula</v></c><c r="C${rows.length + 1}" t="inlineStr"><is><t>eve@sample.example</t></is></c></row>`;
    const r = await upload(h, jar, { format: "xlsx", base64: b64(xlsxOf(rows, formulaRow)) }); expect(r.status).toBe(201);
    expect(r.json.skipped).toMatchObject({ badUnit: 2, noEmail: 1 });
    const stored = h.raw.query("SELECT unit, name FROM att_people ORDER BY unit").all() as { unit: string; name: string }[];
    expect(stored.map((s) => s.unit)).toEqual(["A-1", "A-2", "A-3", "A-4", "A-7", "A-8"]);
    expect(stored.find((s) => s.unit === "A-8")!.name).toBe("Eve Formula");   // the stored value, not a computation
    expect(stored.find((s) => s.unit === "A-1")!.name).toStartWith("=HYPERLINK");   // kept as text: it is the Organizer's data, and it is defused on the way OUT
    const sid = r.json.list.id as string;
    const aid = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Spring meeting", startsAt: "2026-12-05T18:00", place: "Hall", mode: "in_person" }, jar)).json.session.id as string;
    const sheet = await h.call("GET", `/api/lists/${sid}/attendance/sessions/${aid}/sheet.csv`, undefined, jar); expect(sheet.status).toBe(200);
    const cells = parseDelimited(sheet.text).flat();
    for (const c of cells) expect(c, c).not.toMatch(/^[\s​­]*[=+\-@]/);   // no cell can start a formula
    expect(cells).toContain("'=HYPERLINK(\"http://evil.example\",\"x\")"); expect(cells).toContain("'+cmd|' /C calc'!A0");
    expect(sheet.headers.get("content-security-policy")).toContain("sandbox");
    // the preview echoes only masked text
    const pre = await upload(h, jar, { text: csvOf("A-1,=Asha Sample,9000000201,asha@sample.example"), dryRun: true });
    expect(JSON.stringify(pre.json.sample)).not.toContain("asha@sample.example");
  });

  test("odd text: control characters and direction overrides are taken out of names, a name over 120 letters is left out, a NUL byte and a BOM do no harm, and the zero-width joiner the vendored reader strips from a Hindi name is gone as in the source", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const text = "﻿Flat / House / Member ID,Name,Mobile,E-mail\n"
      + "A-1,Asha\u0000 Sam\u0007ple‮,9000000201,asha@sample.example\n"
      + `A-2,${"N".repeat(121)},9000000202,bharat@sample.example\n`
      + "A-3,क्‍या नाम,9000000203,chitra@sample.example\n"      // a name with a zero-width joiner (U+200D)
      + "A-4,Dev⁦ Rtl⁩,not a number at all and far too long to be one,dev@sample.example\n"
      + "A-5,   ,9000000205,eve@sample.example\n";
    const r = await upload(h, jar, { text }); expect(r.status).toBe(201);
    const rows = h.raw.query("SELECT unit, name, mobile FROM att_people ORDER BY unit").all() as { unit: string; name: string; mobile: string }[];
    expect(rows.map((x) => x.unit)).toEqual(["A-1", "A-3", "A-4"]); expect(r.json.skipped).toMatchObject({ noName: 2 });
    expect(rows[0]!.name).toBe("Asha Sample"); expect(rows[1]!.name).toBe("क्या नाम"); expect(rows[2]!.name).toBe("Dev Rtl"); expect(rows[2]!.mobile).toBe("");
    for (const x of rows) { expect(x.name).not.toMatch(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/); expect(x.mobile).toMatch(/^[0-9+() -]{0,20}$/); }
  });

  test("a flat that is a phone number, an e-mail ID or a sentence, and a flat of 41 characters, are left out; the audit and the answer carry none of them", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { text: csvOf("9876543210,Asha Sample,9000000201,asha@sample.example", "x@y.example,Bharat Sample,9000000202,bharat@sample.example", `${"B".repeat(41)},Chitra Sample,9000000203,chitra@sample.example`, "Please call the secretary now,Dev Sample,9000000204,dev@sample.example", "<script>,Eve Sample,9000000205,eve@sample.example", "C-3,Fay Sample,9000000206,fay@sample.example") });
    expect(r.status).toBe(201); expect(r.json.skipped.badUnit).toBe(5); expect(r.json.added).toBe(1);
    expect(h.raw.query("SELECT unit FROM att_people").all()).toEqual([{ unit: "C-3" }]);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 6
describe("6. addresses are stored only in the addressOf form", () => {
  test("whatever the sheet writes, the stored e-mail ID is exactly addressOf of it; an address addressOf refuses is left out like a missing one; the same address twice on a flat is one person", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const typed = ["  ASHA@Sample.Example ", "mailto:bharat@sample.example", "<chitra@sample.example>", "dev+tag@sample.example.", "EVE@SAMPLE.EXAMPLE"];
    const bad = ["a.@sample.example", "b@-sample.example", "c@sample", "d@@sample.example", "e f@sample.example", "g@sample.example; h@sample.example", "i@sample..example", "=j@sample.example", "ĸ@sample.example"];
    const rows = [...typed.map((e, i) => `A-${i + 1},Person ${i + 1},900000000${i},${e.includes(",") ? `"${e}"` : e}`), ...bad.map((e, i) => `B-${i + 1},Bad ${i + 1},900000001${i},"${e}"`), "A-1,Asha Again,9000000299,asha@sample.example"];
    const r = await upload(h, jar, { text: csvOf(...rows) }); expect(r.status).toBe(201);
    const stored = (h.raw.query("SELECT unit, email_id FROM att_people ORDER BY unit").all() as { unit: string; email_id: string }[]);
    expect(stored.map((s) => s.email_id)).toEqual(["asha@sample.example", "bharat@sample.example", "chitra@sample.example", "dev+tag@sample.example", "eve@sample.example"]);
    for (const s of stored) expect(addressOf(s.email_id)).toBe(s.email_id);
    expect(r.json.skipped).toMatchObject({ noEmail: bad.length, duplicate: 1 });
    // the Organizer's own address in the membership and the audit trail's actor is in the same form
    expect(h.raw.query("SELECT email FROM memberships WHERE list_id = ?").get(r.json.list.id)).toEqual({ email: "solo@sample.example" });
  });

  test("a voter on the sheet signs in typing the address any way the sign-in accepts, and finds the row; a typed variant addressOf refuses finds nobody", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,  Asha+Tag@Sample.Example ") }); expect(r.status).toBe(201);
    const slug = r.json.list.link.split("/").pop() as string;
    const asha = await h.member(slug, "ASHA+TAG@sample.example"); const me = await h.call("GET", `/api/v/${slug}/attend/me`, undefined, asha);
    expect(me.json.rows.map((x: { unit: string }) => x.unit)).toEqual(["A-1"]);
    const miss = await h.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" }, {}); expect(miss.status).toBe(200);   // the same answer; no code for a different address
    expect(() => h.code("asha@sample.example")).toThrow();
  });

  test("the database itself refuses an upload row whose address is not in the normal form", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") }); const sid = r.json.list.id as string;
    const snap = (h.raw.query("SELECT id FROM att_snapshots WHERE list_id = ?").get(sid) as { id: string }).id;
    const ins = (email: string, key: string) => h.raw.query("INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, name, mobile, can_attend) VALUES (?, ?, ?, 'upload', 'Z-9', 'Z9', ?, 'Z', '', 1)").run(sid, snap, key, email);
    // a frozen snapshot takes no new row at all once sessions or marks exist; and a bad address is refused by the CHECK in any case
    expect(() => ins(" Z@sample.example ", "1".repeat(64))).toThrow(); expect(() => ins("Z@sample.example", "2".repeat(64))).toThrow();
  });
});

// ------------------------------------------------------------------------------------------------------------------ 7
describe("7. an upload never overwrites a list, and the rule of ten lists holds", () => {
  const dump = (h: Harness, listId: string) => JSON.stringify(["att_lists", "att_snapshots", "att_people", "att_sessions", "att_marks", "memberships"].map((t) => h.raw.query(`SELECT * FROM ${t} WHERE ${t === "att_lists" ? "id" : "list_id"} = ? ORDER BY 1, 2, 3`).all(listId)));

  test("an upload that names a snapshot list's id, link, snapshot or Voter List id, with the same title and the same people, makes a NEW list and leaves the snapshot list byte for byte as it was", async () => {
    const h = await makeHarness(); const org = await newList(h);
    await enrolVoter(h, org.slug, "asha@sample.example", { unit: "A-1", name: "Asha Sample" });
    await h.call("POST", `/api/lists/${org.sid}/records/decide`, { items: await waiting(h, org.sid, org.jar), decision: "approve" }, org.jar);
    const aid = (await h.call("POST", `/api/lists/${org.sid}/attendance/sessions`, { title: "Annual meeting", startsAt: "2026-12-05T18:00", place: "Hall", mode: "in_person" }, org.jar)).json.session.id as string;
    const snapRow = h.raw.query("SELECT s.id AS id, l.source_list_id AS source_list_id FROM att_snapshots s JOIN att_lists l ON l.id = s.list_id WHERE s.list_id = ? ORDER BY s.seq DESC").get(org.sid) as { id: string; source_list_id: string };
    const before = dump(h, org.sid); const name = (h.raw.query("SELECT name FROM att_lists WHERE id = ?").get(org.sid) as { name: string }).name;
    const sneaky = { id: org.sid, listId: org.sid, sid: org.sid, list_id: org.sid, source_list_id: snapRow.source_list_id, verifySlug: org.slug, verify_slug: org.slug, snapshotId: snapRow.id, snapshot_id: snapRow.id, seq: 2, source: "snapshot", erased_at: 1, created_by: "p_forged00000" };
    for (const dryRun of [true, false]) {
      const r = await upload(h, org.jar, { title: name.slice(0, 80), text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example", "A-2,Other Sample,9000000202,other@sample.example"), ...sneaky, dryRun });
      expect(r.status).toBe(dryRun ? 200 : 201);
      if (!dryRun) {
        expect(r.json.list.id).not.toBe(org.sid); expect(r.json.list.link).not.toBe(`/attend/${org.slug}`);
        expect(h.raw.query("SELECT source, source_list_id, erased_at, created_by FROM att_lists WHERE id = ?").get(r.json.list.id)).toEqual({ source: "upload", source_list_id: null, erased_at: null, created_by: expect.stringMatching(/^p_[0-9a-f]{12}$/) as any });
        expect(h.raw.query("SELECT COUNT(*) AS n, MIN(seq) AS s FROM att_snapshots WHERE list_id = ?").get(r.json.list.id)).toEqual({ n: 1, s: 1 });
      }
    }
    expect(dump(h, org.sid)).toBe(before);   // the snapshot list, its people, its session and its team: not one byte moved
    expect(h.raw.query("SELECT COUNT(*) AS n FROM att_people WHERE list_id = ? AND source = 'upload'").get(org.sid)).toEqual({ n: 0 });
    expect((await h.call("GET", `/api/lists/${org.sid}/attendance/sessions/${aid}`, undefined, org.jar)).json.session.counts).toEqual({ eligible: 1, present: 0 });
  });

  test("two people upload the same title and the same sheet: two lists, two links; neither sees, changes or can work on the other's", async () => {
    const h = await makeHarness(); const a = await h.staff("a.org@sample.example"), b = await h.staff("b.org@sample.example");
    const text = csvOf("A-1,Asha Sample,9000000201,asha@sample.example");
    const ua = await upload(h, a, { text }), ub = await upload(h, b, { text }); expect([ua.status, ub.status]).toEqual([201, 201]);
    expect(ua.json.list.id).not.toBe(ub.json.list.id); expect(ua.json.list.link).not.toBe(ub.json.list.link);
    const before = dump(h, ua.json.list.id);
    for (const [m, p, body] of [["GET", `/api/lists/${ua.json.list.id}/attendance/sessions`, undefined], ["POST", `/api/lists/${ua.json.list.id}/attendance/sessions`, { title: "Meeting", startsAt: "2026-12-05T18:00", mode: "online" }], ["GET", `/api/lists/${ua.json.list.id}/team`, undefined], ["POST", `/api/lists/${ua.json.list.id}/team`, { email: "x@sample.example" }]] as const) {
      const r = await h.call(m, p, body, b); expect(r.status, p).toBe(404);
    }
    expect(dump(h, ua.json.list.id)).toBe(before);
    expect((await h.call("GET", "/api/attendance/rosters", undefined, b)).json.lists.map((x: any) => x.id)).toEqual([ub.json.list.id]);
    // there is no way to name an existing list in an upload: the route takes no list id, and the database refuses a second list with an existing link
    expect(() => h.raw.query("INSERT INTO att_lists (id, name, source, verify_slug, created_by, created_at) VALUES ('lst_x', 'Dup', 'upload', ?, 'p', 1)").run(ua.json.list.link.split("/").pop())).toThrow();
  });

  test("an Organizer can organise ten lists here (snapshot or upload alike): the 11th is 409 and writes nothing; two uploads at the same moment at the ninth cannot both pass", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const one = (i: number) => upload(h, jar, { title: `List number ${i}`, text: csvOf(`A-${i},Person ${i},9000000${100 + i},p${i}@sample.example`) });
    for (let i = 1; i <= 9; i++) expect((await one(i)).status).toBe(201);
    const [x, y] = await Promise.all([one(10), one(11)]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    expect(h.raw.query("SELECT COUNT(*) AS n FROM memberships WHERE email = 'solo@sample.example' AND role = 'organizer'").get()).toEqual({ n: 10 });
    expect(count(h, "att_lists")).toBe(10);   // the one that lost left no list, no snapshot, no people and no audit line behind
    expect(count(h, "att_snapshots")).toBe(10); expect(count(h, "att_people")).toBe(10); expect(h.raw.query("SELECT COUNT(*) AS n FROM audit_entries WHERE type = 'attendance.roster_uploaded'").get()).toEqual({ n: 10 });
    const late = await one(12); expect(late.status).toBe(409); expect(late.json.code).toMatch(/too_many|conflict/);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 8
describe("8. the rate limit, the audit lines, no mail, and an erased list", () => {
  test("20 uploads an hour for one person (a preview counts), the 21st is 429; another person is not affected; it renews after an hour; a refused request uses none; the key holds no address", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example"), other = await h.staff("other.org@sample.example");
    for (let i = 0; i < 25; i++) expect((await upload(h, jar, { format: "nope" })).status).toBe(400);   // refused for its form: not counted
    for (let i = 0; i < 20; i++) expect((await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example"), dryRun: true })).status).toBe(200);
    const r = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") }); expect(r.status).toBe(429); expect(r.json.code).toBe("rate_limited");
    expect(count(h, "att_lists")).toBe(0);
    expect((await upload(h, other, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") })).status).toBe(201);
    h.clock.now += 3_600_001;
    const jar2 = await h.staff("solo@sample.example");
    expect((await upload(h, jar2, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") })).status).toBe(201);
    const keys = (h.raw.query("SELECT DISTINCT k FROM rate_hits WHERE k LIKE 'roster:%'").all() as { k: string }[]).map((x) => x.k);
    expect(keys).toHaveLength(2); for (const k of keys) expect(k).toMatch(/^roster:p_[0-9a-f]{12}$/);
  });

  test("the audit line of an upload holds counts and the format; no title, name, address, flat or mobile number; the chain verifies and its actor is a private code", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { title: "Rahul Verma Welfare Society", text: csvOf("Tower-9,Priyanka Quillfeather,9123456780,priyanka.q@sample.example", "Tower-10,Omar Thornbury,9123456781,omar.t@sample.example", "x,No Mail,9123456782,") }); expect(r.status).toBe(201);
    const entries = await auditAll(h.env, r.json.list.id); const text = entryText(entries);   // the entry content only (the signature is random text)
    expect(entries.map((e) => e.entry.type)).toEqual(["attendance.roster_uploaded"]);
    expect((entries[0]!.entry as any).payload).toEqual({ count: 2, skipped: 1, format: "paste" });
    for (const secret of ["Rahul", "Verma", "Society", "Priyanka", "Quillfeather", "Omar", "Thornbury", "Tower", "9123456780", "priyanka", "omar.t", "sample.example", "solo@"]) expect(text, secret).not.toContain(secret);
    expect((entries[0]!.entry as any).actor).toMatchObject({ pid: expect.stringMatching(/^p_[0-9a-f]{12}$/), role: "organizer" });
    expect((await verifyAudit(h.env, r.json.list.id)).ok).toBe(true);
    // a refused or previewed upload writes no audit line at all
    await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example"), dryRun: true });
    expect(h.raw.query("SELECT COUNT(*) AS n FROM audit_entries").get()).toEqual({ n: 1 });
    // the database refuses an address in the trail by itself
    expect(() => h.raw.query("INSERT INTO audit_entries (list_id, seq, ts, type, hash, sig, entry_json) VALUES (?, 99, 1, 'x', 'h', 's', ?)").run(r.json.list.id, '{"a":"priyanka.q@sample.example"}')).toThrow();
  });

  test("an upload, a preview and the list of lists send no mail at all, however many people are on the sheet; the sign-in mail of a person on the sheet stays under the A6 limits", async () => {
    const w = await makeWorld("live", BIG_POOL); const jar = await w.staff(ORG);
    const mails = () => ({ sent: sent.length, outbox: (w.raw.query("SELECT COUNT(*) AS n FROM mail_outbox").get() as { n: number }).n });
    const before = mails();
    const people = Array.from({ length: 200 }, (_, i) => `U-${i + 1},Person ${i + 1},9000000${String(i).padStart(3, "0")},p${i + 1}@sample.example`);
    const text = csvOf(...people);
    for (const dryRun of [true, false]) expect((await w.call("POST", "/api/attendance/rosters", { title: "Big hall", format: "paste", text, dryRun }, jar)).status).toBe(dryRun ? 200 : 201);
    expect((await w.call("GET", "/api/attendance/rosters", undefined, jar)).status).toBe(200); expect((await w.call("GET", "/api/attendance/template.xlsx")).status).toBe(200);
    expect(mails()).toEqual(before);   // not one mail for 200 people
    const slug = ((await w.call("GET", "/api/attendance/rosters", undefined, jar)).json.lists[0].link as string).split("/").pop()!;
    const known = await w.call("POST", `/api/v/${slug}/start`, { email: "p1@sample.example" }, {}); const unknown = await w.call("POST", `/api/v/${slug}/start`, { email: "nobody@sample.example" }, {});
    expect([known.status, known.text]).toEqual([unknown.status, unknown.text]);   // the same answer for a person on the sheet and for a stranger
    expect(mails().sent).toBe(before.sent + 1);                                    // one mail, for the one person on the sheet, made by the A6 sign-in
  });

  test("an erased upload list answers 410 on every route for a signed-in person, is gone from the lists, and the Organizer, whose account the erase removed, is told to sign in; a new upload makes a separate list", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example"), bystander = await h.staff("bystander@sample.example");
    const r = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example", "B-2,Bharat Sample,9000000202,bharat@sample.example") }); const sid = r.json.list.id as string, slug = r.json.list.link.split("/").pop() as string;
    const aid = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Spring meeting", startsAt: "2026-12-05T18:00", place: "Hall", mode: "online" }, jar)).json.session.id as string;
    await commit(h.env, sid, eraseListStatements(h.env, sid, h.clock.now), "attendance.list_erased", await staffActor(h.env, "solo@sample.example", "organizer"), { people: 2 }, h.clock.now);
    for (const [m, p, body] of [["GET", `/api/lists/${sid}/attendance/sessions`, undefined], ["POST", `/api/lists/${sid}/attendance/sessions`, { title: "Another", startsAt: "2026-12-06T18:00", mode: "online" }], ["GET", `/api/lists/${sid}/attendance/sessions/${aid}`, undefined], ["GET", `/api/lists/${sid}/attendance/sessions/${aid}/sheet.csv`, undefined], ["POST", `/api/lists/${sid}/attendance/sessions/${aid}/close`, {}]] as const) {
      const x = await h.call(m, p, body, bystander); expect(x.status, p).toBe(410); expect(x.json.code).toBe("erased");
    }
    for (const p of [`/api/v/${slug}/attendance`, `/api/v/${slug}/attendance/${aid}`]) { const x = await h.call("GET", p); expect(x.status, p).toBe(410); }
    expect((await h.call("POST", `/api/v/${slug}/start`, { email: "asha@sample.example" })).status).toBe(410);
    expect((await h.call("GET", "/api/attendance/rosters", undefined, bystander)).json.lists).toEqual([]);
    // the Organizer had their sign-in removed with the list (the erase deletes it): the routes say "please sign in", not "erased" (SECURITY.md says so)
    expect((await h.call("GET", `/api/lists/${sid}/attendance/sessions`, undefined, jar)).status).toBe(401);
    expect(h.raw.query("SELECT COUNT(*) AS n FROM att_people WHERE list_id = ?").get(sid)).toEqual({ n: 0 });
    const again = await upload(h, await h.staff("solo@sample.example"), { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") }); expect(again.status).toBe(201); expect(again.json.list.id).not.toBe(sid);
    expect(h.raw.query("SELECT erased_at IS NOT NULL AS gone, name FROM att_lists WHERE id = ?").get(sid)).toEqual({ gone: 1, name: "Erased list" });
  });

  test("the title of an upload list is blanked by the erase, as the schema note promises (it can hold a person's name)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { title: "Meera Kapoor Residents", text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") });
    await commit(h.env, r.json.list.id, eraseListStatements(h.env, r.json.list.id, h.clock.now), "attendance.list_erased", await staffActor(h.env, "solo@sample.example", "organizer"), { people: 1 }, h.clock.now);
    expect(JSON.stringify(h.raw.query("SELECT * FROM att_lists").all())).not.toContain("Meera");
  });

  test("a co-organizer can be invited to an upload list like to any other (a difference from the source, said in the CHANGELOG); they see masked data and cannot upload when sign-up is closed", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") }); const sid = r.json.list.id as string;
    expect((await h.call("POST", `/api/lists/${sid}/team`, { email: "co@sample.example" }, jar)).status).toBe(201);
    const co = await h.staff("co@sample.example");
    const aid = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Spring meeting", startsAt: "2026-12-05T18:00", mode: "in_person" }, jar)).json.session.id as string;
    const view = (await h.call("GET", `/api/lists/${sid}/attendance/sessions/${aid}`, undefined, co)).json;
    expect(view.view).toBe("limited"); expect(view.people[0].name).not.toBe("Asha Sample"); expect(view.people[0].email).not.toBe("asha@sample.example");
    expect((await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Nope", startsAt: "2026-12-05T18:00", mode: "online" }, co)).status).toBe(403);
  });

  test("a person the sheet says may not attend is on the list but is not counted and cannot be marked; an unreadable value is shown in the preview and REFUSES the real upload (audit fix, next test)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const text = "Flat / House / Member ID,Name,E-mail,Allowed to attend\nA-1,Asha Sample,asha@sample.example,Yes\nA-2,Bharat Sample,bharat@sample.example,No\nA-3,Chitra Sample,chitra@sample.example,\nA-4,Dev Sample,dev@sample.example,maybe\n";
    const pre = await upload(h, jar, { text, dryRun: true }); expect(pre.json).toMatchObject({ willAdd: 4, cannotAttend: 1 }); expect(pre.json.problems.map((p: any) => p.message)).toContain("Allowed to attend should be Yes or No.");
    expect((await upload(h, jar, { text })).status).toBe(400); expect(count(h, "att_lists")).toBe(0);
    const r = await upload(h, jar, { text: text.replace("maybe", "Yes") }); const sid = r.json.list.id as string;
    const aid = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Spring meeting", startsAt: "2026-12-05T18:00", mode: "in_person" }, jar)).json.session.id as string;
    expect((await h.call("GET", `/api/lists/${sid}/attendance/sessions/${aid}`, undefined, jar)).json.session.counts).toEqual({ eligible: 3, present: 0 });   // Bharat is not counted
    const bharat = (h.raw.query("SELECT person_key FROM att_people WHERE unit = 'A-2'").get() as { person_key: string }).person_key;
    const mark = await h.call("POST", `/api/lists/${sid}/attendance/sessions/${aid}/mark`, { voterId: bharat }, jar); expect(mark.status).toBe(404); expect(mark.json.code).toBe("not_on_list");
  });

  test("a value in 'Allowed to attend' the reader cannot read refuses the REAL upload with a plain message naming the rows; the preview still shows them; nothing is written (audit fix; the other ways a No can be lost are in test/attend-failclosed.test.ts)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const text = "Flat / House / Member ID,Name,E-mail,Allowed to attend\nA-1,Asha Sample,asha@sample.example,Yes\nA-2,Bharat Sample,bharat@sample.example,not allowed\nA-3,Chitra Sample,chitra@sample.example,No\nA-4,Dev Sample,dev@sample.example,Nope\nA-5,Esha Sample,esha@sample.example,N/A\n";
    const pre = await upload(h, jar, { text, dryRun: true }); expect(pre.status).toBe(200);
    expect(pre.json.problems.filter((p: any) => p.field === "attend").map((p: any) => p.row)).toEqual([3, 5, 6]);   // the preview still lists them (sheet rows 3, 5 and 6: the heading is row 1)
    const r = await upload(h, jar, { text }); expect(r.status).toBe(400); expect(r.json.code).toBe("bad_attend");
    expect(r.json.error).toContain("Allowed to attend"); expect(r.json.error).toContain("3, 5, 6"); expect(r.json.error).not.toContain("sample.example"); expect(r.json.error).not.toContain("Bharat");
    expect(count(h, "att_lists")).toBe(0); expect(count(h, "att_people")).toBe(0); expect(count(h, "audit_entries")).toBe(0);
    // the same through an Excel file
    const x = await upload(h, jar, { format: "xlsx", base64: b64(xlsxOf([["Flat / House / Member ID", "Name", "E-mail", "Allowed to attend"], ["A-1", "Asha Sample", "asha@sample.example", "maybe"]])) });
    expect(x.status).toBe(400); expect(x.json.code).toBe("bad_attend"); expect(x.json.error).toContain("Row 2 holds");
    // corrected: Yes, No and blank are all fine
    const ok = await upload(h, jar, { text: text.replace("not allowed", "Yes").replace("Nope", "").replace("N/A", "no") }); expect(ok.status).toBe(201); expect(ok.json).toMatchObject({ added: 5, cannotAttend: 2 });
  });

  test("an unreadable 'Allowed to attend' value is refused even when more than 200 other problems come first (the problem list is capped, the refusal is not), and a long list of rows is named in short", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const HEAD5 = "Flat / House / Member ID,Name,E-mail,Allowed to attend,Authorized to vote\n";
    const all = Array.from({ length: 300 }, (_, i) => `B-${i},Person ${i},p${i}@sample.example,sure,Yes`);   // 300 rows, every one unreadable
    const r = await upload(h, jar, { text: HEAD5 + all.join("\n") + "\nZ-9,Zed Sample,zed@sample.example,Yes,Yes\n" }); expect(r.status).toBe(400); expect(r.json.code).toBe("bad_attend");
    expect(r.json.error.length).toBeLessThan(400); expect(r.json.error).toContain("and 290 more"); expect(count(h, "att_lists")).toBe(0);
    // 250 rows with an unreadable 'Authorized to vote' fill the problem list (it holds 200) first; the one unreadable attend value comes last: still refused
    const lead = Array.from({ length: 250 }, (_, i) => `C-${i},Person ${i},c${i}@sample.example,Yes,perhaps`).join("\n");
    const r2 = await upload(h, jar, { text: HEAD5 + lead + "\nZ-9,Zed Sample,zed@sample.example,maybe,Yes\n" });
    expect(r2.status).toBe(400); expect(r2.json.code).toBe("bad_attend"); expect(r2.json.error).toContain("252");
  });

  test("the mobile number is kept only if it is at most 20 characters of digits and + ( ) - and spaces: 20 kept, 21 left blank, letters left blank (the 20 is the bound; the mutation {1,20} to {0,2000} must fail here)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const d20 = "1".repeat(20), d21 = "1".repeat(21), spaced = "+44 (0) 20 7946 0958";   // 20 characters
    const text = csvOf(`A-1,Asha Sample,${d20},a1@sample.example`, `A-2,Bharat Sample,${d21},a2@sample.example`, `A-3,Chitra Sample,${"9".repeat(2000)},a3@sample.example`, `A-4,Dev Sample,${spaced},a4@sample.example`, "A-5,Esha Sample,98765x43210,a5@sample.example", `A-6,Fay Sample,${"1 ".repeat(11)},a6@sample.example`);
    const r = await upload(h, jar, { text }); expect(r.status).toBe(201);
    const m = Object.fromEntries((h.raw.query("SELECT unit, mobile FROM att_people").all() as { unit: string; mobile: string }[]).map((x) => [x.unit, x.mobile]));
    expect(spaced.length).toBe(20); expect(m["A-1"]).toBe(d20); expect(m["A-2"]).toBe(""); expect(m["A-3"]).toBe(""); expect(m["A-4"]).toBe(spaced); expect(m["A-5"]).toBe(""); expect(m["A-6"]).toBe("");   // A-6 is 22 characters
    for (const v of Object.values(m)) { expect(v.length).toBeLessThanOrEqual(20); expect(v).toMatch(/^[0-9+() -]*$/); }
  });

  test("a cell is cut to 200 characters before anything reads it; a row whose name, flat or e-mail ID is that long is still left out for the same reason as before (what a normal sheet gets does not change)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const text = csvOf(`A-1,${"N".repeat(5000)},9000000201,a1@sample.example`, `${"F".repeat(5000)},Bharat Sample,9000000202,a2@sample.example`, `A-3,Chitra Sample,9000000203,${"c".repeat(5000)}@sample.example`, "A-4,Dev Sample,9000000204,dev@sample.example");
    const r = await upload(h, jar, { text }); expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ added: 1, skipped: { noName: 1, badUnit: 1, noEmail: 1 } });
    expect(r.json.problems.map((p: any) => p.message).sort()).toEqual(["The ID is too long (40 characters at most).", "The name is too long (120 characters at most)."]);
  });
});

// ------------------------------------------------------------------------------------------------------------------ the two sentences of SECURITY.md that A8 corrected (findings 2 and 3 of the A7 audit)
describe("SECURITY.md says what is true about a closed session and about 410 after an erase", () => {
  test("a closed session takes no mark through the service (409 closed), but the DATABASE does not refuse a mark row on it: the mark batch is the guard", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example", "B-2,Bharat Sample,9000000202,bharat@sample.example") }); const sid = r.json.list.id as string;
    const aid = (await h.call("POST", `/api/lists/${sid}/attendance/sessions`, { title: "Spring meeting", startsAt: "2026-12-05T18:00", mode: "in_person" }, jar)).json.session.id as string;
    expect((await h.call("POST", `/api/lists/${sid}/attendance/sessions/${aid}/close`, {}, jar)).status).toBe(200);
    const asha = (h.raw.query("SELECT person_key, snapshot_id, unit FROM att_people WHERE unit = 'A-1'").get() as { person_key: string; snapshot_id: string; unit: string });
    const viaService = await h.call("POST", `/api/lists/${sid}/attendance/sessions/${aid}/mark`, { voterId: asha.person_key }, jar); expect(viaService.status).toBe(409); expect(viaService.json.code).toBe("closed");
    expect(count(h, "att_marks")).toBe(0);
    h.raw.query("INSERT INTO att_marks (session_id, list_id, snapshot_id, person_key, method, marked_by, marked_at, unit_at_mark) VALUES (?, ?, ?, ?, 'organizer', 'p_raw000000001', 1, ?)").run(aid, sid, asha.snapshot_id, asha.person_key, asha.unit);
    expect(count(h, "att_marks")).toBe(1);   // the database let it in: this is the limit SECURITY.md now names
    expect(() => h.raw.query("UPDATE att_sessions SET status = 'open' WHERE id = ?").run(aid)).toThrow();   // ...while the closed session row itself is final
  });

  test("after an erase the list's own Organizer is told to sign in (401), a person who works on another list gets 410, and the public pages get 410", async () => {
    const h = await makeHarness(); const org = await h.staff("solo@sample.example"), both = await h.staff("both@sample.example");
    const a = await upload(h, org, { title: "List A", text: csvOf("A-1,Asha Sample,9000000201,asha@sample.example") });
    const b = await upload(h, both, { title: "List B", text: csvOf("B-1,Bharat Sample,9000000202,bharat@sample.example") });
    await h.call("POST", `/api/lists/${a.json.list.id}/team`, { email: "both@sample.example" }, org);   // a co-organizer of A who also organises B
    await commit(h.env, a.json.list.id, eraseListStatements(h.env, a.json.list.id, h.clock.now), "attendance.list_erased", await staffActor(h.env, "solo@sample.example", "organizer"), { people: 1 }, h.clock.now);
    expect((await h.call("GET", `/api/lists/${a.json.list.id}/attendance/sessions`, undefined, org)).status).toBe(401);
    const two = await h.call("GET", `/api/lists/${a.json.list.id}/attendance/sessions`, undefined, both); expect(two.status).toBe(410); expect(two.json.code).toBe("erased");
    expect((await h.call("GET", `/api/v/${a.json.list.link.split("/").pop()}/attendance`)).status).toBe(410);
    expect((await h.call("GET", `/api/lists/${b.json.list.id}/attendance/sessions`, undefined, both)).status).toBe(200);   // the other list is untouched
  });
});

// ------------------------------------------------------------------------------------------------------------------ the code itself
describe("the code of this slice", () => {
  test("no OR REPLACE, OR IGNORE or ON CONFLICT, no foreign keys switched off, no mail, no old table, one address normal form", () => {
    for (const f of ["src/roster.ts", "src/template.ts", "src/router.ts"]) {
      const src = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "");
      expect(src, f).not.toMatch(/INSERT\s+OR\s+(REPLACE|IGNORE)|UPDATE\s+OR\s+(REPLACE|IGNORE)|REPLACE\s+INTO|ON\s+CONFLICT/i);
      expect(src, f).not.toMatch(/foreign_keys/i);
      expect(src, f).not.toMatch(/\b(INTO|FROM|UPDATE)\s+(societies|voters)\b/i);
    }
    const roster = readFileSync("src/roster.ts", "utf8").replace(/\/\/.*$/gm, "");
    expect(roster).not.toMatch(/sendMail|from "\.\/mail"|fetch\(/);
    expect(roster).toContain("addressOf"); expect(roster).not.toMatch(/\.toLowerCase\(\)/);
    expect(roster).toMatch(/\.prepare\(/); expect((roster.match(/\.prepare\(/g) ?? []).length).toBeGreaterThan(3);
  });
});
