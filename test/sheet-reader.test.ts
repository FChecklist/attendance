// A3: the sheet reader (src/vendor/{csv,text,xlsx,importer,model}.ts).
// Ported from voter-list branch split-source: test/pure.test.ts (text cleaning, csv, xlsx and importer groups), test/attendance-round5.test.ts (CSV formula safety, test 2),
// test/round9.test.ts (several authorized people in a flat; capLabel). Changes from the source are named where they are made. All people are made up.
import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { parseDelimited, toCsv, csvCell } from "../src/vendor/csv";
import { cleanEmail, cleanMobile, cleanName, parseCapacity, parseDate, parseWeight, parseYesNo, unitKey, unitDisplay, undoSpreadsheetNumber, editDistance, capLabel } from "../src/vendor/text";
import { buildTemplateXlsx, readXlsx, TEMPLATE_HEADERS, TEMPLATE_CSV } from "../src/vendor/xlsx";
import { mapHeaders, parseUpload } from "../src/vendor/importer";
import { zipStored, crc32 } from "../src/vendor/zip";

const IN = { country: "India", ruleCode: 1 };
/** a made-up sheet: `units` flats, one owner each */
const sheet = (units: number): string => ["Flat / House / Member ID,Name,Capacity,Mobile,E-mail", ...Array.from({ length: units }, (_, i) => `A-${101 + i},Person ${i + 1},Owner,90000${String(i).padStart(5, "0")},p${i + 1}@sample.example`)].join("\n");

describe("text cleaning", () => {
  test("mobile: India formats are mended, bad ones are kept as typed", () => {
    expect(cleanMobile("+91 90000-00101")).toMatchObject({ value: "9000000101", ok: true, mended: true });
    expect(cleanMobile("09000000101").value).toBe("9000000101");
    expect(cleanMobile("9000000101.0")).toMatchObject({ value: "9000000101", ok: true });
    expect(cleanMobile("9.000000101E9").value).toBe("9000000101");
    expect(cleanMobile("1234567890")).toMatchObject({ ok: false, value: "1234567890" });
    expect(cleanMobile("98765")).toMatchObject({ ok: false });
    expect(cleanMobile("abc")).toMatchObject({ ok: false });
    expect(cleanMobile("")).toMatchObject({ ok: false, problem: "missing" });
    expect(cleanMobile("+971 50 123 4567", "United Arab Emirates")).toMatchObject({ ok: true, value: "971501234567" });
  });
  test("e-mail (addresses changed to the .example domain, which the e-mail check allows)", () => {
    expect(cleanEmail("  Asha@Sample.Example ")).toMatchObject({ value: "asha@sample.example", ok: true, mended: true });
    expect(cleanEmail("mailto:a@b.example,")).toMatchObject({ value: "a@b.example", ok: true });
    expect(cleanEmail("a@b").ok).toBe(false);
    expect(cleanEmail("a@b.example; c@d.example")).toMatchObject({ ok: false, problem: "two e-mail IDs in one box" });
    expect(cleanEmail("a..b@c.example").ok).toBe(false);
    expect(cleanEmail("").ok).toBe(false);
  });
  test("names: only shouted or lazily typed names change (a made-up name in place of the source's)", () => {
    expect(cleanName("ASHA SHARMA").value).toBe("Asha Sharma");
    expect(cleanName("o'brien   sean").value).toBe("O'Brien Sean");
    expect(cleanName("McDonald Ray").value).toBe("McDonald Ray");
    expect(cleanName("  Asha  ").value).toBe("Asha");
    expect(cleanName("आशा शर्मा").value).toBe("आशा शर्मा");
  });
  test("unit keys", () => {
    expect(unitKey("A-101")).toBe(unitKey("a 101"));
    expect(unitKey("A/101")).toBe("A101");
    expect(unitDisplay(" b - 7 ")).toBe("B - 7");
    expect(unitDisplay("101.0")).toBe("101");
    expect(undoSpreadsheetNumber("1.01E2")).toBe("101");
  });
  test("capacity, yes/no, weight, dates", () => {
    expect(parseCapacity("co owner")).toBe("Co-owner"); expect(parseCapacity("TENANT")).toBe("Tenant"); expect(parseCapacity("lodger")).toBeNull();
    expect(parseYesNo("Y")).toBe(true); expect(parseYesNo("")).toBeNull(); expect(parseYesNo("maybe")).toBeUndefined(); expect(parseYesNo("No")).toBe(false);
    expect(parseWeight("1")).toBe(1000); expect(parseWeight("2.5")).toBe(2500); expect(parseWeight("1,000")).toBe(1000000); expect(parseWeight("2,5")).toBe(2500);
    expect(parseWeight("0")).toBeUndefined(); expect(parseWeight("-1")).toBeUndefined(); expect(parseWeight("abc")).toBeUndefined(); expect(parseWeight("")).toBeNull();
    expect(parseDate("15/11/2026")).toBe("2026-11-15"); expect(parseDate("2026-11-15")).toBe("2026-11-15"); expect(parseDate("6 Nov 2026")).toBe("2026-11-06");
    expect(parseDate("31/02/2026")).toBeUndefined(); expect(parseDate("46000")).toBe("2025-12-09"); expect(parseDate("")).toBeNull(); expect(parseDate("soon")).toBeUndefined();
  });
  test("edit distance", () => { expect(editDistance("asha", "ashaa")).toBe(1); expect(editDistance("abc", "xyz", 1)).toBeGreaterThan(1); });
  test("capLabel maps only the first role (round9)", () => {
    expect(capLabel("Owner")).toBe("Owner / 1st Name in Registration");
    expect(capLabel("Co-owner")).toBe("Co-owner"); expect(capLabel("Tenant")).toBe("Tenant"); expect(capLabel("")).toBe(""); expect(capLabel(null)).toBe("");
  });
});

