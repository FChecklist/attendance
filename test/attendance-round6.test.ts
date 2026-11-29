// Ported from voter-list test/attendance-round6.test.ts (A9). Round 6 fixes for the attendance pages: the message list, maskMail, the button labels.
// Changed from the source: in 2b the files that build messages are this repo's (auth.ts and router.ts for the source's auth.ts, handler.ts and store.ts; team.ts is pinned, see 2b).
// A10 put the Hindi half of tests 2 and 2b back (the Hindi file is in this repo now), and every other word is the source's.
import { describe, expect, test } from "bun:test";
import { ERR, ERROR_MESSAGES } from "../src/error-messages";
import { hasHindi } from "./hindi-helpers";
import { read, runPage, tick } from "./page-run";

/** Pull maskMail out of a page script and run it. */
const maskOf = (file: string) => { const m = read(file).match(/const maskMail = .*;/)![0]; return new Function(m + "; return maskMail;")() as (e: string) => string; };

describe("round 6", () => {
  test("2. the message list is long, the server uses it, and each server message is in it, and every message has a Hindi line", () => {
    expect(ERROR_MESSAGES.length).toBeGreaterThan(40);
    expect(ERROR_MESSAGES.filter((m) => !hasHindi(m))).toEqual([]);
    expect(ERROR_MESSAGES.some((m) => m.startsWith("Please choose a country from the list: India"))).toBe(true); // the template string, filled in
    // src/attendance.ts has no message literal of its own: each HttpError takes its text from the list
    const src = read("src/attendance.ts");
    expect([...src.matchAll(/new HttpError\(\d+,\s*(["`])/g)].length).toBe(0);
    for (const v of Object.values(ERR)) expect(ERROR_MESSAGES).toContain(v);
  });
  test("2b. messages written in the page scripts, and the other server files, are all in the list", () => {
    for (const f of ["public/assets/attendance.js", "public/assets/attend.js"]) for (const m of read(f).matchAll(/(?:toast|err\.show)\(\s*"([^"]+)"/g)) expect(ERROR_MESSAGES, m[1]).toContain(m[1]!);
    for (const m of read("public/assets/attend.js").matchAll(/"(This list has been closed\.[^"]*)"/g)) expect(ERROR_MESSAGES).toContain(m[1]!);
    // src/team.ts (A6) has three messages for a team page that does not exist yet (the pages of this slice have no team screen): pinned, so a new one cannot slip in. A10 wrote their Hindi lines (and the ones with a number or a name in them, which this scan does not read: test/attendance-round7.test.ts section 4 reads every sentence of team.ts)
    const teamOnly = [...read("src/team.ts").matchAll(/new HttpError\(\d+,\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!).filter((s) => !ERROR_MESSAGES.includes(s));
    expect(teamOnly).toEqual(["Only the Organizer of this list can do that.", "You are the Organizer of this list already.", "That person is the Organizer of this list."]);
    for (const m of teamOnly) expect(hasHindi(m), m).toBe(true);
    for (const f of ["src/auth.ts", "src/router.ts"]) for (const m of read(f).matchAll(/new HttpError\(\d+,\s*"((?:[^"\\]|\\.)*)"/g)) expect(ERROR_MESSAGES, f + ": " + m[1]).toContain(m[1]!.replace(/\\"/g, '"'));
  });
  test("4. maskMail keeps only the first letter before @ when the domain has no dot (both pages)", () => {
    for (const f of ["public/assets/attend.js", "public/assets/attendance.js"]) {
      const mask = maskOf(f);
      expect(mask("a@localhost"), f).toBe("a****@localhost");
      expect(mask("alice.smith@localhost"), f).toBe("a****@localhost");
      expect(mask("alice.smith@example.com"), f).toBe("a****@e****.com");
    }
  });
  test("5. each organizer table button says whose row it marks", async () => {
    const detail = { session: { id: "att_1", title: "Meeting", status: "open", startsAt: 1, modeText: "Online", mode: "online", counts: { present: 0, eligible: 2 } }, people: [{ voterId: "v1", unit: "A-1", name: "Asha", email: "a", present: false }, { voterId: "v2", unit: "B-2", name: "Bharat", email: "b", present: false }] };
    const pg = runPage("public/assets/attendance.js", async (_m, p) => {
      if (p === "/api/attendance/lists") return { email: "o@x.com", countries: [], lists: [{ id: "lst_1", name: "L", source: "snapshot", role: "organizer", verifySlug: "0123456789abcdef" }] };
      if (p.includes("/attendance/sessions/att_1")) return detail;
      if (p.endsWith("/attendance/sessions")) return { sessions: [{ id: "att_1", title: "Meeting", status: "open", startsAt: 1, modeText: "Online", mode: "online", counts: { present: 0, eligible: 2 } }] };
      return {};
    });
    await tick(); await tick();
    await pg.find((n) => n.tag === "button" && n.kids.join("") === "Open")[0].attrs.on.click(); await tick();
    const btn = pg.find((n) => n.tag === "button" && n.kids.join("") === "Mark present");
    const labels = btn.map((b) => b.attrs["aria-label"]);
    expect(labels).toEqual(["Mark present: A-1", "Mark present: B-2"]);
  });
});
