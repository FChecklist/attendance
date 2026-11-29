// A8 fix round 1 (audit B1, B2): the sheet reader and every cleaner must run in time proportional to the input, for ANY content, at the FULL allowed sizes
// (an 8 MB zip that unpacks to 16 MB, the most the reader accepts, a 3 MB CSV or paste). Each worst case runs in its own process (test/stress/worker.ts) with a kill timer, so the OLD quadratic code fails
// this test (by being killed) instead of hanging the whole suite for hours. The times are printed (run `bun test test/sheet-stress.test.ts` to see them) and are in the CHANGELOG.
import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

const LIMIT_MS = 2000;     // about 2 seconds on the build machine (A8 fix round 2; it was 4); the real times are printed and are below it
const TRIES = 3;           // a run over the limit is repeated; the test fails only when all TRIES runs are over it (a killed run is a hang and is not repeated)
const KILL_MS = 15_000;    // the old code takes minutes to hours: killed here, and the test fails
const worker = fileURLToPath(new URL("./stress/worker.ts", import.meta.url));

const run = async (name: string): Promise<{ ms: number; outcome: string; rssMB?: number }> => {
  const p = Bun.spawn([process.execPath, worker, name], { stdout: "pipe", stderr: "pipe" });
  let killed = false; const timer = setTimeout(() => { killed = true; p.kill(); }, KILL_MS);
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  await p.exited; clearTimeout(timer);
  if (killed) return { ms: Infinity, outcome: `killed after ${KILL_MS} ms` };
  if (p.exitCode !== 0) return { ms: Infinity, outcome: `failed: ${err.slice(0, 300)}` };
  return JSON.parse(out.trim().split("\n").pop()!) as { ms: number; outcome: string; rssMB?: number };
};

const names = JSON.parse(new TextDecoder().decode(Bun.spawnSync([process.execPath, worker, "--list"]).stdout)) as string[];
const times: Array<[string, number]> = [];

describe("worst-case sheets finish in seconds, in time proportional to their size (audit B1, B2)", () => {
  test("the set of worst cases covers xlsx, csv, paste and the route's own steps", () => {
    expect(names.filter((n) => n.startsWith("xlsx:")).length).toBeGreaterThanOrEqual(19);
    expect(names.filter((n) => n.endsWith("(csv)")).length).toBeGreaterThanOrEqual(16);
    expect(names.filter((n) => n.endsWith("(paste)")).length).toBeGreaterThanOrEqual(16);
    expect(names.filter((n) => n.startsWith("worst accepted")).length).toBeGreaterThanOrEqual(10);
    expect(names.filter((n) => n.startsWith("route:") || n.startsWith("export:")).length).toBeGreaterThanOrEqual(3);
  });
  for (const name of names) {
    test(`${name}: under ${LIMIT_MS / 1000} s`, async () => {
      // A11: a wall-clock limit must not fail by chance (a busy CI machine, a pause of the garbage collector). The quadratic code this guards against is slower by a factor of thousands
      // and is slow EVERY time; a chance slow run is not. So a slow run is repeated, up to TRIES runs in all, and the test fails only if every run is slow. A wrong outcome is never retried away.
      let r = await run(name);
      for (let k = 1; k < TRIES && !(r.ms < LIMIT_MS) && r.ms !== Infinity; k++) { const again = await run(name); if (again.outcome !== r.outcome) { r = { ms: Infinity, outcome: `the outcome changed between runs: ${r.outcome} / ${again.outcome}` }; break; } if (again.ms < r.ms) r = again; }
      times.push([name, r.ms]);
      console.log(`  ${String(r.ms).padStart(6)} ms  ${String(r.rssMB ?? "?").padStart(4)} MB rss  ${name}  -> ${r.outcome}`);
      if (name.startsWith("worst accepted")) expect(r.outcome, name).toBe("ok");   // these files must be ACCEPTED (a refusal would hide the cost)
      expect(r.ms, `${name}: ${r.outcome}`).toBeLessThan(LIMIT_MS);
    }, TRIES * KILL_MS + 20_000);
  }
  test("the slowest case, for the record", () => {
    const worst = [...times].sort((a, b) => b[1] - a[1])[0];
    console.log(`  slowest: ${worst?.[1]} ms  ${worst?.[0]}`);
    expect(times.length).toBe(names.length);
  });
});
