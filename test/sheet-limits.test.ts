// A8 fix round 2, audit B3: the TOTAL work of reading one .xlsx is bounded, not only its growth. Hard limits are checked while reading, each with a plain refusal message
// (the same messages are in UPLOAD_ERRORS, so they reach the person). Each limit is tested at the limit (accepted) and one over (refused).
import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { UPLOAD_ERRORS } from "../src/error-messages";
import { LIMITS, readXlsx } from "../src/vendor/xlsx";
import { parseUpload } from "../src/vendor/importer";
import { crc32 } from "../src/vendor/zip";

const te = new TextEncoder();
function deflateZip(files: Array<[string, string]>): Uint8Array {
  const u16 = (v: number) => [v & 255, (v >> 8) & 255], u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const parts: Uint8Array[] = [], central: number[] = []; let off = 0;
  for (const [n, s] of files) {
    const data = te.encode(s), name = [...te.encode(n)], comp = deflateRawSync(data), crc = crc32(data);
    const lh = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(comp.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...name]);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(comp.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off), ...name);
    parts.push(lh, comp); off += lh.length + comp.length;
  }
  const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(central.length), ...u32(off), ...u16(0)];
  const out = new Uint8Array(off + central.length + end.length); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; } out.set(central, o); o += central.length; out.set(end, o); return out;
}
const WB: [string, string] = ["xl/workbook.xml", '<workbook xmlns:r="x"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'];
const RELS: [string, string] = ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'];
const sheet = (inner: string): [string, string] => ["xl/worksheets/sheet1.xml", `<worksheet><sheetData>${inner}</sheetData></worksheet>`];
const HDR = `<row r="1"><c r="A1" t="inlineStr"><is><t>Flat / House / Member ID</t></is></c><c r="B1" t="inlineStr"><is><t>Name</t></is></c></row>`;
const book = (...f: Array<[string, string]>) => deflateZip([WB, RELS, ...f]);
const MSG = {
  cells: "This Excel file has more than 400,000 cells. Please split the list.",
  rows: "This Excel file has more than 100,000 rows. Please split the list.",
  strings: "This Excel file has more than 400,000 shared strings. Please split the list.",
  styles: "This Excel file has more than 65,000 cell styles. Please save it again without the extra formatting.",
  formats: "This Excel file has more than 1,000 number formats. Please save it again without the extra formatting.",
  unpacked: "This Excel file expands to an unreasonable size.",
};
const rep = (s: string, n: number) => s.repeat(n);

describe("the limits are the ones the audit asked for, and their messages reach the person", () => {
  test("numbers", () => { expect(LIMITS).toEqual({ unpacked: 16_000_000, cells: 400_000, rows: 100_000, strings: 400_000, styles: 65_000, formats: 1000 }); });
  test("every message is one the upload form shows (UPLOAD_ERRORS)", () => { for (const m of Object.values(MSG)) expect(UPLOAD_ERRORS).toContain(m); });
});

describe("each limit: at the limit accepted, one over refused", () => {
  test("cell styles (<xf> in cellXfs): 65,000 ok, 65,001 refused", async () => {
    const mk = (n: number) => book(sheet(HDR), ["xl/styles.xml", `<styleSheet><cellXfs>${rep('<xf numFmtId="0"/>', n)}</cellXfs></styleSheet>`]);
    await readXlsx(mk(65_000));
    await expect(readXlsx(mk(65_001))).rejects.toThrow(MSG.styles);
  });
  test("number formats (<numFmt>): 1,000 ok, 1,001 refused", async () => {
    const mk = (n: number) => book(sheet(HDR), ["xl/styles.xml", `<styleSheet><numFmts>${Array.from({ length: n }, (_, i) => `<numFmt numFmtId="${200 + i}" formatCode="0.00"/>`).join("")}</numFmts></styleSheet>`]);
    await readXlsx(mk(1000));
    await expect(readXlsx(mk(1001))).rejects.toThrow(MSG.formats);
  });
  test("shared strings: 400,000 ok, 400,001 refused", async () => {
    const mk = (n: number) => book(sheet(HDR), ["xl/sharedStrings.xml", `<sst>${rep("<si></si>", n)}</sst>`]);
    await readXlsx(mk(400_000));
    await expect(readXlsx(mk(400_001))).rejects.toThrow(MSG.strings);
  });
  test("cells: 400,000 ok, 400,001 refused (columns past the 60th count too)", async () => {
    const mk = (n: number) => book(sheet(`<row r="1">${rep(`<c r="ZZ1"/>`, n)}</row>`));
    await readXlsx(mk(400_000));
    await expect(readXlsx(mk(400_001))).rejects.toThrow(MSG.cells);
  });
  test("rows (<row> elements): 100,000 ok, 100,001 refused", async () => {
    const mk = (n: number) => book(sheet(rep(`<row r="1"/>`, n)));
    await readXlsx(mk(100_000));
    await expect(readXlsx(mk(100_001))).rejects.toThrow(MSG.rows);
  });
  test("unpacked size of ALL the parts read: 15 MB in total is ok, 17 MB in total is refused even when no part is over 16 MB", async () => {
    const pad = (n: number) => " ".repeat(n);
    await readXlsx(book(sheet(HDR + pad(7_000_000)), ["xl/styles.xml", `<styleSheet>${pad(7_000_000)}</styleSheet>`]));   // about 14 MB in all
    await expect(readXlsx(book(sheet(HDR + pad(9_000_000)), ["xl/styles.xml", `<styleSheet>${pad(8_000_000)}</styleSheet>`]))).rejects.toThrow(MSG.unpacked);   // 17 MB in all
    await expect(readXlsx(book(sheet(HDR + pad(16_500_000))))).rejects.toThrow(MSG.unpacked);   // one part over the limit
  });
});

describe("a normal sheet is not touched by the limits", () => {
  test("6,000 rows of 66 columns (the widest a sheet can be and still be read, 396,000 cells) is accepted", async () => {
    const cells = (r: number) => Array.from({ length: 66 }, (_, c) => `<c r="${c < 26 ? String.fromCharCode(65 + c) : "A" + String.fromCharCode(65 + c - 26)}${r}"><v>${c}</v></c>`).join("");
    const rows = [HDR]; for (let r = 2; r <= 6000; r++) rows.push(`<row r="${r}">${cells(r)}</row>`);
    const t = await readXlsx(book(sheet(rows.join(""))));
    expect(t.length).toBe(6000);
  });
  test("date styles are decided once per number format and give the same answer for every style that uses it", async () => {
    const styles = `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="0.00"/></numFmts><cellXfs>${rep('<xf numFmtId="164"/>', 50)}<xf numFmtId="165"/><xf numFmtId="14"/></cellXfs></styleSheet>`;
    const row = `<row r="2"><c r="A2" s="7"><v>45000</v></c><c r="B2" s="50"><v>45000</v></c><c r="C2" s="51"><v>45000</v></c><c r="D2" s="0"><v>45000</v></c></row>`;
    const t = await readXlsx(book(sheet(HDR + row), ["xl/styles.xml", styles]));
    expect(t[1]).toEqual(["2023-03-15", "45000", "2023-03-15", "2023-03-15"]);
  });
  test("a limit refusal comes through the importer as the same plain message", async () => {
    await expect(parseUpload({ format: "xlsx", bytes: book(sheet(rep(`<row r="1"/>`, 100_001))) }, { country: "India", ruleCode: 1 })).rejects.toThrow(MSG.rows);
  });
});
