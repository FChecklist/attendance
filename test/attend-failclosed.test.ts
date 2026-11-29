// A8 fix round 2, audit B4: "Allowed to attend: No" must not be lost without a word. The REAL upload is refused (plain message naming rows or headings, nothing written) when
//   * the same person is on two rows that disagree (one Yes, one No), whichever comes first;
//   * the attend cell of an .xlsx is an error, a formula with no saved result, a shared string that is not there, or is cut by the 200-character limit (also csv and paste);
//   * two columns are headed like "Allowed to attend".
// The preview (dryRun) shows the same, and says that the upload would be refused. All people are made up.
import { describe, expect, test } from "bun:test";
import { zipStored } from "../src/vendor/zip";
import { makeHarness, type Harness, type Jar } from "./harness";

const te = new TextEncoder();
const upload = (h: Harness, jar: Jar, body: object) => h.call("POST", "/api/attendance/rosters", { title: "Spring list", format: "paste", ...body }, jar);
const count = (h: Harness, table: string) => (h.raw.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inl = (ref: string, s: string) => `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(s)}</t></is></c>`;
/** An .xlsx whose first sheet is `rows` of text, except that a cell may be given as raw XML (`{ xml }`), and an optional sharedStrings part. */
type Cell = string | { xml: string };
function xlsx(rows: Cell[][], sharedStrings?: string): Uint8Array {
  const body = rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => (typeof c === "string" ? inl(`${String.fromCharCode(65 + j)}${i + 1}`, c) : c.xml.replace("@", `${String.fromCharCode(65 + j)}${i + 1}`))).join("")}</row>`).join("");
  const files = [
    { name: "xl/workbook.xml", data: te.encode('<workbook xmlns:r="x"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>') },
    { name: "xl/_rels/workbook.xml.rels", data: te.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
    { name: "xl/worksheets/sheet1.xml", data: te.encode(`<worksheet><sheetData>${body}</sheetData></worksheet>`) },
  ];
  if (sharedStrings !== undefined) files.push({ name: "xl/sharedStrings.xml", data: te.encode(sharedStrings) });
  return zipStored(files);
}
const H = ["Flat / House / Member ID", "Name", "E-mail", "Allowed to attend"];
const csv = (rows: string[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
const asa = ["A-1", "Asha Sample", "asha@sample.example"], bha = ["A-2", "Bharat Sample", "bharat@sample.example"];

/** The same table through paste, csv and xlsx (as text cells). */
const bodies = (rows: string[][]): Array<[string, object]> => [["paste", { format: "paste", text: csv(rows) }], ["csv", { format: "csv", text: csv(rows) }], ["xlsx", { format: "xlsx", base64: b64(xlsx(rows)) }]];

async function refused(h: Harness, jar: Jar, body: object, parts: string[]) {
  const pre = await upload(h, jar, { ...body, dryRun: true });
  expect(pre.status).toBe(200); expect(pre.json.attendCheck.wouldRefuse).toBeTruthy();   // the preview says so
  const r = await upload(h, jar, body);
  expect(r.status).toBe(400); expect(r.json.code).toBe("bad_attend");
  for (const p of parts) expect(r.json.error).toContain(p);
  expect(r.json.error).not.toContain("sample.example"); expect(r.json.error).not.toContain("Asha");
  expect(count(h, "att_lists")).toBe(0); expect(count(h, "att_people")).toBe(0); expect(count(h, "audit_entries")).toBe(0);
  return r.json.error as string;
}

describe("B4a: the same person on two rows that disagree", () => {
  const cases: Array<[string, string[][], string[]]> = [
    ["Yes, then No", [H, [...asa, "Yes"], [...asa, "No"], [...bha, "Yes"]], ["2, 3"]],
    ["No, then Yes", [H, [...asa, "No"], [...asa, "Yes"], [...bha, "Yes"]], ["2, 3"]],
    ["blank (means Yes), then No", [H, [...asa, ""], [...asa, "No"]], ["2, 3"]],
    ["the address in another case and the flat written 'A 1'", [H, ["A-1", "Asha Sample", "asha@sample.example", "Yes"], ["A 1", "Asha S", "ASHA@Sample.Example", "No"]], ["2, 3"]],
  ];
  for (const [what, rows, parts] of cases) for (const [fmt, body] of bodies(rows)) {
    test(`${what} (${fmt}): refused, rows named, preview says so`, async () => {
      const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
      const msg = await refused(h, jar, body, parts); expect(msg).toContain("different answers");
    });
  }
  test("a person on two rows that AGREE is fine (the second is a duplicate); two different people are not a conflict", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const yy = await upload(h, jar, { text: csv([H, [...asa, "Yes"], [...asa, "yes"], [...bha, "No"]]) }); expect(yy.status).toBe(201); expect(yy.json).toMatchObject({ added: 2, cannotAttend: 1 });
    const nn = await upload(h, jar, { text: csv([H, [...asa, "No"], [...asa, "n"]]) }); expect(nn.status).toBe(201); expect(nn.json).toMatchObject({ added: 1, cannotAttend: 1 });
  });
});

describe("B4b: a cell the reader cannot read in the attend column", () => {
  const sheetWith = (cell: Cell, ss?: string) => b64(xlsx([H, ["A-1", "Asha Sample", "asha@sample.example", cell as string]], ss));
  const raw: Array<[string, Cell, string | undefined]> = [
    ["an error cell (#N/A)", { xml: '<c r="@" t="e"><v>#N/A</v></c>' }, undefined],
    ["an error cell (#REF!) with a style", { xml: '<c r="@" s="1" t="e"><v>#REF!</v></c>' }, undefined],
    ["a formula with no saved value", { xml: '<c r="@"><f>VLOOKUP(A2,Z:Z,1,0)</f></c>' }, undefined],
    ["a formula with no saved value (string type)", { xml: '<c r="@" t="str"><f>B2</f></c>' }, undefined],
    ["a shared string out of range", { xml: '<c r="@" t="s"><v>7</v></c>' }, "<sst><si><t>Yes</t></si></sst>"],
    ["a shared string with no shared strings part", { xml: '<c r="@" t="s"><v>0</v></c>' }, undefined],
    ["a shared string with a broken index", { xml: '<c r="@" t="s"><v>x</v></c>' }, "<sst><si><t>Yes</t></si></sst>"],
    ["a shared string cell with no value", { xml: '<c r="@" t="s"></c>' }, "<sst><si><t>Yes</t></si></sst>"],
  ];
  for (const [what, cell, ss] of raw) {
    test(`xlsx: ${what} is refused, with the row`, async () => {
      const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
      const msg = await refused(h, jar, { format: "xlsx", base64: sheetWith(cell, ss) }, ["Row 2"]); expect(msg).toContain("Allowed to attend");
      const pre = await upload(h, jar, { format: "xlsx", base64: sheetWith(cell, ss), dryRun: true }); expect(pre.json.attendCheck.unreadableRows).toEqual([2]);
    });
  }
  test("xlsx: what IS readable still works: a formula with a saved No, a shared string, FALSE, 0, an empty cell, a formula that saved an empty text", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const rows: Cell[][] = [H,
      ["A-1", "Asha Sample", "asha@sample.example", { xml: '<c r="@" t="str"><f>"No"</f><v>No</v></c>' }],
      ["A-2", "Bharat Sample", "bharat@sample.example", { xml: '<c r="@" t="s"><v>0</v></c>' }],
      ["A-3", "Chitra Sample", "chitra@sample.example", { xml: '<c r="@" t="b"><v>0</v></c>' }],
      ["A-4", "Dev Sample", "dev@sample.example", { xml: '<c r="@"><v>0</v></c>' }],
      ["A-5", "Esha Sample", "esha@sample.example", { xml: '<c r="@" s="1"/>' }],
      ["A-6", "Farid Sample", "farid@sample.example", { xml: '<c r="@" t="str"><f>""</f><v></v></c>' }]];
    const r = await upload(h, jar, { format: "xlsx", base64: b64(xlsx(rows, "<sst><si><t>Yes</t></si></sst>")) });
    expect(r.status).toBe(201); expect(r.json).toMatchObject({ added: 6, cannotAttend: 3 });
  });
  test("a value cut by the 200-character limit is unreadable: 'No' then 300 spaces then x (the source refused it) in csv, paste and xlsx; a long value of any kind too", async () => {
    for (const cellText of ["No" + " ".repeat(300) + "x", "No" + " ".repeat(400), "Yes" + " ".repeat(250) + "perhaps", "N".repeat(500)]) for (const [fmt, body] of bodies([H, [...asa, cellText]])) {
      const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
      const msg = await refused(h, jar, body, ["Row 2"]); expect(msg, fmt).toContain("Allowed to attend");
    }
  });
  test("a value of 199 characters that reads as No is still No (the limit cuts nothing)", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const r = await upload(h, jar, { text: csv([H, [...asa, "No" + " ".repeat(150)]]) }); expect(r.status).toBe(201); expect(r.json.cannotAttend).toBe(1);
  });
});

describe("B4c: two columns that both match the attend headings", () => {
  const rows = (a: string, b: string): string[][] => [["Flat / House / Member ID", "Name", "E-mail", "Allowed to attend", "Attend"], [...asa, a, b]];
  for (const [what, a, b] of [["first blank, second No", "", "No"], ["first Yes, second No", "Yes", "No"], ["both Yes", "Yes", "Yes"], ["both blank", "", ""]] as const) for (const [fmt, body] of bodies(rows(a, b))) {
    test(`${what} (${fmt}): refused, both headings named`, async () => {
      const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
      const msg = await refused(h, jar, body, ["Allowed to attend", "Attend"]); expect(msg).toContain("Two columns");
      const pre = await upload(h, jar, { ...body, dryRun: true }); expect(pre.json.attendCheck.headings).toEqual(["Allowed to attend", "Attend"]);
    });
  }
  test("one attend column is fine; a heading that is not recognised ('Attendance allowed') is listed as unknown in the preview and NOT read", async () => {
    const h = await makeHarness(); const jar = await h.staff("solo@sample.example");
    const t = csv([["Flat / House / Member ID", "Name", "E-mail", "Attendance allowed"], [...asa, "No"]]);
    const pre = await upload(h, jar, { text: t, dryRun: true }); expect(pre.status).toBe(200); expect(pre.json.unknownColumns).toContain("Attendance allowed");
    const r = await upload(h, jar, { text: t }); expect(r.status).toBe(201); expect(r.json.cannotAttend).toBe(0);   // documented: not read
  });
});
