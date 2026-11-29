// Fails when a file under src/vendor (any depth, any type except VENDORED.md) differs from VENDOR.lock, is missing, or is not listed in it.
// Usage: bun scripts/check-vendor.ts
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ROOT, fileHash } from "./lib";

type Lock = { source: { repo: string; branch: string; commit: string }; files: Record<string, { sha256: string; sourceSha256: string; changed: string }> };

const problems: string[] = [];
const lockPath = join(ROOT, "VENDOR.lock");
if (!existsSync(lockPath)) { console.error("check-vendor: VENDOR.lock is missing"); process.exit(1); }
const lock = JSON.parse(readFileSync(lockPath, "utf8")) as Lock;
if (!/^[0-9a-f]{40}$/.test(lock.source?.commit ?? "")) problems.push("VENDOR.lock: source.commit is not a full commit id");

for (const [path, want] of Object.entries(lock.files ?? {})) {
  const abs = join(ROOT, path);
  if (!existsSync(abs)) { problems.push(`${path}: listed in VENDOR.lock but missing`); continue; }
  const got = fileHash(abs);
  if (want.changed === "none" && want.sha256 !== want.sourceSha256) problems.push(`${path}: lock says unchanged but its hash differs from the source hash`);
  if (got !== want.sha256) problems.push(`${path}: drift (lock ${want.sha256.slice(0, 12)}, file ${got.slice(0, 12)})`);
}
// every file under src/vendor, at any depth and of any type, must be in the lock; only VENDORED.md (the notes) is exempt
const dir = join(ROOT, "src", "vendor");
for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
  if (e.isDirectory()) continue;
  const rel = relative(dir, join(e.parentPath, e.name)).split(sep).join("/");
  if (rel === "VENDORED.md") continue;
  if (!(`src/vendor/${rel}` in (lock.files ?? {}))) problems.push(`src/vendor/${rel}: not listed in VENDOR.lock`);
}

if (problems.length) { console.error("check-vendor FAILED:\n  " + problems.join("\n  ")); process.exit(1); }
console.log(`check-vendor ok: ${Object.keys(lock.files).length} files match VENDOR.lock (source ${lock.source.commit.slice(0, 7)})`);
