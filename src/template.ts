// A8: the blank sheet an Organizer fills in to make an upload list (GET /api/attendance/template.xlsx and .csv). Attendance's own file, not vendored.
// The source (voter-list src/xlsx.ts `buildTemplateXlsx`, still in src/vendor/xlsx.ts, untouched by the A8 fix round 1 patch, which changed only the reader) had eleven headings, six of which Attendance never reads
// (Capacity, Authorized to vote, Weight, Allowed to vote, Dues paid on, Reason). A template that asks for a column nothing reads is a false promise, so this one has only the headings
// `uploadRoster` (src/roster.ts) uses: the ID, the name, the mobile number, the e-mail ID and "Allowed to attend". The vendored reader still maps an older template's other columns
// (it accepts them and `uploadRoster` ignores them), so a sheet made from the old template still uploads.
// The building blocks are the vendored zip writer (stored zip) and the same sheet XML layout as the source.
import { zipStored } from "./vendor/zip";

/** The headings of the blank sheet. Each one is read by `uploadRoster` (the vendored reader maps them by their words, brackets ignored). */
export const TEMPLATE_HEADINGS = ["Flat / House / Member ID", "Name", "Mobile (optional)", "E-mail", "Allowed to attend (Yes / No)"] as const;

const te = new TextEncoder();
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colL = (i: number) => String.fromCharCode(65 + i);
const cell = (r: number, c: number, text: string, style: number) => `<c r="${colL(c)}${r}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;

const HOW_TO = "HOW TO FILL: one person per row. A flat with several people gets one row each, with the same ID. The name and the e-mail ID are needed for every row: a row with no e-mail ID is left out, because the e-mail ID is how a person signs in to mark themselves present. "
  + "Mobile is optional. Under 'Allowed to attend' write No only for a person who is on the list but may not attend; leave it blank for everyone else. Do not change the headings. Save as .xlsx or .csv and upload it.";

/** An empty, ready-to-fill sheet: a title, instructions, grey headings, a Yes / No drop-down and a few hundred formatted rows (the rows only decide how far the drop-down reaches). */
export function buildTemplateXlsx(rows = 300): Uint8Array {
  const n = Math.max(1, Math.min(3000, Math.floor(rows)));
  const first = 4, last = first + n, lastCol = colL(TEMPLATE_HEADINGS.length - 1);
  const sheetRows = [
    `<row r="1" ht="22" customHeight="1">${cell(1, 0, "Townhall Records | Attendance list template", 1)}</row>`,
    `<row r="2" ht="64" customHeight="1">${cell(2, 0, HOW_TO, 2)}</row>`,
    `<row r="3" ht="6" customHeight="1"/>`,
    `<row r="4" ht="42" customHeight="1">${TEMPLATE_HEADINGS.map((h, i) => cell(4, i, h, 3)).join("")}</row>`,
  ];
  const widths = [18, 28, 18, 32, 22];
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${sheetRows.join("")}</sheetData>`
    + `<mergeCells count="1"><mergeCell ref="A2:${lastCol}2"/></mergeCells>`
    + `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${lastCol}${first + 1}:${lastCol}${last}"><formula1>"Yes,No"</formula1></dataValidation></dataValidations></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf></cellXfs></styleSheet>`;
  const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Attendance list" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const f = (name: string, s: string) => ({ name, data: te.encode(s) });
  return zipStored([f("[Content_Types].xml", ct), f("_rels/.rels", rels), f("xl/workbook.xml", wb), f("xl/_rels/workbook.xml.rels", wbRels), f("xl/styles.xml", styles), f("xl/worksheets/sheet1.xml", sheet)]);
}

/** The same headings as a CSV file (one line, Windows line end). */
export const TEMPLATE_CSV = TEMPLATE_HEADINGS.map((h) => (h.includes(",") || h.includes("/") ? `"${h}"` : h)).join(",") + "\r\n";
