// A8 fix round 1: the new sheet reader (src/vendor/xlsx.ts, found its tags with indexOf scans) must read every sheet exactly as the source reader did
// (test/stress/xlsx-reference.ts: the source's reader with its regular expressions, used only here). Made-up sheets, and random "tag soup": random tags in random order, many of them
// unterminated, nested wrongly or missing their ">" (small, so that the old reader finishes). Every case must give the same rows, or the same plain error message.
import { describe, expect, test } from "bun:test";
import { readXlsx } from "../src/vendor/xlsx";
import { readXlsx as readXlsxOld } from "./stress/xlsx-reference";
import { zipStored } from "../src/vendor/zip";
import { parseDelimited } from "../src/vendor/csv";
import { cleanEmail, cleanName, squeeze } from "../src/vendor/text";

const te = new TextEncoder();
const zip = (sheet: string, extra: Record<string, string> = {}) => zipStored(Object.entries({
  "xl/workbook.xml": '<workbook xmlns:r="x"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId2" Target="styles.xml"/><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  "xl/worksheets/sheet1.xml": sheet, ...extra,
}).map(([name, s]) => ({ name, data: te.encode(s) })));
const both = async (z: Uint8Array) => {
  const a = await readXlsx(z).then((r) => ({ r }), (e) => ({ e: String((e as Error).message) }));
  // the ONE difference that is meant: a cell is cut to 200 characters (src/vendor/csv.ts MAX_CELL), so the source's answer is cut the same way before it is compared
  const b = await readXlsxOld(z).then((r) => ({ r: r.map((row) => row.map((c) => c.slice(0, 200))) }), (e) => ({ e: String((e as Error).message) }));
  return [a, b] as const;
};
// a deterministic random number generator, so a failure can be repeated
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

