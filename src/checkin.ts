// AT-3 proxy-aware check-in. Pure: no clock, no network, no storage, no floating point.
// Nothing here knows a law or a default. The voter list's proxy register (snapshot version 2, proxiesFor, for one named meeting event)
// decides who may be checked in for whom; this library never invents a proxy and never decides a limit of its own.
// It never deletes or edits a row (append-only): it returns NEW rows, and instructions for the caller to carry out.
import { normaliseEmail, readSnapshot, type SnapPerson, type Snapshot } from "./snapshot";
import type { PresentPerson, Problem, Question } from "./types";

export type CheckInMode = "in_person" | "remote";

/** One recorded attendance row. Rows are append-only: they are never deleted or edited, only added. */
export interface AttendanceRow {
  eventId: string;
  /** the person who is counted (a principal, for a proxy row) */
  emailId: string;
  /** how the holder (or the person themself) is attending */
  mode: CheckInMode;
  /** true: this person is counted through a proxy held by `heldBy` */
  viaProxy: boolean;
  /** the holder, for a proxy row; null for a person's own row */
  heldBy: string | null;
  unit: string;
  /** this person's own weight, in thousandths (0 for a person with no vote) */
  weightMilli: number;
}

export type Refused = { ok: false; kind: "refused"; problems: Problem[] };
export type Asked = { ok: false; kind: "question"; questions: Question[] };

export interface CheckInContext {
  snapshot: { data: unknown; /** set to true only after YOU verified the signature, see README */ verifiedByCaller: boolean };
  /** the meeting or election being checked in to. Required. */
  eventId: string;
  /** the e-mail ID of the person checking in */
  holder: string;
  /** the rows already recorded for this meeting, exactly as stored */
  rows: readonly unknown[];
}

export type OfferCode =
  | "not_on_voter_list" | "may_not_attend" | "holder_cannot_attend" | "principal_present" | "principal_cannot_vote"
  | "principal_not_on_voter_list" | "taken_by_other_holder" | "proxy_to_self" | "list_has_no_proxies";

export interface SelfOffer {
  emailId: string;
  offered: boolean;
  /** why not, when not offered; null when offered */
  code: OfferCode | null;
  alreadyRecorded: boolean;
  canVote: boolean;
  weightMilli: number;
  /** when someone has already been checked in for you through a proxy: that holder. Checking in yourself sets their entry aside. */
  proxyRowHeldBy: string | null;
  message: string;
}
export interface ProxyOffer {
  emailId: string;
  weightMilli: number;
  /** you already checked in for them; confirming again adds nothing */
  alreadyRecorded: boolean;
  /** they have also checked in themselves, remotely (only in-person attendance sets a proxy aside) */
  principalAlsoRemote: boolean;
  message: string;
}
export interface NotOffered { emailId: string; code: OfferCode; message: string }

export interface CheckInOffer {
  eventId: string;
  asOf: string;
  snapshotVersion: 1 | 2;
  holder: string;
  self: SelfOffer;
  proxies: ProxyOffer[];
  notOffered: NotOffered[];
  /** one plain line about proxies on this voter list (for example that a version 1 file carries none) */
  proxyNote: string | null;
}
export type OfferOutcome = { ok: true; offer: CheckInOffer } | Asked | Refused;

export interface ConfirmInput extends CheckInContext {
  mode: CheckInMode;
  /** Nothing is preselected. `self` and `proxies` must both be given, from what the person actually ticked. */
  confirm: { self: boolean; proxies: readonly string[] };
}

export type Instruction =
  | { kind: "proxy_row_superseded"; principal: string; heldBy: string; row: AttendanceRow; message: string }
  | { kind: "revoke_proxy_in_voter_list"; principal: string; heldBy: string; eventId: string; message: string };

export interface ConfirmResult {
  /** Rows to append. Never delete or edit an existing row. */
  newRows: AttendanceRow[];
  /** confirmed, but already on record, so no second row was made */
  alreadyRecorded: { emailId: string; viaProxy: boolean }[];
  instructions: Instruction[];
  /** plain lines for the person */
  messages: string[];
}
export type ConfirmOutcome = ({ ok: true } & ConfirmResult) | Asked | Refused;

