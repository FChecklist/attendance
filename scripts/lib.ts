// Shared helpers for the repo checks. No dependencies beyond Bun and node:*.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** sha256 of the file with CRLF turned into LF, so a Windows checkout gives the same hash. */
export function fileHash(path: string): string {
  const text = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  return createHash("sha256").update(text).digest("hex");
}

/** Files git knows (tracked, or new and not ignored), relative to the repo root, with / separators. */
export function repoFiles(): string[] {
  const r = Bun.spawnSync(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT });
  if (r.exitCode !== 0) throw new Error("git ls-files failed: " + r.stderr.toString());
  return r.stdout.toString().split("\0").filter(Boolean).sort();
}
