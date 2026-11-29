// Copied from voter-list src/lists.ts (localToMs, msToLocal, noContactDetails), not vendored: this file is Attendance's own.
// Only the import of HttpError (now ./errors) and the vendored masking path differ from the source.
import { HttpError } from "./errors";
import { scanPublic } from "./vendor/masking";

export function noContactDetails(text: string, what: string) {
  if (scanPublic(text).length) throw new HttpError(400, `Please do not write phone numbers or e-mail IDs in ${what}.`);
}

/** "2026-12-05T18:00" in the list's own time zone -> UTC milliseconds. */
export function localToMs(local: string, tzOffsetMin: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || h > 23 || mi > 59) return null;
  return t.getTime() - tzOffsetMin * 60_000;
}
export const msToLocal = (ms: number, tzOffsetMin: number): string => new Date(ms + tzOffsetMin * 60_000).toISOString().slice(0, 16);
