// A11: the version, the commit fields and the notes agree. Ported from the Voter List's attendance-round8 §4, round10 §4, round13 §3-4, round14 (0.3.9), round15 §3 and round16 §3
// (TEST-MAP.md says what became of each), and rewritten with the commit map: the old tests named Voter List commits that do not exist in this repo (every commit got a new hash when the
// Attendance history was filtered), so they now check THIS repo's commits, and a second group checks that every old hash named anywhere here maps to the commit that exists (MIGRATION-MAP.md section 7).
// The history tests NEED the whole history: a missing or shallow history FAILS with a clear message, it is never skipped (the CI job fetches everything: .github/workflows/ci.yml).
import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { read } from "./scan";

const git = (...args: string[]): string => execFileSync("git", args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).toString().trim();
const gitOk = (...args: string[]): boolean => { try { git(...args); return true; } catch { return false; } };

type Entry = { version: string; releasedAt: string | null; commit?: string; notes: string };
const pub = JSON.parse(read("public/version.json")) as { product: string; version: string; commit: string; releasedAt: string | null; releasedAtIST: string; changes: Entry[] };
const pkg = JSON.parse(read("package.json")) as { version: string };
const root = JSON.parse(read("version.json")) as { version: string; releaseDate: string };

/** Entries that name no commit (a new one without a commit is caught). */
const without = (es: Array<{ commit?: string }>): number => es.filter((e) => !e.commit).length;
/** Commits named by more than one entry. */
const duplicates = (es: Array<{ commit?: string }>): string[] => { const seen = new Map<string, number>(); for (const e of es) if (e.commit) seen.set(e.commit, (seen.get(e.commit) ?? 0) + 1); return [...seen].filter(([, n]) => n > 1).map(([c]) => c); };
/** Hashes (7 to 40 hex characters) in a text. */
const hashesIn = (text: string): string[] => text.match(/\b[0-9a-f]{7,40}\b/g) ?? [];

describe("1. the history is there (a missing history fails, it is never skipped)", () => {
  test("git works here and the history is complete, and CI fetches all of it", () => {
    expect(gitOk("rev-parse", "--git-dir"), "git and the .git folder must be there for the version tests").toBe(true);
    expect(git("rev-parse", "--is-shallow-repository"), "the history is shallow: fetch all of it (git fetch --unshallow; CI uses fetch-depth: 0)").toBe("false");
    expect(read(".github/workflows/ci.yml")).toMatch(/actions\/checkout@v\d+\s*\r?\n\s+with:\s*\r?\n\s+fetch-depth:\s*0\b/);
  });
});

