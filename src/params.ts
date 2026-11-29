// Turns what the caller passed into typed parameters. A missing value is a plain question; a wrong one is a refusal. Nothing is ever defaulted.
import { FAILURE_ACTIONS, type Fraction, type Problem, type QuorumParams, type Question } from "./types";

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const missing = (x: unknown) => x === undefined || x === null;
const posInt = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;

function fraction(x: unknown): Fraction | null {
  if (!isObj(x) || !posInt(x.num) || !posInt(x.den) || x.den < 1 || x.num > x.den) return null;
  return { num: x.num, den: x.den };
}

const KNOWN = ["attempt", "basis", "percent", "strict", "cap", "proxies", "remote", "floorPersons", "floorProxied", "onFailure", "source"];

export function readParams(p: Record<string, unknown>): { ok: true; params: QuorumParams } | { ok: false; questions: Question[]; problems: Problem[] } {
  const questions: Question[] = [];
  const problems: Problem[] = [];
  const ask = (field: string, q: string) => questions.push({ field, ask: q });
  const wrong = (field: string, m: string) => problems.push({ field, message: m });
  const oneOf = <T extends string>(field: string, allowed: readonly T[], q: string, w: string): T | undefined => {
    const x = p[field];
    if (missing(x)) { ask(field, q); return undefined; }
    if (typeof x === "string" && (allowed as readonly string[]).includes(x)) return x as T;
    wrong(field, w); return undefined;
  };
  const bool = (field: string, q: string, w: string): boolean | undefined => {
    const x = p[field];
    if (missing(x)) { ask(field, q); return undefined; }
    if (typeof x === "boolean") return x;
    wrong(field, w); return undefined;
  };

  const attempt = oneOf("attempt", ["first", "repeat"] as const, "Is this the first meeting, or a repeat (adjourned) meeting?", "Please say \"first\" or \"repeat\" for the attempt.");
  const basis = oneOf("basis", ["weight", "persons"] as const, "Is quorum counted by weight (such as votes or share value), or by number of persons? Please take this from your rules.", "Please say \"weight\" or \"persons\" for the basis.");
  let percent: Fraction | undefined;
  if (missing(p.percent)) ask("percent", "What share of the total must be present? Please give it as a fraction from your rules (a top number and a bottom number).");
  else { const f = fraction(p.percent); if (f) percent = f; else wrong("percent", "The share must be a fraction of whole numbers, with a bottom number of 1 or more and not more than 1 in total. Please enter it again."); }
  const strict = bool("strict", "Must the number present be MORE than that share (yes), or is reaching it enough (no)?", "Strict must be true or false.");
  let cap: QuorumParams["cap"] | undefined;
  if (missing(p.cap)) ask("cap", "Is there a limit on how much one holder (their own share plus any proxies) may count towards quorum? Say \"none\" if there is not, or give the limit as a share of the total.");
  else if (p.cap === "none") cap = "none";
  else {
    const f = isObj(p.cap) ? fraction(p.cap.share) : null;
    if (f && f.num > 0) cap = { share: f };
    else wrong("cap", "The limit must be \"none\", or a share of the total as a fraction above zero.");
  }
  const proxies = oneOf("proxies", ["count", "ignore"] as const, "Do proxies count towards quorum under your rules?", "Please say \"count\" or \"ignore\" for proxies.");
  const remote = oneOf("remote", ["count", "ignore"] as const, "Do people attending remotely count towards quorum under your rules?", "Please say \"count\" or \"ignore\" for remote attendance.");
  let floorPersons: QuorumParams["floorPersons"] | undefined;
  if (missing(p.floorPersons)) ask("floorPersons", "Is there a least number of people who must be present, whatever the share? Say \"none\" if there is not.");
  else if (p.floorPersons === "none") floorPersons = "none";
  else if (isObj(p.floorPersons) && posInt(p.floorPersons.persons) && p.floorPersons.persons >= 1) floorPersons = { persons: p.floorPersons.persons };
  else wrong("floorPersons", "The least number of people must be \"none\" or a whole number of 1 or more.");
  // Do people represented by a proxy count as persons for the floor? Needed only when there is a floor and proxies are counted.
  let floorProxied: QuorumParams["floorProxied"] = null;
  if (!missing(p.floorProxied) || (floorPersons !== undefined && floorPersons !== "none" && proxies === "count")) {
    const fp = oneOf("floorProxied", ["count", "ignore"] as const, "For the least number of people present: do people represented by a proxy count as present people (count), or only people who are here themselves (ignore)? Please take this from your rules.", "Please say \"count\" or \"ignore\" for floorProxied.");
    if (fp) floorProxied = fp;
  }
  for (const k of Object.keys(p)) if (!KNOWN.includes(k)) wrong(k, `We do not know the value "${k}", so we have not used these values. Please check the spelling.`);
  const onFailure = oneOf("onFailure", FAILURE_ACTIONS, "If quorum is not met, what do your rules say happens next? (adjourn, same_day_next_week, proceed, or dissolve_if_requisitioned)", "Please choose one of: adjourn, same_day_next_week, proceed, dissolve_if_requisitioned.");

  let source: QuorumParams["source"] | undefined;
  const s = p.source;
  if (missing(s)) ask("source", "Where did these values come from: did you enter them yourself, or are they from a rule pack?");
  else if (isObj(s) && s.kind === "organizer") source = typeof s.label === "string" ? { kind: "organizer", label: s.label } : { kind: "organizer" };
  else if (isObj(s) && s.kind === "rule_pack" && typeof s.packId === "string" && typeof s.text === "string" && (s.confirm === null || typeof s.confirm === "string")) {
    if (s.confirmedByOrganizer !== true) ask("source", "These values were typed from a rule pack that asks to be checked first. Please read the pack's wording against your own rules, and tell us once you have confirmed it.");
    else source = { kind: "rule_pack", packId: s.packId, text: s.text, confirm: s.confirm, confirmedByOrganizer: true };
  } else wrong("source", "The source must say the values were entered by the Organizer, or name the rule pack with its text.");

  if (questions.length || problems.length) return { ok: false, questions, problems };
  return { ok: true, params: { attempt: attempt!, basis: basis!, percent: percent!, strict: strict!, cap: cap!, proxies: proxies!, remote: remote!, floorPersons: floorPersons!, floorProxied, onFailure: onFailure!, source: source! } };
}