export interface EffectiveRows {
  /** the rows that stand: one own row per person (in person wins over remote) and one proxy row per principal */
  effective: AttendanceRow[];
  /** proxy rows set aside because the principal is present in person (keep them; the voter list's proxy should be revoked) */
  superseded: AttendanceRow[];
  /** proxy rows for a proxy that is not on this voter list any more (revoked or expired): they no longer stand */
  ended: AttendanceRow[];
}
export type EffectiveOutcome = ({ ok: true } & EffectiveRows) | Asked | Refused;

export type WarningCode = "proxy_not_checked_in" | "proxy_holder_not_checked_in";
export interface CheckInWarning { code: WarningCode; who: string; message: string }
export type PresentOutcome =
  | ({ ok: true; present: PresentPerson[]; warnings: CheckInWarning[] } & EffectiveRows)
  | Asked | Refused;

// ---------------------------------------------------------------------------------------------------------------------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const ROW_KEYS = ["eventId", "emailId", "mode", "viaProxy", "heldBy", "unit", "weightMilli"];
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const refused = (problems: Problem[]): Refused => ({ ok: false, kind: "refused", problems });
const ask = (field: string, text: string): Asked => ({ ok: false, kind: "question", questions: [{ field, ask: text }] });

interface Rows extends EffectiveRows {
  own: Map<string, AttendanceRow>;
  /** standing proxy row per principal */
  proxyBy: Map<string, AttendanceRow>;
}
interface Ctx { eventId: string; snap: Snapshot; byEmail: Map<string, SnapPerson>; holder: string; rows: Rows; raw: readonly unknown[] }

function readRows(raw: readonly unknown[], snap: Snapshot, byEmail: Map<string, SnapPerson>, eventId: string): { ok: true; rows: Rows } | Refused {
  const problems: Problem[] = [];
  const bad = (i: number, message: string) => { problems.push({ field: `rows[${i}]`, message }); };
  const own = new Map<string, AttendanceRow>();
  const proxyRows = new Map<string, AttendanceRow>(); // principal|holder
  raw.forEach((r, i) => {
    if (!isObj(r)) { bad(i, "A recorded attendance row is not in the shape we expect, so we have not used the list of rows."); return; }
    for (const k of Object.keys(r)) if (!ROW_KEYS.includes(k)) { bad(i, `A recorded row has a field we do not know ("${k}"), so it may have been changed.`); return; }
    for (const k of ROW_KEYS) if (!(k in r)) { bad(i, `A recorded row is missing "${k}", so it may have been changed.`); return; }
    if (r.eventId !== eventId) { bad(i, "A recorded row belongs to a different meeting than the one you named. Please send only the rows of this meeting."); return; }
    const email = normaliseEmail(r.emailId);
    if (!email) { bad(i, "A recorded row has an e-mail ID that does not look like an address."); return; }
    if (r.mode !== "in_person" && r.mode !== "remote") { bad(i, "A recorded row does not say whether the person was here in person or remotely."); return; }
    if (typeof r.viaProxy !== "boolean") { bad(i, "A recorded row does not say whether it was made through a proxy."); return; }
    const p = byEmail.get(email);
    if (!p) { bad(i, "A recorded row is for someone who is not on this voter list. Please use the voter list the rows were made with."); return; }
    if (r.unit !== p.unit || r.weightMilli !== p.weightMilli) { bad(i, "A recorded row does not match the voter list (its unit or weight differs), so it may have been changed. Please use the voter list the rows were made with."); return; }
    let heldBy: string | null = null;
    if (r.viaProxy) {
      heldBy = normaliseEmail(r.heldBy);
      if (!heldBy) { bad(i, "A proxy row does not say who holds the proxy."); return; }
      const h = byEmail.get(heldBy);
      if (heldBy === email) { bad(i, "A proxy row says someone holds a proxy for themselves."); return; }
      if (!h || !h.canAttend) { bad(i, "A proxy row names a holder who is not on this voter list or may not attend."); return; }
      if (!p.canVote) { bad(i, "A proxy row is for someone who may not vote."); return; }
    } else {
      if (r.heldBy !== null) { bad(i, "A row made by the person themself should not name a proxy holder."); return; }
      if (!p.canAttend) { bad(i, "A recorded row is for someone the voter list says may not attend."); return; }
    }
    const row: AttendanceRow = { eventId, emailId: email, mode: r.mode, viaProxy: r.viaProxy, heldBy, unit: p.unit, weightMilli: p.weightMilli };
    if (!row.viaProxy) { const prev = own.get(email); if (!prev || (prev.mode === "remote" && row.mode === "in_person")) own.set(email, row); }
    else if (!proxyRows.has(email + "|" + heldBy)) proxyRows.set(email + "|" + heldBy, row);
  });
  if (problems.length) return refused(problems);

  const active: AttendanceRow[] = [], ended: AttendanceRow[] = [], superseded: AttendanceRow[] = [];
  for (const row of [...proxyRows.values()].sort((a, b) => byText(a.emailId + a.heldBy, b.emailId + b.heldBy))) {
    const stillListed = snap.version === 2 && (byEmail.get(row.heldBy!)?.proxiesFor.includes(row.emailId) ?? false);
    if (!stillListed) ended.push(row);
    else if (own.get(row.emailId)?.mode === "in_person") superseded.push(row);
    else active.push(row);
  }
  // A proxy row takes the mode of the holder's own recorded row (the holder is the one attending), so a proxy is never counted more
  // favourably than its holder. This is a correction, never a refusal: an in-person proxy row whose holder is only recorded as remote is read
  // as remote; a remote proxy row whose holder is now in person is read as in person. A holder with no own row is left alone (presentFromRows
  // warns, and a quorum does not count that proxy).
  const agreed = (row: AttendanceRow): AttendanceRow => {
    const h = own.get(row.heldBy!);
    return !h || h.mode === row.mode ? row : { ...row, mode: h.mode };
  };
  for (const list of [active, superseded, ended]) list.forEach((r, i) => { list[i] = agreed(r); });
  const proxyBy = new Map<string, AttendanceRow>();
  for (const row of active) {
    if (proxyBy.has(row.emailId)) {
      return refused([{ field: "rows", message: `Two different holders have been recorded as checking in for the same person (${row.emailId}). A person can be checked in through one holder only, so we have not used these rows.` }]);
    }
    proxyBy.set(row.emailId, row);
  }
  const effective = [...own.values(), ...active].sort((a, b) => byText(a.emailId, b.emailId) || Number(a.viaProxy) - Number(b.viaProxy));
  return { ok: true, rows: { effective, superseded, ended, own, proxyBy } };
}