describe("2. the version, the commit fields and the notes agree", () => {
  test("package.json, version.json, public/version.json (top and newest entry), the newest CHANGELOG entry, KNOWLEDGE.md and README.md name one version", () => {
    expect(root.version).toBe(pkg.version);
    expect(pub.version).toBe(pkg.version);
    expect(pub.changes[0]!.version).toBe(pkg.version);
    expect(/^## (\d+\.\d+\.\d+) /m.exec(read("CHANGELOG.md"))![1]).toBe(pkg.version);
    expect(/Version at the time of writing: (\d+\.\d+\.\d+)/.exec(read("KNOWLEDGE.md"))![1]).toBe(pkg.version);
    expect(read("README.md")).toContain("this package is version " + pkg.version);
  });

  test("the version never goes backwards: the entries are in strictly falling order, and the numbering is this repo's own (above 0.15.0, not the 0.4.0 the plan named)", () => {
    const cmp = (a: string, b: string) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!; return 0; };
    for (let i = 1; i < pub.changes.length; i++) expect(cmp(pub.changes[i - 1]!.version, pub.changes[i]!.version), pub.changes[i]!.version).toBeGreaterThan(0);
    expect(cmp(pkg.version, "0.15.0")).toBeGreaterThanOrEqual(0);
    expect(read("ASSUMPTIONS.md")).toContain("A11 is **0.16.0**");
  });

  test("every entry names a commit, the top commit is the newest entry's, no two releases name the same commit, and each one is in KNOWLEDGE.md", () => {
    expect(pub.commit).toMatch(/^[0-9a-f]{7,40}$/);
    expect(pub.commit).toBe(pub.changes[0]!.commit!);
    expect(without(pub.changes)).toBe(0);
    for (const c of pub.changes) expect(c.commit, c.version).toMatch(/^[0-9a-f]{7,40}$/);
    expect(duplicates(pub.changes)).toEqual([]);
    for (const c of pub.changes) expect(read("KNOWLEDGE.md"), c.version).toContain(c.commit!);
  });

  test("the checks themselves: a planted missing commit, a planted duplicate and the hash finder are right", () => {
    expect(without([{ commit: "aaaaaaa" }, {}])).toBe(1);
    expect(without([{ commit: "aaaaaaa" }, { commit: "bbbbbbb" }])).toBe(0);
    expect(duplicates([{ commit: "aaaaaaa" }, { commit: "bbbbbbb" }, { commit: "aaaaaaa" }])).toEqual(["aaaaaaa"]);
    expect(duplicates([{ commit: "aaaaaaa" }, { commit: "bbbbbbb" }])).toEqual([]);
    expect(hashesIn("on 1ec24618 and (2fd57cf1), not on 12345 or abcdefg")).toEqual(["1ec24618", "2fd57cf1"]);
  });

  test("each commit field is a commit of this branch's history, and an ancestor of HEAD", () => {
    for (const c of pub.changes) {
      expect(gitOk("cat-file", "-e", c.commit + "^{commit}"), `commit ${c.commit} of ${c.version} must be found`).toBe(true);
      expect(gitOk("merge-base", "--is-ancestor", c.commit!, "HEAD"), `commit ${c.commit} of ${c.version} must be an ancestor of HEAD`).toBe(true);
    }
  });

  test("each entry names the parent of the commit that first set its version in package.json (the newest names HEAD while its bump is not committed yet)", () => {
    pub.changes.forEach((c, i) => {
      const bumps = git("log", "--format=%H", "-S" + `"version": "${c.version}"`, "--", "package.json").split("\n").filter(Boolean);
      if (bumps.length === 0) {
        expect(i, `${c.version}: only the newest entry may be uncommitted`).toBe(0);
        expect(git("rev-parse", "HEAD").startsWith(c.commit!), `commit field ${c.commit} against HEAD`).toBe(true);
        return;
      }
      const parent = git("rev-parse", bumps[bumps.length - 1] + "^");
      expect(parent.startsWith(c.commit!), `${c.version}: commit field ${c.commit} against ${parent.slice(0, 8)}`).toBe(true);
    });
  });

  test("the notes agree: every entry has its CHANGELOG heading, nothing says it was released, and the release dates are blank", () => {
    const heads = [...read("CHANGELOG.md").matchAll(/^## (\d+\.\d+\.\d+) /gm)].map((m) => m[1]);
    for (const c of pub.changes) expect(heads, c.version).toContain(c.version);
    // 0.20.0 is the first entry with a release date (owner order, 2026-12-03); every older entry stays blank and "Not deployed yet."
    expect(pub.releasedAt).toBe("2026-12-04"); expect(root.releaseDate).toBe("2026-12-04"); expect(pub.releasedAtIST).toBe("4 Dec 2026");
    expect(pub.changes[0]!.releasedAt).toBe("2026-12-04"); expect(pub.changes[0]!.version).toBe("0.20.2");
    expect(pub.changes[1]!.releasedAt).toBe("2026-12-04"); expect(pub.changes[1]!.version).toBe("0.20.1");
    expect(pub.changes[2]!.releasedAt).toBe("2026-12-03"); expect(pub.changes[2]!.version).toBe("0.20.0");
    for (const c of pub.changes.slice(3)) { expect(c.releasedAt, c.version).toBeNull(); expect(c.notes, c.version).toContain("Not deployed yet."); }
    expect(pub.changes[2]!.notes).toStartWith("0.20.0 makes Attendance deployable on Cloudflare Pages at attendance.townhall-records.com");
    const top = read("CHANGELOG.md").split(String.fromCharCode(10)).find((l) => l.startsWith("## "))!; expect(top).toContain("released 2026-12-04");
    expect(read("CHANGELOG.md").split(String.fromCharCode(10)).filter((l) => l.startsWith("## "))[3]).toContain("release date blank");   // 0.19.0, the last entry before the first dated one
  });

  test("KNOWLEDGE.md states the rule the commit field follows", () => {
    const k = read("KNOWLEDGE.md");
    expect(k).toContain("parent of the commit that bumps the version");
    expect(k).toContain("MIGRATION-MAP.md");
  });
});

describe("3. every old Voter List commit hash named in this repo maps to the commit that exists (MIGRATION-MAP.md section 7, docs/split/commit-map.txt)", () => {
  const map = read("docs/split/commit-map.txt").split(/\r?\n/).filter((l) => l && !l.startsWith("#")).map((l) => { const [old, nu, kind] = l.split(" "); return { old: old!, nu: nu!, kind: kind! }; });
  const section = (read("MIGRATION-MAP.md").split(/\r?\n## 7\. /)[1] ?? "").replace(/\r/g, "");
  const rows = [...section.matchAll(/^\| `([0-9a-f]{7,40})` \| (.*?) \| (`[0-9a-f]{40}`|none \(no kept ancestor\)) \| (kept|dropped) \|$/gm)].map((m) => ({ old: m[1]!, named: m[2]!, nu: m[3]!.replace(/`/g, ""), kind: m[4]! }));
  const byPrefix = (p: string) => map.filter((m) => m.old.startsWith(p));

  test("the commit map is whole: 82 old commits, 28 kept, 54 dropped, every old hash 40 characters", () => {
    expect(map).toHaveLength(82);
    expect(map.filter((m) => m.kind === "kept")).toHaveLength(28);
    expect(map.filter((m) => m.kind === "dropped")).toHaveLength(54);
    for (const m of map) expect(m.old).toMatch(/^[0-9a-f]{40}$/);
  });

  test("every row of the table agrees with the commit map, and a new commit it names exists here and is an ancestor of HEAD", () => {
    expect(rows.length).toBeGreaterThanOrEqual(17);
    for (const r of rows) {
      const m = byPrefix(r.old);
      expect(m, `${r.old} must be the start of exactly one old hash`).toHaveLength(1);
      expect(r.kind, r.old).toBe(m[0]!.kind);
      if (m[0]!.nu === "none") { expect(r.nu, r.old).toStartWith("none"); continue; }   // no ancestor was kept: no commit stands for it here, and none is invented
      expect(r.nu, r.old).toBe(m[0]!.nu);
      expect(gitOk("cat-file", "-e", r.nu + "^{commit}"), `${r.old}: ${r.nu} must exist`).toBe(true);
      expect(gitOk("merge-base", "--is-ancestor", r.nu, "HEAD"), `${r.old}: ${r.nu} must be an ancestor of HEAD`).toBe(true);
    }
  });

  test("every old hash named in a commit message or a tracked file is in the table (a new mention of an old hash without a row fails)", () => {
    const named = new Set<string>();
    for (const t of hashesIn(git("log", "--format=%B"))) named.add(t);
    for (const f of git("ls-files").split("\n")) {
      if (f === "bun.lock" || f === "docs/split/commit-map.txt" || f === "MIGRATION-MAP.md" || /\.(png|ico|woff2?|xlsx|zip)$/i.test(f)) continue;
      let text: string; try { text = readFileSync(f, "utf8"); } catch { continue; }
      for (const t of hashesIn(text)) named.add(t);
    }
    const old = [...named].filter((t) => map.some((m) => m.old.startsWith(t)));
    expect(old.length, "the scan must find the old hashes of the carried history").toBeGreaterThanOrEqual(17);
    const isListed = (t: string) => rows.some((r) => t.startsWith(r.old) || r.old.startsWith(t));
    expect(old.filter((t) => !isListed(t)), "old hashes named here but not in MIGRATION-MAP.md section 7").toEqual([]);
  });

  test("the commits the old version tests named are all in the table: 2bd234f, 1ec24618, b69ea3da, 9a8f91a8, 2fd57cf and 2fd57cf1", () => {
    for (const t of ["2bd234f", "1ec24618", "b69ea3da", "9a8f91a8", "2fd57cf", "2fd57cf1"]) expect(rows.map((r) => r.old), t).toContain(t);
    expect(byPrefix("0000000")).toEqual([]);   // a hash in no map is no old hash
  });
});

describe("4. the notes", () => {
  test("ASSUMPTIONS.md records the round 8 decision on the public list", () => {
    const text = read("ASSUMPTIONS.md");
    expect(text).toContain("round 8");
    expect(text).toContain("public attendance list shows no title or place for any list kind; the owner can change this");
  });

  test("README, ASSUMPTIONS and KNOWLEDGE make no wrong claim about a tick before sending, a tick that the person agreed, or a tick for consent", () => {
    for (const f of ["README.md", "ASSUMPTIONS.md", "KNOWLEDGE.md"]) {
      const t = read(f);
      expect(t, f).not.toMatch(/a tick is required|must tick|with a tick before|Voters give consent with a tick/i);
      for (const line of t.split("\n").filter((l) => /\btick(?!ets?\b)/i.test(l))) expect(line, f).toMatch(/no tick box|no tick|not a tick|has no tick|tick box(es)? (is|are) gone|0\.3\.[78]|history/i);
    }
    expect(read("ASSUMPTIONS.md")).toContain("No tick box and no \"I agree\" control");
  });

  test("docs/SNAPSHOT-USE.md and docs/OPEN-FINDINGS.md exist, and the decisions D1 to D10 are all in ASSUMPTIONS.md", () => {
    expect(read("docs/SNAPSHOT-USE.md")).toContain("SNAPSHOT_PUBLIC_KEY");
    expect(read("docs/OPEN-FINDINGS.md")).toContain("could not verify");
    for (let i = 1; i <= 10; i++) expect(read("ASSUMPTIONS.md"), "D" + i).toMatch(new RegExp(`\\| D${i} \\|`));
  });
});
