// Fails on any e-mail address in a repo file that the allow-list does not cover (decision D10).
// Usage: bun scripts/check-emails.ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, repoFiles } from "./lib";

const domains = new Set<string>(), suffixes: string[] = [], addresses = new Set<string>();
for (const raw of readFileSync(join(ROOT, "scripts", "email-allowlist.txt"), "utf8").split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith("#")) continue;
  const i = line.indexOf(":");
  const kind = line.slice(0, i), value = line.slice(i + 1).trim().toLowerCase();
  if (kind === "domain") domains.add(value); else if (kind === "suffix") suffixes.push(value); else if (kind === "address") addresses.add(value);
  else throw new Error("email-allowlist.txt: bad line: " + line);
}
const allowed = (addr: string) => {
  const a = addr.toLowerCase(), d = a.slice(a.lastIndexOf("@") + 1);
  return addresses.has(a) || [...domains].some((x) => d === x || d.endsWith("." + x)) || suffixes.some((s) => d.endsWith(s));
};

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const problems: string[] = [];
let scanned = 0;
for (const file of repoFiles()) {
  if (file === "bun.lock" || !existsSync(join(ROOT, file))) continue;
  const buf = readFileSync(join(ROOT, file));
  scanned++;
  // a file with a NUL byte is not skipped (an address could hide behind one): decode every byte as latin1, so an ASCII address in it is still found
  (buf.includes(0) ? buf.toString("latin1") : buf.toString("utf8")).split(/\r?\n/).forEach((line, n) => {
    for (const m of line.matchAll(EMAIL)) if (!allowed(m[0].replace(/\.+$/, ""))) problems.push(`${file}:${n + 1}: ${m[0].replace(/^(.).*@/, "$1***@")}`);
  });
}
if (problems.length) { console.error("check-emails FAILED (address masked, not on the allow-list):\n  " + problems.join("\n  ")); process.exit(1); }
console.log(`check-emails ok: ${scanned} files, every address is on the allow-list`);
