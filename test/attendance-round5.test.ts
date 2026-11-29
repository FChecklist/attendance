// Ported from voter-list test/attendance-round5.test.ts (A9): tests 1, 2, 4, 5 and 6. Assertions are the source's (2 reads the vendored csv.ts, not the source's own csv.ts).
// Test 3 (a Hindi line for every server message) is here since A10, with the Hindi file; it reads this repo's files (see the test).
// The sign-in routes of the source's round 5 are in test/signin*.test.ts (A6). TEST-MAP.md says what became of each.
import { describe, expect, test } from "bun:test";
import { routeTable } from "../src/router";
import { csvCell, toCsv } from "../src/vendor/csv";
import { hasHindi } from "./hindi-helpers";
import { httpErr, read, runPage, tick } from "./page-run";

describe("round 5 (the pages)", () => {
  test("1. organizer sign-in page masks the e-mail ID after the code is sent", async () => {
    const pg = runPage("public/assets/attendance.js", async (_m, p) => { if (p === "/api/attendance/lists") throw httpErr(401); return {}; });
    await tick();
    const input = pg.find((n) => n.tag === "input" && n.attrs.id === "em")[0]; input.value = "alice.smith@example.com";
    const form = pg.find((n) => n.tag === "form")[0];
    await form.attrs.on.submit({ preventDefault() {} }); await tick();
    const t = pg.text();
    expect(t).toContain("a****@e****.com");
    expect(t).not.toContain("alice.smith@example.com");
  });

  test("2. CSV cells that start like a formula are defused, in every column of the sheet", () => {
    for (const v of ["=1+1", "+2", "-2+3", "@x", "\t=1", "\r=1", "=cmd|' /C calc'!A0"]) expect(csvCell(v).replace(/^"/, "").startsWith("'"), JSON.stringify(v)).toBe(true);
    const bad = ["=1+1", "+2", "-2+3", "@x", "\tsum"];
    const out = toCsv([["Flat / House / Member ID", "Name"], ...bad.map((b) => [b, b, b])]);
    for (const line of out.split("\r\n").slice(1)) for (const cell of line.split(",")) expect(/^"?[=+\-@\t\r]/.test(cell), cell).toBe(false);
    expect(out).toContain("'=1+1,'=1+1"); expect(out).toContain("'+2"); expect(out).toContain("'-2+3"); expect(out).toContain("'@x");
  });

  test("3. every server error message that reaches the page has a Hindi line", () => {
    const missing: string[] = [];
    // the source read src/attendance.ts, auth.ts, handler.ts and store.ts. The files of this repo that write `new HttpError(status, "...")` with a plain text are these (the others take their text from the list: attendance.ts has none, a test of round 6 says so)
    const files = ["src/attendance.ts", "src/auth.ts", "src/router.ts", "src/roster.ts", "src/team.ts", "src/mail.ts", "src/audit.ts", "src/intake.ts", "src/time.ts"];
    let seen = 0;
    for (const f of files) {
      for (const m of read(f).matchAll(/new HttpError\(\d+,\s*"((?:[^"\\]|\\.)*)"/g)) { seen++; const msg = m[1]!.replace(/\\"/g, '"'); if (!hasHindi(msg)) missing.push(msg); }
      for (const m of read(f).matchAll(/\?\?\s*"((?:[^"\\]|\\.)*)"/g)) if (/^[A-Z].*[.]$/.test(m[1]!) && /HttpError/.test(m.input!.slice(Math.max(0, m.index! - 80), m.index!)) && !hasHindi(m[1]!)) missing.push(m[1]!);
    }
    expect(seen).toBeGreaterThan(25);
    expect([...new Set(missing)]).toEqual([]);
  });

  test("4. the three organizer auth routes exist and are what the page calls", () => {
    const table = routeTable();
    for (const p of ["/api/auth/start", "/api/auth/verify", "/api/auth/logout"]) expect(table.some((r) => r.method === "POST" && r.re.test(p)), p).toBe(true);
    const src = read("public/assets/attendance.js");
    for (const p of ["/api/auth/start", "/api/auth/verify", "/api/auth/logout"]) expect(src.includes(p), p).toBe(true);
  });

  test("5. a 410 (erased or closed list) shows a plain closed message, not a blank page", async () => {
    const pg = runPage("public/assets/attend.js", async () => { throw httpErr(410, "This list has been closed and its details erased."); });
    await tick();
    expect(pg.text()).toContain("This list has been closed. Nothing can be marked here.");
    expect(pg.errs).toEqual([]);
    expect(hasHindi("This list has been closed. Nothing can be marked here.")).toBe(true);
  });

  test("6. the mark button and its screen have no your / yours / my / mine in visible text", async () => {
    const pub = { list: "Hall list", sessions: [{ id: "att_1", title: "Meeting", place: "Hall", mode: "online", modeText: "Online", status: "open", startsAt: 1 }] };
    const pg = runPage("public/assets/attend.js", async (_m, p) => { if (p.endsWith("/attend/me")) return { email: "a@b.com", rows: [{ voterId: "v1", unit: "A-1" }] }; return pub; });
    await tick();
    const t = pg.text();
    expect(t).toContain("Mark present");
    expect(/\b(your|yours|my|mine)\b/i.test(t), t).toBe(false);
  });
});