function prepare(input: Partial<CheckInContext> | undefined): { ok: true; ctx: Ctx } | Asked | Refused {
  if (!isObj(input)) return refused([{ field: "input", message: "We did not get the check-in details. Please send them." }]);
  if (input.eventId === undefined || input.eventId === null) return ask("eventId", "Which meeting or election is this check-in for? Proxies belong to one meeting, so please give its ID.");
  if (typeof input.eventId !== "string" || input.eventId.trim() === "") return refused([{ field: "eventId", message: "The meeting or election ID must be a non-empty piece of text." }]);
  const problems: Problem[] = [];
  if (!isObj(input.snapshot) || input.snapshot.verifiedByCaller !== true) {
    problems.push({ field: "snapshot.verifiedByCaller", message: "We do not check the signature on the voter list ourselves. Before using the list, please check its fingerprint and signature against the public key you already trust (the steps are in the README), and then tell us you have by setting verifiedByCaller to true." });
  }
  const sr = readSnapshot(isObj(input.snapshot) ? input.snapshot.data : undefined);
  if (!sr.ok) problems.push(...sr.problems);
  const holder = normaliseEmail(input.holder);
  if (!holder) problems.push({ field: "holder", message: "The e-mail ID of the person checking in does not look like an address." });
  if (input.rows === undefined || input.rows === null) return problems.length ? refused(problems) : ask("rows", "Please send the attendance rows already recorded for this meeting (an empty list if there are none).");
  if (!Array.isArray(input.rows)) problems.push({ field: "rows", message: "The recorded attendance rows must be a list." });
  if (problems.length || !sr.ok || !holder) return refused(problems);
  const snap = sr.snapshot;
  if (snap.version === 2 && snap.proxyEvent !== input.eventId) {
    return refused([{ field: "snapshot.proxyEvent", message: "This voter list was made for a different meeting or election than the one you named, so we have not used it." }]);
  }
  const byEmail = new Map<string, SnapPerson>(snap.people.map((p) => [p.emailId, p]));
  const rr = readRows(input.rows as readonly unknown[], snap, byEmail, input.eventId);
  if (!rr.ok) return rr;
  return { ok: true, ctx: { eventId: input.eventId, snap, byEmail, holder, rows: rr.rows, raw: input.rows as readonly unknown[] } };
}

