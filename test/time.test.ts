// A3: src/time.ts (localToMs, msToLocal, noContactDetails copied from voter-list src/lists.ts). The source has no direct unit tests of these three;
// its elections tests only use them as helpers, so these are new.
import { describe, expect, test } from "bun:test";
import { localToMs, msToLocal, noContactDetails } from "../src/time";
import { HttpError } from "../src/errors";

describe("time", () => {
  test("a local time in the list's zone becomes UTC milliseconds and back", () => {
    expect(localToMs("2026-12-05T18:00", 330)).toBe(Date.UTC(2026, 11, 5, 12, 30));
    expect(localToMs("2026-12-05 18:00", 330)).toBe(Date.UTC(2026, 11, 5, 12, 30));
    expect(localToMs("2026-12-05T18:00", -300)).toBe(Date.UTC(2026, 11, 5, 23, 0));
    expect(msToLocal(Date.UTC(2026, 11, 5, 12, 30), 330)).toBe("2026-12-05T18:00");
    for (const tz of [330, 0, -300, 345, 480]) expect(msToLocal(localToMs("2027-03-01T00:05", tz)!, tz)).toBe("2027-03-01T00:05");
  });
  test("a day boundary moves with the zone", () => {
    expect(msToLocal(Date.UTC(2026, 10, 20, 18, 31), 330)).toBe("2026-11-21T00:01");
    expect(msToLocal(Date.UTC(2026, 10, 20, 18, 31), 0)).toBe("2026-11-20T18:31");
  });
  test("impossible or badly written times are null, never rolled over", () => {
    for (const bad of ["", "tomorrow", "2026-12-05", "2026-02-30T10:00", "2026-13-01T10:00", "2026-12-05T24:00", "2026-12-05T10:60", "2026-12-05T10:00:00", "05/12/2026 18:00"]) expect(localToMs(bad, 330), bad).toBeNull();
    expect(localToMs("  2026-12-05T18:00  ", 330)).not.toBeNull();
  });
  test("noContactDetails refuses a phone number or an e-mail ID with a 400 and names what it was for", () => {
    for (const bad of ["Call 9876543210", "write to asha@sample.example", "+91 98765 43210"]) {
      let err: unknown;
      try { noContactDetails(bad, "the title"); } catch (e) { err = e; }
      expect(err, bad).toBeInstanceOf(HttpError);
      expect(err).toMatchObject({ status: 400, message: "Please do not write phone numbers or e-mail IDs in the title." });
    }
    expect(() => noContactDetails("Annual meeting, hall 2", "the place")).not.toThrow();
  });
});
