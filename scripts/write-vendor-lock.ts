// Writes VENDOR.lock. Run only when you deliberately re-vendor, after reading the diff against the source.
// Usage: bun scripts/write-vendor-lock.ts <source-checkout-dir> <source-branch>
// Changed files must be described in CHANGED below, so a silent edit cannot get a lock entry.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, fileHash } from "./lib";

const CHANGED: Record<string, string> = {
  "src/vendor/canonical.ts": "none",
  "src/vendor/crypto.ts": "key-derivation label voter-list/key/ -> attendance/key/",
  "src/vendor/log.ts": "domain strings voter-list/{genesis,entry,sig}/v1 -> attendance/... (a new audit chain); scanPublic options built without an undefined allow, for exactOptionalPropertyTypes",
  "src/vendor/masking.ts": "none",
  "src/vendor/zip.ts": "none",
  "src/vendor/csv.ts": "LOCAL PATCH (A8 fix round 1, audit B2): new export MAX_CELL = 200 and parseDelimited keeps at most 200 characters of a cell (the rest is dropped while the cell is read, before any cleaning). Nothing else; see MIGRATION-MAP.md",
  "src/vendor/text.ts": "Cleaned.problem typed 'string | undefined' (was 'string'), for exactOptionalPropertyTypes; no behaviour change. LOCAL PATCH (A8 fix round 1, audit B2): cleanName and cleanEmail take off leading/trailing runs in one pass instead of the quadratic patterns /^[..]+|[..]+$/g and /[.,;:]+$/g (same result), and cleanEmail tests the length before the pattern; see MIGRATION-MAP.md",
  "src/vendor/xlsx.ts": "import of the zip writer './vendor/zip' -> './zip' (the file now lives beside it). The template still has the Weight, Dues paid on and Reason columns of the voter-list roll sheet, which the cut importer does not read (they are reported as unknown columns). LOCAL PATCH (A8 fix round 1, audit B1 and B2): every tag the reader looks for (row, c, t, si, rPh, v, numFmt, xf, cellXfs, sheet, Relationship) is found by forward indexOf scans instead of regular expressions that rescan to the end of the text for each unterminated tag (quadratic); the r:id is compared as plain text, not put into a RegExp; each cell is cut to MAX_CELL characters; same rows for a well formed sheet (test/sheet-equivalence.test.ts). LOCAL PATCH (A8 fix round 2, audit B3 and B4): hard limits checked while reading (16 MB unpacked for all parts together, 400,000 cells, 100,000 rows, 400,000 shared strings, 65,000 cell styles, 1,000 number formats), each with a plain message; the date test is computed once per number format; unreadable cells (error cell, formula with no saved value, missing shared string) are recorded in `unreadableCells` for the importer; see MIGRATION-MAP.md",
  "src/vendor/importer.ts": "CUT: the reason, weight and dues columns (aliases, Field names, RawRow, normalizeRows, mend labels), the import of reasons.ts, parseWeight and parseDate, and the per-unit weight inheritance; NewRow comes from the sliced model.ts. Everything else as the source. LOCAL PATCH (A8 fix round 1, audit B2 and the attend refusal): the heading normaliser drops (...) in one pass (was the quadratic /(.*?)/g); the per-unit grouping pushes instead of copying the group for every row; normalizeRows and parseUpload also return badAttend, the sheet rows whose 'Allowed to attend' cannot be read; LOCAL PATCH (A8 fix round 2, audit B4): parseUpload also returns attendHeadings (the heading of every column that reads as Allowed to attend) and each raw row says whether its attend cell could not be read (an xlsx error cell, a formula with no saved value, a missing shared string, or a value cut by the 200-character limit), which makes it a badAttend row; see MIGRATION-MAP.md",
  "src/vendor/model.ts": "SLICE: only ListRow and NewRow, without weightMilli, duesPaidOn, noVoteReason, noVoteNote. Settings, the five rules, the snapshot types and every other export were cut",
};
// where the file lives in the source, when that is not the same path (the older vendored files were already under src/vendor there)
const SOURCE_PATH: Record<string, string> = Object.fromEntries(["csv", "text", "xlsx", "importer", "model"].map((n) => [`src/vendor/${n}.ts`, `src/${n}.ts`]));
const [srcDir, branch] = process.argv.slice(2);
if (!srcDir || !branch) { console.error("usage: bun scripts/write-vendor-lock.ts <source-dir> <source-branch>"); process.exit(2); }
const git = (...a: string[]) => { const r = Bun.spawnSync(["git", ...a], { cwd: srcDir }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const commit = git("rev-parse", "HEAD");
if (git("status", "--porcelain")) throw new Error("source checkout is not clean");
const files: Record<string, { sha256: string; sourceSha256: string; changed: string; sourcePath?: string }> = {};
for (const [path, changed] of Object.entries(CHANGED)) {
  const sp = SOURCE_PATH[path];
  files[path] = { sha256: fileHash(join(ROOT, path)), sourceSha256: fileHash(join(srcDir, sp ?? path)), changed, ...(sp ? { sourcePath: sp } : {}) };
}
writeFileSync(join(ROOT, "VENDOR.lock"), JSON.stringify({ source: { repo: "voter-list", branch, commit }, files }, null, 2) + "\n");
console.log("VENDOR.lock written for", commit);
