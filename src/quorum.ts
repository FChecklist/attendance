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
  if (!Array.isArray(input?.present)) problems.push({ field: "present", message: "We did not get the list of people who are present." });
  else input.present.forEach((p, i) => {
    const e = normaliseEmail(p?.emailId);
    if (!e) { problems.push({ field: `present[${i}].emailId`, message: "One of the people you listed as present has an e-mail ID that does not look like an address." }); return; }
    if (p.mode !== "in_person" && p.mode !== "remote") { problems.push({ field: `present[${i}].mode`, message: "Please say whether each person is here \"in_person\" or \"remote\"." }); return; }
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
  if (input.expectedProxyEvent !== undefined && snap.proxyEvent !== input.expectedProxyEvent) {
    return refused([{ field: "snapshot.proxyEvent", message: "This voter list was made for a different meeting or election than the one you named, so we have not used it." }]);
  }

  const byEmail = new Map<string, SnapPerson>(snap.people.map((p) => [p.emailId, p]));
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

  // ---- who counts in their own right ----
  const direct = new Set<string>();
  for (const e of [...modes.keys()].sort()) {
    const p = byEmail.get(e);
    const mode = modes.get(e)!;
    if (!p) { note("not_on_snapshot", e, `We did not count ${e}: they are not on the voter list you gave us.`); continue; }
    if (!p.canAttend) { note("may_not_attend", e, `We did not count ${e}: the voter list says they may not attend.`); continue; }
    if (!p.canVote) { note("no_vote", e, `We did not count ${e}: they may attend but have no vote.`); continue; }
    if (mode === "remote" && params.remote === "ignore") { note("remote_not_counted", e, `We did not count ${e}: they joined remotely, and your rules do not count remote attendance.`); continue; }
    direct.add(e);
  }
  for (const e of listedTwice) note("listed_twice", e, `${e} was listed more than once, so we counted them once.`);

  // ---- weights counted, with the holder they are counted for ----
  const mine = new Map<string, { own: number; proxies: number }>();
  const unitOwner = new Map<string, string>();
  const countedPeople = new Set<string>(); // persons whose own or proxied weight was added
  for (const e of direct) {
    const p = byEmail.get(e)!;
    if (params.basis === "persons") { mine.set(e, { own: 1, proxies: 0 }); countedPeople.add(e); continue; }
    if (unitOwner.has(p.unit)) { mine.set(e, { own: 0, proxies: 0 }); note("same_unit_counted_once", e, `${e} shares a unit with someone already counted, so the unit's weight was counted once.`); continue; }
    unitOwner.set(p.unit, e);
    mine.set(e, { own: p.weightMilli, proxies: 0 }); countedPeople.add(e);
  }

  // ---- proxies ----
  const claimed = new Set<string>();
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
      const m = mine.get(holder)!;
      if (params.basis === "weight") {
        if (unitOwner.has(pp.unit)) { note("principal_unit_already_counted", pe, `We did not count the proxy ${holder} holds for ${pe}: their unit was already counted.`); continue; }
        unitOwner.set(pp.unit, holder);
        m.proxies += pp.weightMilli;
      } else m.proxies += 1;
      claimed.add(pe); countedPeople.add(pe);
    }
  }
  // holders on the list who were present but not counted, and who hold proxies
  for (const e of modes.keys()) {
    const p = byEmail.get(e);
    if (p && !direct.has(e) && p.proxiesFor.length > 0 && params.proxies === "count") note("proxy_holder_not_counted", e, `${e} holds ${p.proxiesFor.length} proxy(ies), but they are not counted as present, so their proxies were not counted either.`);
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
    const sum = BigInt(m.own + m.proxies);
    const counted = capAmount !== null && sum > capAmount ? capAmount : sum;
    if (counted < sum) note("capped", holder, `${holder} (with their proxies) was limited to the most one holder may count under your rules.`);
    present += counted;
    if (sum > 0n) holders.push({ own: m.own, proxies: m.proxies, counted: safe(counted) });
  }
  holders.sort((a, b) => b.counted - a.counted || b.own - a.own || b.proxies - a.proxies);

  // ---- the rule ----
  const num = BigInt(params.percent.num), den = BigInt(params.percent.den);
  const needed = ceilShare(total, num, den);
  const minimumPresent = params.strict ? (total * num) / den + 1n : needed;
  const shareMet = meetsShare(present, total, num, den, params.strict);
  const floor = params.floorPersons === "none" ? null : params.floorPersons.persons;
  const floorMet = floor === null ? true : countedPeople.size >= floor;
  const met = shareMet && floorMet;

  const asOf = snap.asOf;
  const presentN = safe(present), neededN = safe(needed), minN = safe(minimumPresent), totalN = safe(total);
  const result = { present: presentN, needed: neededN, minimumPresent: minN, total: totalN, met, basis: params.basis, failureAction: met ? null : params.onFailure, asOf };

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
      exactShareTimesDen: safe(total * num),
      shareDen: params.percent.den,
      rounding: "needed = ceil(total x share); strict: present must be more than the exact share, so minimumPresent = floor(total x share) + 1",
      shareMet, floor, floorMet, countedPersons: countedPeople.size,
      capAmount: capAmount === null ? null : safe(capAmount),
      capRounding: "the most one holder may count is rounded down to a whole unit",
      holders,
      notCounted: Object.fromEntries(Object.entries(tally).sort(([a], [b]) => (a < b ? -1 : 1))),
      presentPeople: presentList.length,
      presentListHash: sha256Hex(canonicalJson(presentList)),
    },
  };
  const canonical = canonicalJson(record);
  return { ok: true, result, record: { record, canonical, hash: sha256Hex("attendance/quorum-record/v" + RECORD_VERSION + "\n" + canonical) }, report };
}