function buildOffer(c: Ctx): CheckInOffer {
  const me = c.byEmail.get(c.holder);
  const mine = c.rows.own.get(c.holder);
  const taken = c.rows.proxyBy.get(c.holder);
  let self: SelfOffer;
  if (!me) self = { emailId: c.holder, offered: false, code: "not_on_voter_list", alreadyRecorded: false, canVote: false, weightMilli: 0, proxyRowHeldBy: null, message: "You are not on the voter list for this meeting, so we cannot check you in." };
  else if (!me.canAttend) self = { emailId: c.holder, offered: false, code: "may_not_attend", alreadyRecorded: false, canVote: me.canVote, weightMilli: me.weightMilli, proxyRowHeldBy: null, message: "The voter list says you may not attend this meeting, so we cannot check you in." };
  else {
    const note = !me.canVote ? " You may attend but have no vote of your own." : "";
    const replaces = taken?.heldBy ?? null;
    self = {
      emailId: c.holder, offered: true, code: null, alreadyRecorded: !!mine, canVote: me.canVote, weightMilli: me.weightMilli, proxyRowHeldBy: replaces,
      message: (mine ? "You are already checked in." : "You can check yourself in.") + note + (replaces ? " Someone has already been checked in for you through a proxy. If you check in yourself in person, you count for yourself and that proxy is set aside." : ""),
    };
  }
  const proxies: ProxyOffer[] = [], notOffered: NotOffered[] = [];
  const no = (emailId: string, code: OfferCode, message: string) => notOffered.push({ emailId, code, message });
  const list = me ? [...new Set(me.proxiesFor)].sort(byText) : [];
  for (const pe of list) {
    const pp = c.byEmail.get(pe);
    const ownRow = c.rows.own.get(pe);
    if (pe === c.holder) no(pe, "proxy_to_self", "The voter list shows a proxy for you held by you. You check in for yourself, so we left it out.");
    else if (!me!.canAttend) no(pe, "holder_cannot_attend", `We cannot check you in for ${pe}, because the voter list says you may not attend.`);
    else if (!pp) no(pe, "principal_not_on_voter_list", `We cannot check you in for ${pe}: they are not on the voter list.`);
    else if (!pp.canVote) no(pe, "principal_cannot_vote", `We cannot check you in for ${pe}: they have no vote.`);
    else if (ownRow?.mode === "in_person") no(pe, "principal_present", `We cannot check you in for ${pe}: they are here in person, so they count for themselves.`);
    else if (taken_by_other(c, pe)) no(pe, "taken_by_other_holder", `We cannot check you in for ${pe}: someone else has already been checked in as their proxy.`);
    else {
      const rec = c.rows.proxyBy.get(pe);
      proxies.push({
        emailId: pe, weightMilli: pp.weightMilli, alreadyRecorded: !!rec, principalAlsoRemote: ownRow?.mode === "remote",
        message: rec ? `You have already checked in for ${pe}.` : ownRow ? `You can check in for ${pe}. They have also checked in remotely; if they are counted themselves, their own attendance is used.` : `You can check in for ${pe}.`,
      });
    }
  }
  const proxyNote = c.snap.version === 1
    ? "This voter list is version 1 and carries no proxies, so you can check in for yourself only. For proxies, please use the version 2 file made for this meeting."
    : list.length === 0 ? "The voter list shows no proxies held by you for this meeting." : null;
  return { eventId: c.eventId, asOf: c.snap.asOf, snapshotVersion: c.snap.version, holder: c.holder, self, proxies, notOffered, proxyNote };
}
const taken_by_other = (c: Ctx, principal: string) => { const t = c.rows.proxyBy.get(principal); return !!t && t.heldBy !== c.holder; };

/** Step 1: what can be offered to this person, and each proxy that is not offered, with a plain reason. Nothing is recorded. */
export function offerCheckIn(input: CheckInContext): OfferOutcome {
  const p = prepare(input);
  if (!p.ok) return p;
  return { ok: true, offer: buildOffer(p.ctx) };
}

