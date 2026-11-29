// A8: an upload list. A listed Organizer (or anyone, where signup is open) uploads an Excel or CSV sheet, or pastes one, and gets a NEW list of their own: one att_lists row
// (source 'upload', no snapshot, no fingerprint: "uploaded by the Organizer, not verified by a Voter List", PLAN-AT1 M5), one att_snapshots row (seq 1, source 'upload'), the att_people rows,
// the Organizer's membership and one signed audit line, all in ONE batch. Ported from voter-list src/attendance.ts `uploadRoster`; the source wrote `societies` and `voters`, this writes the Attendance tables.
//
// Kept from the source: who may upload (a listed Organizer, or signup open), the formats (csv, xlsx, paste), the list name (2 to 80 letters, control characters removed, no phone number or e-mail ID),
// the country list and its time zones, 20 uploads an hour for one person (a preview counts too), the reasons a row is left out (no e-mail ID, no ID, a bad ID, no name, a duplicate), the preview (`dryRun`)
// that writes nothing, at most 6000 people, at most 10 lists for one Organizer, and that only the sheet reader's own messages reach the person (any other fault is "That file could not be read.").
// Changed on purpose (CHANGELOG 0.13.0):
//   * the e-mail ID is stored in the ONE normal form `addressOf` (after the vendored `cleanEmail` has mended what it mends); a row whose address `addressOf` refuses is left out like one with no address;
//   * "Allowed to attend: No" on the sheet is kept (can_attend = 0): the person is on the list, may sign in, but is not counted and cannot be marked. The source ignored that column;
//   * the size of what was sent is checked BEFORE the sheet is decoded or read (base64 and text), not only inside the reader;
//   * the mobile number is kept only if it looks like a number (digits and + ( ) - and spaces, at most 20), otherwise it is left blank; control and direction-override characters are taken out of names;
//   * the 10-lists rule is also a guard inside the batch, so two uploads at the same moment cannot both pass it;
//   * the audit line holds counts and the format only (no title: a title is free text and can hold a name).
// An upload ALWAYS makes a new list with new ids. It takes no list id from the request, so it can never add to, replace or change a snapshot list or another person's list.
// No mail is sent. No OR REPLACE or OR IGNORE; foreign keys are never switched off.
import { commit, guardChanged, looksPrivate, pseudonym, staffActor } from "./audit";
import { noControls } from "./attendance";
import { signupOpen } from "./mode";
import { isListedOrganizer, rateLimit } from "./auth";
import { uid, type D1Stmt, type Env } from "./db";
import { COUNTRY_TZ, ERR, ROSTER_WHY, UPLOAD_ERRORS, attendRefusal, badCountry } from "./error-messages";
import { HttpError } from "./errors";
import { addressOf, personKey } from "./person";
import { noContactDetails } from "./time";
import { MAX_ROWS, MAX_TEXT_BYTES } from "./vendor/csv";
import { fromB64url, randomHex } from "./vendor/crypto";
import { parseUpload } from "./vendor/importer";
import { maskEmail, maskName } from "./vendor/masking";
import { cleanEmail, squeeze } from "./vendor/text";

export interface RosterInput { title?: unknown; country?: unknown; format?: unknown; text?: unknown; base64?: unknown; dryRun?: unknown }

/** The most the router reads for this one route (the source's limit for every route): an 8 MB workbook as base64 is about 10.7 MB. Every other route keeps its 100 kB. */
export const ROSTER_MAX_BODY = 12_000_000;
/** The reader refuses a workbook above 8 MB (src/vendor/xlsx.ts MAX_ZIP); the same number here, checked on the base64 text BEFORE it is decoded (4 characters carry 3 bytes, plus a little padding). */
const MAX_XLSX_BYTES = 8_000_000;
const MAX_BASE64_CHARS = Math.ceil(MAX_XLSX_BYTES / 3) * 4 + 8;
const MAX_PEOPLE = MAX_ROWS;
const MAX_OWN_LISTS = 10;
const RATE_PER_HOUR = 20;
/** Rows per INSERT ... json_each: one bound text value of about 100 rows, so the statement stays far below D1's limits (100 bound values, 100 KB of SQL). */
const ROWS_PER_INSERT = 100;