describe("the linear sheet reader reads like the source reader", () => {
  test("well-formed sheets: inline strings, shared strings, numbers, booleans, errors, dates, empty cells, gaps, phonetic hints, entities, self-closing rows and cells", async () => {
    const styles = '<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="0.00"/></numFmts><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>';
    const sst = '<sst><si><t>Flat / House / Member ID</t></si><si><t>Na</t><r><t>me</t></r></si><si><t xml:space="preserve"> A &amp; B </t><rPh sb="0"><t>ignored</t></rPh></si><si><t>E-mail</t></si></sst>';
    const sheet = '<worksheet><sheetData>'
      + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>3</v></c><c r="D1" t="inlineStr"><is><t>Allowed to attend</t></is></c></row>'
      + '<row r="2"><c r="A2" t="inlineStr"><is><t>A-1</t></is></c><c r="B2" t="s"><v>2</v></c><c r="C2" t="inlineStr"><is><t>a&lt;b&gt;@sample.example</t></is></c><c r="D2" t="b"><v>1</v></c></row>'
      + '<row r="3"/><row r="5" spans="1:4"><c r="A5"><v>101</v></c><c r="C5" s="1"><v>45000</v></c><c r="E5" t="e"><v>#N/A</v></c><c r="F5" s="2"><v>45001.5</v></c><c r="G5" s="3"><v>3.5</v></c><c r="H5"/></row>'
      + '<row r="6"><c t="inlineStr"><is><r><t>Rich </t></r><r><t>text &#x41;&#66;</t></r></is></c><c r="Z6"><v>1</v></c></row>'
      + '</sheetData></worksheet>';
    const [a, b] = await both(zip(sheet, { "xl/styles.xml": styles, "xl/sharedStrings.xml": sst }));
    expect(a).toEqual(b); const rr = (a as { r: string[][] }).r; expect(rr.length).toBe(6); expect(rr[1]![0]).toBe("A-1"); expect(rr[4]![2]).toBe("2023-03-15");
  });

  test("the template of the source and the template of this service read the same", async () => {
    const { buildTemplateXlsx } = await import("../src/template");
    const { buildTemplateXlsx: old } = await import("../src/vendor/xlsx");
    for (const z of [buildTemplateXlsx(50), old({ rows: 50 })]) { const [a, b] = await both(z); expect(a).toEqual(b); expect((a as { r: string[][] }).r.length).toBeGreaterThan(3); }
  });

  test("random tag soup in the sheet: 600 sheets of broken, unterminated and nested tags give the same rows or the same message", async () => {
    const toks = ['<row r="1">', '<row r="2">', '<row r="3"/>', "<row>", "</row>", '<row r="4" ', '<row ', '<c r="A1" t="inlineStr">', '<c r="B1" t="s">', '<c r="C2" s="1">', '<c r="D2"/>', "<c>", '<c t="b">', '<c t="e">', "</c>", "<is>", "</is>", "<t>", '<t xml:space="preserve">', "</t>", "<v>", "</v>", "<rPh>", "</rPh>", "<r>", "</r>",
      "abc", "A-1", "12", "45000", " ", "&amp;", "&lt;", "&#65;", "x@sample.example", ">", "<", "/>", "<rowx>", "<column>", "<cx>", "<tc>", "<vv>"];
    const sst = ["<si>", "</si>", "<t>", "</t>", "<rPh>", "</rPh>", "Flat / House / Member ID", "Name", "x", "<si/>", "<sii>"];
    const sty = ['<numFmt numFmtId="164" formatCode="dd/mm/yyyy"/>', '<numFmt numFmtId="165" formatCode="[Red]0"/>', "<numFmt ", "<numFmts>", "<cellXfs>", "</cellXfs>", '<xf numFmtId="14"/>', '<xf numFmtId="164"/>', "<xf/>", "<xf ", '<xf numFmtId="165">', "<cellStyleXfs>", "</cellStyleXfs>", "<xfx>"];
    const next = rng(20261129); const pick = (a: string[]) => a[Math.floor(next() * a.length)]!;
    const soup = (a: string[], n: number) => Array.from({ length: n }, () => pick(a)).join("");
    let same = 0, differ: string[] = [];
    for (let i = 0; i < 600; i++) {
      const z = zip(`<worksheet><sheetData>${soup(toks, 2 + Math.floor(next() * 40))}</sheetData></worksheet>`, i % 3 === 0 ? { "xl/sharedStrings.xml": `<sst>${soup(sst, Math.floor(next() * 20))}</sst>`, "xl/styles.xml": `<styleSheet>${soup(sty, Math.floor(next() * 12))}</styleSheet>` } : {});
      const [a, b] = await both(z);
      if (JSON.stringify(a) === JSON.stringify(b)) same++; else differ.push(JSON.stringify({ i, a, b }).slice(0, 300));
    }
    expect(differ).toEqual([]); expect(same).toBe(600);
  });

  test("random shared strings, styles and workbook files: 300 more", async () => {
    const next = rng(77); const pick = (a: string[]) => a[Math.floor(next() * a.length)]!;
    const soupOf = (a: string[]) => Array.from({ length: 1 + Math.floor(next() * 14) }, () => pick(a)).join("");
    const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" s="1"><v>45000</v></c><c r="D1" s="2"><v>45000</v></c></row></sheetData></worksheet>';
    const wbToks = ['<sheet name="S" r:id="rId1"/>', "<sheet ", '<sheet r:id="rId2"/>', "<sheets>", "</sheets>", '<sheet r:id="rId9">', "<sheetx r:id=\"rId1\"/>"];
    const relToks = ['<Relationship Id="rId1" Target="worksheets/sheet1.xml"/>', '<Relationship Id="rId2" Target="/xl/worksheets/sheet1.xml"/>', '<Relationship Id="rId1" Target="./worksheets/sheet1.xml">', "<Relationship ", '<Relationship Id="rId1"/>', "<RelationshipX>"];
    const stTok = ['<numFmt numFmtId="164" formatCode="dd/mm/yyyy"/>', '<numFmt numFmtId="165" formatCode="&quot;x&quot;0"/>', '<numFmt numFmtId="166" formatCode="[$-409]h:mm"/>', '<numFmt numFmtId="167" formatCode="\\d 0"/>', "<cellXfs>", "</cellXfs>", '<xf numFmtId="164"/>', '<xf numFmtId="165"/>', '<xf numFmtId="166"/>', '<xf numFmtId="167"/>', '<xf numFmtId="14"/>', "<xf/>", "<xf "];
    const ssTok = ["<si>", "</si>", "<t>", "</t>", "A", "Name", "<rPh>", "</rPh>", "&amp;"];
    let differ: string[] = [];
    for (let i = 0; i < 300; i++) {
      const z = zipStored(Object.entries({
        "xl/workbook.xml": `<workbook xmlns:r="x">${soupOf(wbToks)}</workbook>`, "xl/_rels/workbook.xml.rels": `<Relationships>${soupOf(relToks)}</Relationships>`,
        "xl/worksheets/sheet1.xml": sheet, "xl/styles.xml": `<styleSheet>${soupOf(stTok)}</styleSheet>`, "xl/sharedStrings.xml": `<sst>${soupOf(ssTok)}</sst>`,
      }).map(([name, s]) => ({ name, data: te.encode(s) })));
      const [a, b] = await both(z); if (JSON.stringify(a) !== JSON.stringify(b)) differ.push(JSON.stringify({ i, a, b }).slice(0, 300));
    }
    expect(differ).toEqual([]);
  });

  test("cleanName and cleanEmail give what the source patterns gave, on 4,000 random strings of punctuation, spaces and letters; the CSV reader cuts only past 200 characters", () => {
    const squeezeOld = (x: string) => squeeze(x);
    const oldName = (s: string) => {
      const t = squeezeOld(s).replace(/^[\s.,;:'"\-_*#]+|[\s,;:'"\-_*#]+$/g, "");
      const letters = t.replace(/[^A-Za-z]/g, "");
      if (letters.length >= 3 && !/[^\x00-\x7F]/.test(t) && (letters === letters.toUpperCase() || letters === letters.toLowerCase())) {
        const v = t.toLowerCase().replace(/(^|[\s'\-.])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
        const SMALL = new Set(["of", "de", "da", "di", "bin", "bint", "al", "van", "von"]);
        const w = v.split(" ").map((x, i) => (i > 0 && SMALL.has(x.toLowerCase()) ? x.toLowerCase() : x)).join(" ");
        return { value: w, mended: w !== t };
      }
      return { value: t, mended: t !== s };
    };
    const EMAIL_RE = /^[a-z0-9._%+'\-]+@[a-z0-9\-]+(\.[a-z0-9\-]+)+$/i;
    const oldEmail = (s: string) => {
      const raw = squeezeOld(s); if (!raw) return { value: "", ok: false, mended: false };
      if ((raw.match(/@/g) ?? []).length > 1) return { value: raw, ok: false, mended: false };
      const v = raw.replace(/^mailto:/i, "").replace(/^<|>$/g, "").replace(/[.,;:]+$/g, "").toLowerCase();
      const ok = EMAIL_RE.test(v) && v.length <= 120 && !v.includes("..") && !v.startsWith(".");
      return { value: ok ? v : raw, ok, mended: ok && v !== raw };
    };
    const next = rng(5); const alphabet = [" ", " ", ".", ".", ",", ";", ":", "'", '"', "-", "_", "*", "#", "a", "B", "Cd", "1", "@", "<", ">", "\u00A0", "x.example", "mailto:", "\u00E9", "\t"];
    for (let i = 0; i < 4000; i++) {
      const s = Array.from({ length: Math.floor(next() * 16) }, () => alphabet[Math.floor(next() * alphabet.length)]).join("");
      const n = cleanName(s); expect({ value: n.value, mended: n.mended }, JSON.stringify(s)).toEqual(oldName(s));
      for (const e of [s, "a@sample.example" + s, "<" + s + "a@sample.example" + s.replace(/@/g, "") + ">", "mailto:" + s.replace(/@/g, "") + "@sample.example" + s.replace(/@/g, "")]) {
        const c = cleanEmail(e); expect({ value: c.value, ok: c.ok, mended: c.mended }, JSON.stringify(e)).toEqual(oldEmail(e));
      }
    }
    expect(parseDelimited('a,b\n"x,y",z\n' + "q".repeat(250) + ",1")).toEqual([["a", "b"], ["x,y", "z"], ["q".repeat(200), "1"]]);
    expect(parseDelimited("a\n" + "q".repeat(200))).toEqual([["a"], ["q".repeat(200)]]);
  });
});