/** Step 2: the person has confirmed an explicit list. Returns the new rows to append (nothing is deleted or edited) and any instructions. */
export function confirmCheckIn(input: ConfirmInput): ConfirmOutcome {
  const p = prepare(input);
  if (!p.ok) return p;
  const c = p.ctx;
  if (input.mode === undefined || input.mode === null) return ask("mode", "Are you here in person or remotely? Please tell us.");
  if (input.mode !== "in_person" && input.mode !== "remote") return refused([{ field: "mode", message: "Please say whether you are here \"in_person\" or \"remote\"." }]);
  if (input.confirm === undefined || input.confirm === null) return ask("confirm", "Please tell us who you are checking in: yourself, and each person you hold a proxy for. Nothing is chosen for you.");
  const cf = input.confirm;
  if (!isObj(cf) || typeof cf.self !== "boolean" || !Array.isArray(cf.proxies)) return refused([{ field: "confirm", message: "The confirmation must say whether you are checking in yourself (true or false) and give a list of the people you are checking in for." }]);
  const wanted = new Set<string>();
  const problems: Problem[] = [];
  (cf.proxies as unknown[]).forEach((x, i) => {
    const e = normaliseEmail(x);
    if (!e) problems.push({ field: `confirm.proxies[${i}]`, message: "One of the people you want to check in for does not look like an e-mail ID." });
    else wanted.add(e);
  });
  if (problems.length) return refused(problems);
  if (!cf.self && wanted.size === 0) return refused([{ field: "confirm", message: "You have not chosen anyone to check in. Nothing was recorded." }]);

  const offer = buildOffer(c);
  const offered = new Map(offer.proxies.map((o) => [o.emailId, o]));
  if (cf.self && !offer.self.offered) problems.push({ field: "confirm.self", message: offer.self.message });
  for (const e of [...wanted].sort(byText)) {
    if (offered.has(e)) continue;
    const why = offer.notOffered.find((n) => n.emailId === e);
    problems.push({ field: "confirm.proxies", message: why ? why.message : `You are not offered a proxy for ${e} on this voter list, so we cannot check you in for them.` });
  }
  const holderHere = !!c.rows.own.get(c.holder) || (cf.self && offer.self.offered);
  if (wanted.size > 0 && !holderHere && problems.length === 0) problems.push({ field: "confirm.self", message: "To check in for someone else, you need to be checked in yourself too. Please include yourself." });
  if (problems.length) return refused(problems.map((x) => ({ field: x.field, message: x.message + " Nothing was recorded; please look at the offer again." })));

  const me = c.byEmail.get(c.holder)!;
  const existing = c.rows.own.get(c.holder);
  // The proxy rows get the holder's own mode once this call is applied. A holder recorded remote who asks for in person but does NOT confirm
  // themself (self: false) stays remote: their own in-person presence is recorded only when they confirm self. We say so in a message.
  const resultingMode: CheckInMode = existing?.mode === "in_person" ? "in_person" : cf.self ? input.mode : existing?.mode ?? input.mode;
  const newRows: AttendanceRow[] = [];
  const already: { emailId: string; viaProxy: boolean }[] = [];
  const messages: string[] = [];
  if (cf.self) {
    if (!existing || (existing.mode === "remote" && input.mode === "in_person")) {
      newRows.push({ eventId: c.eventId, emailId: c.holder, mode: input.mode, viaProxy: false, heldBy: null, unit: me.unit, weightMilli: me.weightMilli });
      messages.push(existing ? "You are now recorded as here in person." : "You are checked in.");
    } else { already.push({ emailId: c.holder, viaProxy: false }); messages.push("You were already checked in, so nothing new was recorded for you."); }
  }
  if (!cf.self && input.mode === "in_person" && existing?.mode === "remote") {
    messages.push("You are recorded as remote and you did not confirm yourself, so your own attendance is unchanged and the proxies are recorded as remote. To be recorded as here in person, check in again with yourself included.");
  }
  for (const e of [...wanted].sort(byText)) {
    const o = offered.get(e)!;
    if (o.alreadyRecorded) { already.push({ emailId: e, viaProxy: true }); messages.push(`You had already checked in for ${e}, so nothing new was recorded.`); continue; }
    const pp = c.byEmail.get(e)!;
    newRows.push({ eventId: c.eventId, emailId: e, mode: resultingMode, viaProxy: true, heldBy: c.holder, unit: pp.unit, weightMilli: pp.weightMilli });
    messages.push(`You are checked in for ${e}.`);
  }

  // what stands after these rows: a proxy row for this person is set aside when they are now here in person
  const after = readRows([...c.raw, ...newRows], c.snap, c.byEmail, c.eventId);
  if (!after.ok) return after; // cannot happen for rows we built from an offer; kept as a guard
  const instructions: Instruction[] = [];
  for (const row of after.rows.superseded) {
    if (row.emailId !== c.holder) continue;
    instructions.push({
      kind: "proxy_row_superseded", principal: row.emailId, heldBy: row.heldBy!, row,
      message: `You are here in person, so you count for yourself. The row recorded for you through ${row.heldBy} is set aside. Please keep it (rows are never deleted or edited) and treat it as superseded.`,
    });
    instructions.push({
      kind: "revoke_proxy_in_voter_list", principal: row.emailId, heldBy: row.heldBy!, eventId: c.eventId,
      message: `Please revoke the proxy you gave ${row.heldBy} for this meeting in the voter list, so it is not counted a second time. We only tell you this; we do not change the voter list.`,
    });
    messages.push(`Because you are here in person, the entry made for you through ${row.heldBy} is set aside, and that proxy should be revoked in the voter list.`);
  }
  return { ok: true, newRows, alreadyRecorded: already, instructions, messages };
}

