// AT-2 quorum service. Pure: no clock, no network, no storage, no floating point. Whole numbers and exact fractions only.
// Nothing here knows a law or a default. The failure action is returned as data and is never carried out.
import { canonicalJson, sha256Hex } from "./canonical";
import { readParams } from "./params";
import { normaliseEmail, readSnapshot, type SnapPerson } from "./snapshot";
import type { Problem, QuorumInput, QuorumOutcome, QuorumParams, ReasonCode, ReportLine } from "./types";

export const RECORD_VERSION = 1;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** ceil(total x num / den) with whole numbers only. */
export function ceilShare(total: bigint, num: bigint, den: bigint): bigint {
  return (total * num + den - 1n) / den;
}
/** Does `present` meet the share? strict: more than the exact share; otherwise at least the share rounded up. */
export function meetsShare(present: bigint, total: bigint, num: bigint, den: bigint, strict: boolean): boolean {
  return strict ? present * den > total * num : present >= ceilShare(total, num, den);
}

const refused = (problems: Problem[]): QuorumOutcome => ({ ok: false, kind: "refused", problems });
const safe = (n: bigint): number => { if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("number too large"); return Number(n); };

export function computeQuorum(input: QuorumInput): QuorumOutcome {
  const problems: Problem[] = [];
  const pr = readParams(isObj(input?.params) ? (input.params as Record<string, unknown>) : {});
  if (!isObj(input?.params)) problems.push({ field: "params", message: "We did not get the quorum values. Please send them." });
  if (!pr.ok) problems.push(...pr.problems);

  if (input?.snapshot?.verifiedByCaller !== true) {
    problems.push({ field: "snapshot.verifiedByCaller", message: "We do not check the signature on the voter list ourselves. Before using the list, please check its fingerprint and signature against the public key you already trust (the steps are in the README), and then tell us you have by setting verifiedByCaller to true." });
  }
  const sr = readSnapshot(input?.snapshot?.data);
  if (!sr.ok) problems.push(...sr.problems);

  // the people who are present
  const modes = new Map<string, "in_person" | "remote">();
  const listedTwice: string[] = [];
  const confirmedBy = new Map<string, Set<string>>(); // holder -> principals the holder confirmed (only for entries that gave a list)
  if (!Array.isArray(input?.present)) problems.push({ field: "present", message: "We did not get the list of people who are present." });
  else input.present.forEach((p, i) => {
    const e = normaliseEmail(p?.emailId);
    if (!e) { problems.push({ field: `present[${i}].emailId`, message: "One of the people you listed as present has an e-mail ID that does not look like an address." }); return; }
    if (p.mode !== "in_person" && p.mode !== "remote") { problems.push({ field: `present[${i}].mode`, message: "Please say whether each person is here \"in_person\" or \"remote\"." }); return; }
    if (p.proxiesConfirmed !== undefined) {
      if (!Array.isArray(p.proxiesConfirmed)) { problems.push({ field: `present[${i}].proxiesConfirmed`, message: "The list of proxies this person confirmed must be a list of e-mail IDs (an empty list if they confirmed none)." }); return; }
      const set = confirmedBy.get(e) ?? new Set<string>();
      for (const x of p.proxiesConfirmed as unknown[]) {
        const pe = normaliseEmail(x);
        if (!pe) { problems.push({ field: `present[${i}].proxiesConfirmed`, message: "One of the proxies listed as confirmed does not look like an e-mail ID." }); continue; }
        set.add(pe);
      }
      confirmedBy.set(e, set);
    }
    const prev = modes.get(e);
    if (prev) { listedTwice.push(e); if (p.mode === "in_person") modes.set(e, "in_person"); } else modes.set(e, p.mode);
  });

  if (problems.length) return refused(problems);
  if (!pr.ok) return { ok: false, kind: "question", questions: pr.questions };
  if (!sr.ok) return refused([]); // unreachable: sr.ok was checked through problems
  const params: QuorumParams = pr.params;
  const snap = sr.snapshot;

  if (params.proxies === "count" && snap.version === 1) {
    return refused([{ field: "proxies", message: "You said proxies count, but this voter list is version 1 and carries no proxies. Please ask for the version 2 file made for this meeting, or tell us proxies are not counted." }]);
  }
  if (params.proxies === "count" && snap.version === 2 && (input.expectedProxyEvent === undefined || input.expectedProxyEvent === null)) {
    return { ok: false, kind: "question", questions: [{ field: "expectedProxyEvent", ask: "Which meeting or election are the proxies for? Proxies are only counted from a voter list made for that meeting, so please give its proxy event ID." }] };
  }
  if (input.expectedProxyEvent !== undefined && input.expectedProxyEvent !== null && (typeof input.expectedProxyEvent !== "string" || input.expectedProxyEvent === "")) {
    return refused([{ field: "expectedProxyEvent", message: "The meeting or election ID for the proxies must be a non-empty piece of text." }]);
  }
  if (typeof input.expectedProxyEvent === "string" && snap.version === 2 && snap.proxyEvent !== input.expectedProxyEvent) {
    return refused([{ field: "snapshot.proxyEvent", message: "This voter list was made for a different meeting or election than the one you named, so we have not used it." }]);
  }

  const byEmail = new Map<string, SnapPerson>(snap.people.map((p) => [p.emailId, p]));
  // a confirmed proxy must be one the voter list shows for that holder: naming any other is refused, never counted
  const notShown: Problem[] = [];
  for (const [holder, set] of confirmedBy) for (const pe of [...set].sort()) {
    if (!(byEmail.get(holder)?.proxiesFor ?? []).includes(pe)) notShown.push({ field: "present.proxiesConfirmed", message: `${holder} is listed as having confirmed a proxy for ${pe}, but the voter list does not show that proxy for ${holder}. We have not counted anything; please correct the list.` });
  }
  if (notShown.length) return refused(notShown);
  const report: ReportLine[] = [];
  const tally: Partial<Record<ReasonCode, number>> = {};
  const note = (code: ReasonCode, who: string | null, message: string) => { report.push({ code, who, message }); tally[code] = (tally[code] ?? 0) + 1; };

  // ---- the total, on the chosen basis ----
  const unitWeight = new Map<string, number>();
  let personsTotal = 0;
  for (const p of snap.people) if (p.canVote) { unitWeight.set(p.unit, p.weightMilli); personsTotal++; }
  let total = 0n;
  if (params.basis === "weight") for (const w of unitWeight.values()) total += BigInt(w); else total = BigInt(personsTotal);
  if (total === 0n) return refused([{ field: "snapshot.people", message: params.basis === "weight" ? "Nobody on this voter list carries any weight, so there is nothing to work a quorum from." : "Nobody on this voter list may vote, so there is nothing to work a quorum from." }]);

  if (total >= BigInt(Number.MAX_SAFE_INTEGER)) return refused([{ field: "snapshot.people", message: "The total on this voter list is too large for us to report exactly, so we have not worked a quorum from it. Please check the weights on the list." }]);

  // ---- who counts in their own right ----
  const direct = new Set<string>();
  const holdersOnly = new Set<string>(); // present, may attend, no vote of their own: they count only for the proxies they hold
  for (const e of [...modes.keys()].sort()) {
    const p = byEmail.get(e);
    const mode = modes.get(e)!;
    if (!p) { note("not_on_snapshot", e, `We did not count ${e}: they are not on the voter list you gave us.`); continue; }
    if (!p.canAttend) { note("may_not_attend", e, `We did not count ${e}: the voter list says they may not attend.`); continue; }
    const remoteOff = mode === "remote" && params.remote === "ignore";
    if (!p.canVote) {
      note("no_vote", e, `We did not count ${e}: they may attend but have no vote.`);
      if (!remoteOff) holdersOnly.add(e); // they may still hold proxies
      continue;
    }
    if (remoteOff) { note("remote_not_counted", e, `We did not count ${e}: they joined remotely, and your rules do not count remote attendance.`); continue; }
    direct.add(e);
  }
  for (const e of listedTwice) note("listed_twice", e, `${e} was listed more than once, so we counted them once.`);

  // ---- weights counted, with the holder they are counted for ----
  const mine = new Map<string, { own: bigint; proxies: bigint }>();
  const unitOwner = new Map<string, string>();
  for (const e of direct) {
    const p = byEmail.get(e)!;
    if (params.basis === "persons") { mine.set(e, { own: 1n, proxies: 0n }); continue; }
    if (unitOwner.has(p.unit)) { mine.set(e, { own: 0n, proxies: 0n }); note("same_unit_counted_once", e, `${e} shares a unit with someone already counted, so the unit's weight was counted once.`); continue; }
    unitOwner.set(p.unit, e);
    mine.set(e, { own: BigInt(p.weightMilli), proxies: 0n });
  }

  for (const e of [...holdersOnly].sort()) mine.set(e, { own: 0n, proxies: 0n });

  // ---- proxies ----
  const claimed = new Set<string>();
  const claimedBy = new Map<string, string>(); // principal -> the holder it was counted for
  if (params.proxies === "count") {
    const unsaid = [...mine.keys()].sort().filter((h) => byEmail.get(h)!.proxiesFor.length > 0 && !confirmedBy.has(h));
    if (unsaid.length) return { ok: false, kind: "question", questions: unsaid.map((h) => ({ field: "present.proxiesConfirmed", ask: `${h} holds proxies on the voter list. Which of them did ${h} confirm they are present for? Please give the list in proxiesConfirmed (an empty list if none). We do not assume that every proxy shown was confirmed.` })) };
  }
  for (const [holder] of mine) {
    const h = byEmail.get(holder)!;
    if (h.proxiesFor.length === 0) continue;
    if (params.proxies === "ignore") { note("proxy_ignored_by_rule", holder, `${holder} holds ${h.proxiesFor.length} proxy(ies), which we did not count because your rules do not count proxies.`); continue; }
    for (const pe of h.proxiesFor) {
      const pp = byEmail.get(pe);
      if (pe === holder) { note("proxy_to_self", holder, `${holder} is listed as holding a proxy for themselves; we ignored that.`); continue; }
      if (claimed.has(pe)) { note("proxy_listed_twice", pe, `A proxy for ${pe} is held by more than one person; we counted it once, for the first holder.`); continue; }
      if (!pp) { note("principal_not_on_snapshot", pe, `We did not count the proxy ${holder} holds for ${pe}: ${pe} is not on the voter list.`); continue; }
      if (!pp.canVote) { note("principal_cannot_vote", pe, `We did not count the proxy ${holder} holds for ${pe}: ${pe} may not vote.`); continue; }
      if (direct.has(pe)) { note("principal_present", pe, `We did not count the proxy ${holder} holds for ${pe}: ${pe} is present themselves, and counts in their own right.`); continue; }
      if (!confirmedBy.get(holder)!.has(pe)) { note("proxy_not_confirmed", pe, `We did not count the proxy ${holder} holds for ${pe}: ${holder} did not confirm it.`); continue; }
      const m = mine.get(holder)!;
      if (params.basis === "weight") {
        if (unitOwner.has(pp.unit)) { note("principal_unit_already_counted", pe, `We did not count the proxy ${holder} holds for ${pe}: their unit was already counted.`); continue; }
        unitOwner.set(pp.unit, holder);
        m.proxies += BigInt(pp.weightMilli);
      } else m.proxies += 1n;
      claimed.add(pe);
      claimedBy.set(pe, holder);
    }
  }
  // present holders whose proxies were not counted, with the reason
  if (params.proxies === "count") for (const e of [...modes.keys()].sort()) {
    const p = byEmail.get(e);
    if (!p || p.proxiesFor.length === 0 || mine.has(e)) continue;
    const why = !p.canAttend ? "the voter list says they may not attend" : "they joined remotely, and your rules do not count remote attendance";
    note("proxy_holder_not_counted", e, `${e} holds ${p.proxiesFor.length} proxy(ies), but we did not count them as present, because ${why}. So their proxies were not counted either.`);
  }

  // ---- cap on one holder's share ----
  let capAmount: bigint | null = null;
  if (params.cap !== "none") {
    capAmount = (total * BigInt(params.cap.share.num)) / BigInt(params.cap.share.den);
    if (capAmount === 0n) return refused([{ field: "cap", message: "With that limit, one holder could count for nothing at all. Please check the limit you entered." }]);
  }
  let present = 0n;
  const holders: { own: number; proxies: number; counted: number }[] = [];
  for (const [holder, m] of [...mine].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const sum = m.own + m.proxies;
    const counted = capAmount !== null && sum > capAmount ? capAmount : sum;
    if (counted < sum) note("capped", holder, `${holder} (with their proxies) was limited to the most one holder may count under your rules.`);
    present += counted;
    if (sum > 0n) holders.push({ own: safe(m.own), proxies: safe(m.proxies), counted: safe(counted) });
  }
  holders.sort((a, b) => b.counted - a.counted || b.own - a.own || b.proxies - a.proxies);

  // ---- the rule ----
  const num = BigInt(params.percent.num), den = BigInt(params.percent.den);
  const needed = ceilShare(total, num, den);
  const minimumPresent = params.strict ? (total * num) / den + 1n : needed;
  const shareMet = meetsShare(present, total, num, den, params.strict);
  const floor = params.floorPersons === "none" ? null : params.floorPersons.persons;
  const personsCounted = direct.size + (params.proxies === "count" && params.floorProxied === "count" ? claimed.size : 0);
  const floorMet = floor === null ? true : personsCounted >= floor;
  const met = shareMet && floorMet;
  const reason = met ? null : !shareMet && !floorMet ? ("share_and_floor" as const) : !shareMet ? ("share" as const) : ("floor" as const);

  const asOf = snap.asOf;
  const presentN = safe(present), neededN = safe(needed), minN = safe(minimumPresent), totalN = safe(total);
  const result = { present: presentN, needed: neededN, minimumPresent: minN, total: totalN, met, reason, personsCounted, floorPersons: floor, basis: params.basis, failureAction: met ? null : params.onFailure, asOf };

  // exactly who was counted: each person counted in their own right, and each principal counted with the holder it was counted for.
  // E-mail IDs are not put in the record: each is replaced by a sha256 (like presentListHash, so it can be guessed for a small list).
  const idHash = (e: string) => sha256Hex("attendance/person/v1\n" + e);
  const countedList = [
    ...[...direct].map((e) => ({ kind: "own", person: idHash(e), heldBy: "" })),
    ...[...claimedBy].map(([pe, holder]) => ({ kind: "proxy", person: idHash(pe), heldBy: idHash(holder) })),
  ].sort((a, b) => (a.kind + a.person + a.heldBy < b.kind + b.person + b.heldBy ? -1 : 1));
  const presentList = [...modes].sort(([a], [b]) => (a < b ? -1 : 1)).map(([e, m]) => [e, m]);
  const record = {
    recordVersion: RECORD_VERSION,
    kind: "quorum",
    result,
    params: { ...params, source: params.source },
    snapshot: {
      version: snap.version, listId: snap.listId, proxyEvent: snap.proxyEvent, fingerprint: snap.fingerprint, frozenListFingerprint: snap.frozenListFingerprint,
      signature: "not checked by this library; the caller said it verified the fingerprint and signature",
    },
    working: {
      unit: params.basis === "weight" ? "weightMilli (1000 is one vote)" : "persons",
      total: totalN,
      share: params.percent,
      exactShareTimesDen: (total * num).toString(), // a string: it can be larger than a safe whole number
      shareDen: params.percent.den,
      personsRule: "people who are here (in person, or remotely when remote counts) and may vote, each person once (two people of one unit are two persons); people represented by a proxy are added only when floorProxied is count",
      rounding: "needed = ceil(total x share); strict: present must be more than the exact share, so minimumPresent = floor(total x share) + 1",
      shareMet, floor, floorMet, countedPersons: personsCounted,
      capAmount: capAmount === null ? null : safe(capAmount),
      capRounding: "the most one holder may count is rounded down to a whole unit",
      holders,
      notCounted: Object.fromEntries(Object.entries(tally).sort(([a], [b]) => (a < b ? -1 : 1))),
      presentPeople: presentList.length,
      presentListHash: sha256Hex(canonicalJson(presentList)),
      countedOwn: direct.size,
      countedProxies: claimedBy.size,
      countedHash: sha256Hex(canonicalJson(countedList)),
    },
  };
  const canonical = canonicalJson(record);
  return { ok: true, result, record: { record, canonical, hash: sha256Hex("attendance/quorum-record/v" + RECORD_VERSION + "\n" + canonical) }, report };
}