describe("csv", () => {
  test("quotes, embedded commas and line breaks, BOM, CRLF", () => {
    const t = '﻿a,b,c\r\n"x, y","say ""hi""","l1\nl2"\r\n\r\n1,2,3';
    expect(parseDelimited(t)).toEqual([["a", "b", "c"], ["x, y", 'say "hi"', "l1\nl2"], ["1", "2", "3"]]);
  });
  test("sniffs tab (paste from a sheet) and semicolon", () => {
    expect(parseDelimited("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseDelimited("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  test("unterminated quote is refused", () => { expect(() => parseDelimited('a,"b\n1,2')).toThrow(/quotation/); });
  test("formula injection is defused on the way out", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+91")).toBe("'+91"); expect(csvCell("@a")).toBe("'@a"); expect(csvCell("plain")).toBe("plain");
    expect(toCsv([["a", "b,c"]])).toBe('a,"b,c"\r\n');
  });
  test("round trip of a made-up sheet (the source used its synthetic generator, which is not in this slice)", () => {
    const rows = parseDelimited(sheet(10)); expect(rows.length).toBe(11);
    expect(parseDelimited(toCsv(rows))).toEqual(rows);
  });
  // attendance-round5 test 2, same assertions
  test("CSV cells that start like a formula are defused, in every column of the sheet (attendance-round5 #2)", () => {
    for (const v of ["=1+1", "+2", "-2+3", "@x", "\t=1", "\r=1", "=cmd|' /C calc'!A0"]) expect(csvCell(v).replace(/^"/, "").startsWith("'"), JSON.stringify(v)).toBe(true);
    const bad = ["=1+1", "+2", "-2+3", "@x", "\tsum"];
    const out = toCsv([["Flat / House / Member ID", "Name"], ...bad.map((b) => [b, b, b])]);
    for (const line of out.split("\r\n").slice(1)) for (const cell of line.split(",")) expect(/^"?[=+\-@\t\r]/.test(cell), cell).toBe(false);
    expect(out).toContain("'=1+1,'=1+1"); expect(out).toContain("'+2"); expect(out).toContain("'-2+3"); expect(out).toContain("'@x");
  });
  test("our own export reads back: the importer drops only the leading apostrophe", async () => {
    const out = toCsv([["Flat / House / Member ID", "Name"], ["=A1", "+Bela"]]);
    const p = await parseUpload({ format: "csv", text: out }, IN);
    expect(p.rows[0]!.name).toBe("+Bela");
  });
  test("size limits", () => {
    expect(() => parseDelimited("a".repeat(3_000_001))).toThrow(/3 MB/);
    expect(() => parseDelimited(Array.from({ length: 6100 }, (_, i) => `r${i}`).join("\n"))).toThrow(/6000 rows/);
  });
});

describe("xlsx", () => {
  test("the template reads back as its own headings and has no people; the three cut columns are now unknown (CHANGED: the source mapped all 11)", async () => {
    const t = await readXlsx(buildTemplateXlsx({ rows: 5 }));
    const hm = mapHeaders(t);
    expect(hm.headerIndex).toBe(3);
    expect(Object.keys(hm.map).length).toBe(TEMPLATE_HEADERS.length - 3);
    expect(hm.unknown).toEqual(["Weight", "Dues paid on (date)", "Reason (if not allowed to vote)"]);
    expect(parseDelimited(TEMPLATE_CSV)[0]).toEqual([...TEMPLATE_HEADERS]);
  });
  test("the template title is a parameter", async () => {
    const t = await readXlsx(buildTemplateXlsx({ rows: 2, title: "Attendance list template" }));
    expect(t[0]![0]).toContain("Attendance list template");
  });
  test("a compressed workbook with shared strings, numbers, booleans and a date cell", async () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    const ssx = `<sst><si><t>Flat / House / Member ID</t></si><si><t>Name</t></si><si><t>Mobile</t></si><si><t>Dues paid on (date)</t></si><si><t>A-101</t></si><si><r><t>Asha </t></r><r><t>&amp; Co</t></r></si></sst>`;
    const sheetX = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="E1" t="s"><v>3</v></c></row><row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="C2"><v>9.000000101E9</v></c><c r="E2" s="1"><v>46000</v></c></row></sheetData></worksheet>`;
    const styles = `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`;
    const wb = `<workbook><sheets><sheet name="S" sheetId="1" r:id="rId9"/></sheets></workbook>`;
    const rels = `<Relationships><Relationship Id="rId9" Type="x" Target="worksheets/sheetX.xml"/></Relationships>`;
    const files = [["xl/workbook.xml", wb], ["xl/_rels/workbook.xml.rels", rels], ["xl/sharedStrings.xml", ssx], ["xl/styles.xml", styles], ["xl/worksheets/sheetX.xml", sheetX]] as const;
    const t = await readXlsx(deflateZip(files.map(([n, s]) => ({ name: n, data: enc(s) }))));
    expect(t[0]).toEqual(["Flat / House / Member ID", "Name", "Mobile", "", "Dues paid on (date)"]);
    expect(t[1]).toEqual(["A-101", "Asha & Co", "9.000000101E9", "", "2025-12-09"]);
  });
  test("not a zip, and a zip bomb, are refused with a plain message", async () => {
    await expect(readXlsx(new TextEncoder().encode("hello, this is not a spreadsheet at all......"))).rejects.toThrow(/Excel/);
    const big = new Uint8Array(40_000_000); // 40 MB of zeros deflates to ~40 KB
    const z = deflateZip([{ name: "xl/workbook.xml", data: new TextEncoder().encode("<workbook><sheets><sheet name='a' r:id='rId1'/></sheets></workbook>") }, { name: "xl/worksheets/sheet1.xml", data: big }]);
    await expect(readXlsx(z)).rejects.toThrow(/unreasonable|expands/);
  });
});

/** test helper: a zip with really deflated entries */
function deflateZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const u16 = (v: number) => [v & 255, (v >> 8) & 255], u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const parts: number[][] = [], central: number[][] = []; let off = 0;
  for (const f of files) {
    const name = [...new TextEncoder().encode(f.name)], comp = [...deflateRawSync(f.data)], crc = crc32(f.data);
    const lh = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(comp.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...name];
    central.push([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(comp.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off), ...name]);
    parts.push(lh, comp); off += lh.length + comp.length;
  }
  const cd = central.flat(); const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cd.length), ...u32(off), ...u16(0)];
  return new Uint8Array([...parts.flat(), ...cd, ...end]);
}

describe("importer (cut: no reason, weight or dues columns)", () => {
  test("a clean sheet: rows, no problems, nothing missing", async () => {
    const p = await parseUpload({ format: "csv", text: sheet(40) }, IN);
    expect(p.rowsRead).toBe(40); expect(p.rows.length).toBe(40);
    expect(p.missingColumns).toEqual([]); expect(p.problems).toEqual([]); expect(p.unknownColumns).toEqual([]);
    expect(p.rows[0]).toMatchObject({ unit: "A-101", unitKey: "A101", name: "Person 1", email: "p1@sample.example", mobile: "9000000000", capacity: "Owner" });
    expect(p.rows.every((r) => r.isVoter === true)).toBe(true); // a flat with one person is marked: the Organizer's upload decides
  });
  test("untidy values are mended and counted; a unit written two ways reads one way and nobody is lost", async () => {
    const text = ["ID,Name,Mobile,E-mail", "a 101,ASHA ONE,+91 90000-00101,Asha@Sample.Example", "A-101,Bela Two,9000000102,bela@sample.example", "A-101,Chand Three,9000000103,chand@sample.example"].join("\n");
    const p = await parseUpload({ format: "csv", text }, IN);
    const kinds = p.mends.map((m) => m.kind);
    for (const k of ["unit_tidy", "unit_variants", "name_case", "mobile_format", "email_format", "capacity_blank_nocol"]) expect(kinds).toContain(k);
    expect(p.rows.map((r) => r.unit)).toEqual(["A-101", "A-101", "A-101"]);
    expect(p.rows[0]).toMatchObject({ name: "Asha One", mobile: "9000000101", email: "asha@sample.example", capacity: null });
  });
  test("a sheet in the wrong shape is refused plainly", async () => {
    await expect(parseUpload({ format: "csv", text: "foo,bar\n1,2" }, IN)).rejects.toThrow(/heading row/);
    await expect(parseUpload({ format: "paste", text: "   " }, IN)).rejects.toThrow(/nothing to read/);
    await expect(parseUpload({ format: "csv", text: "ID,Name\n" }, IN)).rejects.toThrow(/no people/);
    await expect(parseUpload({ format: "xlsx", bytes: new Uint8Array() }, IN)).rejects.toThrow(/empty/);
  });
  test("partial data is welcome: a column can be missing and is reported as such", async () => {
    const p = await parseUpload({ format: "paste", text: "ID\tName\nA-1\tAsha\nA-2\tBharat" }, IN);
    expect(p.missingColumns).toEqual(["mobile", "email"]);
    expect(p.rows.map((r) => [r.mobile, r.email])).toEqual([["", ""], ["", ""]]);
  });
  test("unparseable cells are kept and reported by row, not guessed (the source also reported a bad weight; that column is cut)", async () => {
    const p = await parseUpload({ format: "csv", text: "ID,Name,Mobile,E-mail,Voter\nA-1,Asha,9000000101,a@s.example,maybe" }, IN);
    expect(p.problems.map((x) => x.field)).toEqual(["voter"]);
  });
  test("a heading repeated halfway down is skipped", async () => {
    const p = await parseUpload({ format: "csv", text: "ID,Name\nA-1,Asha\nID,Name\nA-2,Bharat" }, IN);
    expect(p.rowsRead).toBe(2);
  });
  test("the cut columns are not read: weight, dues and reason are unknown columns and leave no field on a row", async () => {
    const text = "ID,Name,Mobile,E-mail,Weight,Dues paid on,Reason (if not allowed to vote)\nA-1,Asha,9000000101,a@s.example,heavy,soon,Tenant";
    const p = await parseUpload({ format: "csv", text }, IN);
    expect(p.problems).toEqual([]); // "heavy" and "soon" were problems in the source
    expect(p.unknownColumns).toEqual(["Weight", "Dues paid on", "Reason (if not allowed to vote)"]);
    expect([...p.mapped].sort()).toEqual(["email", "mobile", "name", "unit"]);
    for (const k of ["weightMilli", "duesPaidOn", "noVoteReason", "noVoteNote"]) expect(k in p.rows[0]!, k).toBe(false);
    expect(p.rows[0]!.isVoter).toBe(true); // a Reason no longer turns a person into a non-voter
  });
  test("several people in a flat may be marked authorized; the rest of that flat stay undecided (round9)", async () => {
    const csv = ["Flat / House / Member ID,Name,Capacity,Mobile,E-mail,Authorized to vote (Yes or leave blank)",
      "D-1,Asha One,Owner,9000000301,a1@sample.example,Yes", "D-1,Bela Two,Co-owner,9000000302,b2@sample.example,Yes", "D-1,Chandra Three,Tenant,9000000303,c3@sample.example,",
      "D-2,Dev One,Owner,9000000304,d1@sample.example,", "D-2,Esha Two,Co-owner,9000000305,e2@sample.example,", "D-3,Farid Only,Owner,9000000306,f1@sample.example,"].join("\n");
    const p = await parseUpload({ format: "csv", text: csv }, { country: "India", ruleCode: 2 });
    const by = (n: string) => p.rows.find((r) => r.name === n)!.isVoter;
    expect([by("Asha One"), by("Bela Two"), by("Chandra Three")]).toEqual([true, true, null]);
    expect([by("Dev One"), by("Esha Two")]).toEqual([null, null]);
    expect(by("Farid Only")).toBe(true);
  });
  test("an .xlsx read through parseUpload", async () => {
    const files = [["xl/workbook.xml", `<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`], ["xl/worksheets/sheet1.xml", `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ID</t></is></c><c r="B1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>B-7</t></is></c><c r="B2" t="inlineStr"><is><t>Ravi Test</t></is></c></row></sheetData></worksheet>`]] as const;
    const p = await parseUpload({ format: "xlsx", bytes: zipStored(files.map(([name, s]) => ({ name, data: new TextEncoder().encode(s) }))) }, IN);
    expect(p.rows).toHaveLength(1); expect(p.rows[0]).toMatchObject({ unit: "B-7", name: "Ravi Test" });
  });
});