/** The rows that stand, with the proxy rows that were set aside (principal here in person) or ended (proxy no longer on the voter list). */
export function effectiveRows(input: Pick<CheckInContext, "snapshot" | "eventId" | "rows">): EffectiveOutcome {
  const p = prepare({ ...input, holder: "nobody@example.com" });
  if (!p.ok) return p;
  const { effective, superseded, ended } = p.ctx.rows;
  return { ok: true, effective, superseded, ended };
}

/**
 * Turns the effective rows into the `present` list that computeQuorum takes: one entry per person who checked in themself (in person wins over
 * remote). Principals are NOT listed: computeQuorum reads proxies from the same voter list and counts them only for a present holder, according
 * to the caller's own parameters (proxies, remote, cap, floor).
 *
 * Each entry carries `proxiesConfirmed`: the principals that holder actually checked in for (empty when none), so computeQuorum counts only
 * those. A proxy the voter list shows but the holder did not confirm is not counted; it is listed in `warnings` (proxy_not_checked_in) for information.
 */
export function presentFromRows(input: Pick<CheckInContext, "snapshot" | "eventId" | "rows">): PresentOutcome {
  const p = prepare({ ...input, holder: "nobody@example.com" });
  if (!p.ok) return p;
  const { rows, byEmail } = p.ctx;
  // proxiesConfirmed is always given (empty when none): exactly the principals this holder has a standing proxy row for. Rows whose principal
  // is here in person (superseded) or whose proxy is no longer on the voter list (ended) are not in rows.proxyBy, so they never appear.
  const confirmed = new Map<string, string[]>();
  for (const r of rows.proxyBy.values()) confirmed.set(r.heldBy!, [...(confirmed.get(r.heldBy!) ?? []), r.emailId]);
  const present: PresentPerson[] = [...rows.own.values()].sort((a, b) => byText(a.emailId, b.emailId)).map((r) => ({ emailId: r.emailId, mode: r.mode, proxiesConfirmed: (confirmed.get(r.emailId) ?? []).sort(byText) }));
  const warnings: CheckInWarning[] = [];
  for (const r of rows.own.values()) {
    for (const pe of byEmail.get(r.emailId)?.proxiesFor ?? []) {
      const pp = byEmail.get(pe);
      if (pe === r.emailId || !pp || !pp.canVote) continue; // a quorum would not count these either
      if (rows.proxyBy.get(pe)?.heldBy === r.emailId || rows.own.has(pe)) continue;
      warnings.push({ code: "proxy_not_checked_in", who: pe, message: `${r.emailId} is checked in and the voter list shows a proxy for ${pe}, but nobody checked in for ${pe}. It is not in proxiesConfirmed, so a quorum will not count it.` });
    }
  }
  for (const r of rows.proxyBy.values()) {
    if (!rows.own.has(r.heldBy!)) warnings.push({ code: "proxy_holder_not_checked_in", who: r.emailId, message: `Someone was checked in for ${r.emailId}, but their holder ${r.heldBy} is not checked in themself, so a quorum will not count that proxy.` });
  }
  warnings.sort((a, b) => byText(a.code + a.who, b.code + b.who));
  return { ok: true, present, warnings, effective: rows.effective, superseded: rows.superseded, ended: rows.ended };
}
