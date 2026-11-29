// Fails on any import that leaves the repo, names voter-list, or is not a built-in, a declared dependency or a file inside the repo.
// Usage: bun scripts/check-no-cross-imports.ts
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { ROOT, repoFiles } from "./lib";

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const declared = new Set<string>([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})]);
const problems: string[] = [];

// package.json must not point at a path or at voter-list either
for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
  for (const [name, spec] of Object.entries<string>(pkg[section] ?? {})) {
    if (/voter-list/i.test(name + spec) || /^(file|link|portal|workspace|git|github|https?):|^\.{0,2}\//.test(spec)) problems.push(`package.json ${section}.${name}: "${spec}" is not a registry version`);
  }
}

const FROM = /\b(?:import|export)\b[^;'"`]*?\bfrom\s*(["'])([^"'\n]+)\1/g;
const BARE = /(?<![\w.$])import\s*(["'])([^"'\n]+)\1/g;
const CALL = /(?<![\w.$])(?:import|require)\s*\(\s*(?:(["'`])([^"'`\n]*)\1|([^)]*))\)/g;

function check(file: string, spec: string) {
  const where = `${file}: "${spec}"`;
  if (/voter-list/i.test(spec)) return problems.push(`${where} names voter-list`);
  if (/^(https?|file|data):/i.test(spec) || spec.startsWith("//")) return problems.push(`${where} is a URL import`);
  if (isAbsolute(spec) || /^[A-Za-z]:[\/]/.test(spec) || spec.startsWith("~")) return problems.push(`${where} is an absolute path`);
  if (spec.startsWith(".")) {
    const target = resolve(ROOT, dirname(file), spec);
    const rel = relative(ROOT, target);
    if (rel.startsWith("..") || isAbsolute(rel)) problems.push(`${where} leaves the repo`);
    return;
  }
  if (spec.startsWith("node:") || spec.startsWith("bun:") || spec === "bun") return;
  const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]!;
  if (!declared.has(name)) problems.push(`${where} is not a built-in, a relative path or a package in package.json`);
}

let scanned = 0;
for (const file of repoFiles()) {
  if (!/\.(ts|tsx|js|mjs|cjs|mts|cts)$/.test(file) || !existsSync(join(ROOT, file))) continue;
  const text = readFileSync(join(ROOT, file), "utf8");
  scanned++;
  for (const m of text.matchAll(FROM)) check(file, m[2]!);
  for (const m of text.matchAll(BARE)) check(file, m[2]!);
  for (const m of text.matchAll(CALL)) {
    if (m[2] !== undefined) check(file, m[2]); else problems.push(`${file}: dynamic import or require with a computed path (${m[0].slice(0, 40)})`);
  }
}
// tsconfig paths/references must stay inside the repo too
const ts = readFileSync(join(ROOT, "tsconfig.json"), "utf8");
if (/voter-list/i.test(ts) || /"(extends|paths|references|baseUrl|rootDirs|typeRoots)"/.test(ts) && /\.\.\//.test(ts)) problems.push("tsconfig.json: points outside the repo or names voter-list");

if (problems.length) { console.error("check-no-cross-imports FAILED:\n  " + [...new Set(problems)].join("\n  ")); process.exit(1); }
console.log(`check-no-cross-imports ok: ${scanned} source files, every import stays inside the repo`);