const TOO_BIG_XLSX = "This Excel file is larger than 8 MB. Please split the list.";
const TOO_BIG_TEXT = "This file is larger than 3 MB. Please split the list.";

// UPLOAD_ERRORS must hold the two texts above or they would show as "That file could not be read." (a test checks this)
const plain = (message: string) => new HttpError(400, UPLOAD_ERRORS.includes(message) ? message : ERR.badFile, "bad_file");

const aText = (v: unknown): string | null => (typeof v === "string" ? v : null);
/** Control characters (C0, C1) and the invisible direction overrides are taken out of a name. (The vendored `squeeze` already removes zero-width characters, the joiners U+200C and U+200D among them: that is the source reader's behaviour, shared with the Voter List, and is not changed here.) */
const cleanText = (s: string) => squeeze(noControls(s).replace(/[‪-‮⁦-⁩]/g, ""));

/** The unit rule of the source: no phone number or e-mail ID, at most 40 characters, letters, digits and a few signs, and not a sentence. */
// the length is tested FIRST (audit fix): `looksPrivate` runs several patterns, which must only ever see 40 characters
export const goodUnit = (u: string) => !(u.length > 40 || looksPrivate(u) || !/^[A-Za-z0-9][A-Za-z0-9 \-\/.,#()]*$/.test(u) || (u.match(/[A-Za-z]{3,}/g) ?? []).length > 2);

interface Add { unit: string; unitKey: string; name: string; mobile: string; email: string; canAttend: boolean }

/**
 * Reads the sheet, refuses rows with no usable e-mail ID (and says how many and why), and, unless `dryRun`, makes the list.
 * `email` is the signed-in person (the router gives the staff session's address). Nothing here sends mail.
 */
export async function uploadRoster(env: Env, now: number, emailIn: string, input: RosterInput) {
  const email = addressOf(emailIn);
  if (!email) throw new HttpError(401, "Please sign in.", "signed_out");
  if (!signupOpen(env) && !isListedOrganizer(env, email)) throw new HttpError(403, ERR.notOrganizer, "not_organizer");
  const format = aText(input.format);
  if (format !== "csv" && format !== "xlsx" && format !== "paste") throw new HttpError(400, ERR.badFormat, "bad_format");
  const titleIn = aText(input.title);
  const title = titleIn === null ? "" : squeeze(noControls(titleIn));
  if (title.length < 2 || title.length > 80) throw new HttpError(400, ERR.badListName, "bad_title");
  noContactDetails(title, "the name");
  const countryIn = input.country === undefined || input.country === null ? "" : aText(input.country);
  if (countryIn === null) throw new HttpError(400, badCountry(Object.keys(COUNTRY_TZ)), "bad_country");
  const country = squeeze(countryIn) || "India";
  if (!Object.hasOwn(COUNTRY_TZ, country)) throw new HttpError(400, badCountry(Object.keys(COUNTRY_TZ)), "bad_country");
  const text = input.text === undefined || input.text === null ? undefined : aText(input.text);
  const b64 = input.base64 === undefined || input.base64 === null ? undefined : aText(input.base64);
  if (text === null || b64 === null) throw new HttpError(400, ERR.badFile, "bad_file");
  // size BEFORE anything is decoded or parsed (and before the person's allowance is used)
  if (b64 !== undefined && b64.length > MAX_BASE64_CHARS) throw plain(TOO_BIG_XLSX);
  if (text !== undefined && text.length > MAX_TEXT_BYTES) throw plain(TOO_BIG_TEXT);
  const pid = await pseudonym(env, email);
  await rateLimit(env, `roster:${pid}`, RATE_PER_HOUR, 3_600_000, now);

  let parsed;
  try {
    const norm = b64 ? stripPadding(b64.replace(/\+/g, "-").replace(/\//g, "_")) : "";
    parsed = await parseUpload({ format, ...(text !== undefined ? { text } : {}), ...(norm ? { bytes: fromB64url(norm) } : {}) }, { country, ruleCode: 1 });
  } catch (e) { // only the sheet reader's own messages (they have Hindi lines) reach the person; a fault inside the reader or the decoder is "That file could not be read."
    throw plain(String((e as Error)?.message ?? ""));
  }

  const skipped = { noEmail: 0, noUnit: 0, badUnit: 0, noName: 0, duplicate: 0 };
  const seen = new Map<string, { row: number; canAttend: boolean }>(); const add: Add[] = []; let cannotAttend = 0; const conflicts = new Set<number>();
  for (const r of parsed.rows) {
    if (!r.unitKey) { skipped.noUnit++; continue; }
    if (!goodUnit(r.unit)) { skipped.badUnit++; continue; }
    const em = cleanEmail(r.email); const address = em.ok ? addressOf(em.value) : null;
    if (!address) { skipped.noEmail++; continue; }
    const name = cleanText(r.name);
    if (!name || name.length > 120) { skipped.noName++; continue; }
    const k = r.unitKey + "|" + address; const prev = seen.get(k);
    if (prev) { skipped.duplicate++; if (prev.canAttend !== r.canAttend) { conflicts.add(prev.row); conflicts.add(r.sourceRow ?? r.rowNo); } continue; }   // the same person twice with different answers: the upload is refused below
    seen.set(k, { row: r.sourceRow ?? r.rowNo, canAttend: r.canAttend });
    const mobile = /^[0-9+() -]{1,20}$/.test(r.mobile) ? r.mobile : "";
    if (!r.canAttend) cannotAttend++;
    add.push({ unit: r.unit, unitKey: r.unitKey, name, mobile, email: address, canAttend: r.canAttend });
  }
  // a restriction must not be lost: the real upload does not go ahead while one row says No and another row of the same person says Yes, while a value in "Allowed to attend" cannot be read
  // (it would be taken as Yes), or while two columns both look like "Allowed to attend". The preview shows the same, and says it would be refused.
  const conflictRows = [...conflicts].sort((a, b) => a - b);
  const refusal = attendRefusal(parsed.badAttend, conflictRows, parsed.attendHeadings);
  const report = {
    read: parsed.rowsRead, willAdd: add.length, cannotAttend, skipped,
    why: ROSTER_WHY,
    problems: parsed.problems.slice(0, 50), unknownColumns: parsed.unknownColumns.slice(0, 20).map((c) => c.slice(0, 60)),
    attendCheck: { unreadableRows: parsed.badAttend.slice(0, 50), conflictRows: conflictRows.slice(0, 50), headings: parsed.attendHeadings.slice(0, 10).map((h) => h.slice(0, 60)), wouldRefuse: refusal },
    sample: add.slice(0, 5).map((a) => ({ unit: a.unit, name: maskName(a.name), email: maskEmail(a.email) })),
  };
  if (input.dryRun === true) return { dryRun: true as const, ...report };
  if (refusal) throw new HttpError(400, refusal, "bad_attend");   // `badAttend` holds ALL the unreadable rows, while `problems` holds only the first 200 of every kind
  if (!add.length) throw new HttpError(409, ERR.nothingNew, "nothing_new");
  if (add.length > MAX_PEOPLE) throw new HttpError(400, ERR.tooMany, "too_many");
  const own = await env.DB.prepare("SELECT COUNT(*) AS n FROM memberships WHERE email = ? AND status = 'active' AND role = 'organizer'").bind(email).first<{ n: number }>();
  if ((own?.n ?? 0) >= MAX_OWN_LISTS) throw new HttpError(409, ERR.tooManyLists, "too_many");

  const id = uid("lst"), snapshotId = uid("snp"), slug = randomHex(8);
  const keys = await Promise.all(add.map((a) => personKey(a.unit, a.email)));
  const stmts: D1Stmt[] = [
    env.DB.prepare("INSERT INTO att_lists (id, name, country, tz_offset_min, source, source_list_id, verify_slug, created_by, created_at) VALUES (?, ?, ?, ?, 'upload', NULL, ?, ?, ?)").bind(id, title, country, COUNTRY_TZ[country]!, slug, pid, now),
    // the same rule as the check above, inside the batch: two uploads at the same moment cannot both pass it
    env.DB.prepare("INSERT INTO memberships (list_id, email, role, status, invited_by, created_at) SELECT ?, ?, 'organizer', 'active', ?, ? WHERE (SELECT COUNT(*) FROM memberships WHERE email = ? AND role = 'organizer' AND status = 'active') < ?").bind(id, email, pid, now, email, MAX_OWN_LISTS),
    guardChanged(env, ERR.tooManyLists),
    env.DB.prepare("INSERT INTO att_snapshots (id, list_id, seq, source, people_count, imported_by, imported_at) VALUES (?, ?, 1, 'upload', ?, ?, ?)").bind(snapshotId, id, add.length, pid, now),
  ];
  for (let i = 0; i < add.length; i += ROWS_PER_INSERT) {
    const rows = add.slice(i, i + ROWS_PER_INSERT).map((a, j) => [keys[i + j]!, a.unit, a.unitKey, a.email, a.name, a.mobile, a.canAttend ? 1 : 0]);
    stmts.push(env.DB.prepare(`INSERT INTO att_people (list_id, snapshot_id, person_key, source, unit, unit_key, email_id, name, capacity, mobile, can_attend)
      SELECT ?, ?, json_extract(j.value,'$[0]'), 'upload', json_extract(j.value,'$[1]'), json_extract(j.value,'$[2]'), json_extract(j.value,'$[3]'), json_extract(j.value,'$[4]'), NULL, json_extract(j.value,'$[5]'), json_extract(j.value,'$[6]')
      FROM json_each(?) j ORDER BY j.key`).bind(id, snapshotId, JSON.stringify(rows)));
  }
  // counts and the format only: no title, no name, no address
  await commit(env, id, stmts, "attendance.roster_uploaded", await staffActor(env, email, "organizer"), { count: add.length, skipped: Object.values(skipped).reduce((a, b) => a + b, 0), format }, now);
  return { dryRun: false as const, list: { id, name: title, link: `/attend/${slug}`, verifySlug: slug }, added: add.length, ...report };
}

/** The upload lists this person works on (not erased ones), newest first. */
export async function myRosters(env: Env, email: string) {
  const who = addressOf(email);
  if (!who) return { lists: [] as Array<{ id: string; name: string; role: string; link: string }> };
  const rs = await env.DB.prepare("SELECT l.id, l.name, l.verify_slug, m.role FROM memberships m JOIN att_lists l ON l.id = m.list_id WHERE m.email = ? AND m.status = 'active' AND l.source = 'upload' AND l.erased_at IS NULL ORDER BY l.created_at DESC, l.id LIMIT 100")
    .bind(who).all<{ id: string; name: string; verify_slug: string; role: string }>();
  return { lists: rs.results.map((x) => ({ id: x.id, name: x.name, role: x.role, link: `/attend/${x.verify_slug}` })) };
}
/** The "=" padding taken off the end of a base64 text, in one pass (audit fix: `/=+$/` took time that grows with the square of a long run of "=": 10 MB of them would have run for hours). */
export const stripPadding = (s: string): string => { let e = s.length; while (e > 0 && s.charCodeAt(e - 1) === 61) e--; return s.slice(0, e); };
