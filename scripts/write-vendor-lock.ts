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
};
const [srcDir, branch] = process.argv.slice(2);
if (!srcDir || !branch) { console.error("usage: bun scripts/write-vendor-lock.ts <source-dir> <source-branch>"); process.exit(2); }
const git = (...a: string[]) => { const r = Bun.spawnSync(["git", ...a], { cwd: srcDir }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const commit = git("rev-parse", "HEAD");
if (git("status", "--porcelain")) throw new Error("source checkout is not clean");
const files: Record<string, { sha256: string; sourceSha256: string; changed: string }> = {};
for (const [path, changed] of Object.entries(CHANGED)) {
  files[path] = { sha256: fileHash(join(ROOT, path)), sourceSha256: fileHash(join(srcDir, path)), changed };
}
writeFileSync(join(ROOT, "VENDOR.lock"), JSON.stringify({ source: { repo: "voter-list", branch, commit }, files }, null, 2) + "\n");
console.log("VENDOR.lock written for", commit);
