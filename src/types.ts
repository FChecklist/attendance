// Types for the AT-2 quorum service. No law, number or default lives here: every parameter comes from the caller.

/** An exact fraction num/den with whole numbers (den > 0). Never a float. */
export interface Fraction { num: number; den: number }

export type Basis = "weight" | "persons";
export type Attempt = "first" | "repeat";
export type FailureAction = "adjourn" | "same_day_next_week" | "proceed" | "dissolve_if_requisitioned";
export const FAILURE_ACTIONS: readonly FailureAction[] = ["adjourn", "same_day_next_week", "proceed", "dissolve_if_requisitioned"];

/** Where the parameters came from. A rule pack gives text; this library never reads numbers out of that text. */
export type ParamSource =
  | { kind: "organizer"; label?: string }
  | { kind: "rule_pack"; packId: string; text: string; confirm: string | null; confirmedByOrganizer: boolean };

export interface QuorumParams {
  /** "first" meeting or the "repeat" (adjourned) meeting; the caller says which. */
  attempt: Attempt;
  /** "weight": add weightMilli, each unit once (1000 = one vote). "persons": count people who may vote. */
  basis: Basis;
  /** Share of the total that must be present, as an exact fraction (0 is allowed: "no quorum needed"). */
  percent: Fraction;
  /** true: present must be MORE than the share; false: at least the share (rounded up). */
  strict: boolean;
  /** "none", or the most one holder (own plus proxies) may count, as a share of the total. Rounded down. */
  cap: "none" | { share: Fraction };
  proxies: "count" | "ignore";
  remote: "count" | "ignore";
  /** "none", or the least number of counted persons even when the share is met. */
  floorPersons: "none" | { persons: number };
  /**
   * Do people represented by a proxy count as persons for the least number of persons? Required when floorPersons is set and proxies are
   * counted; otherwise null (not used). People who are here themselves always count, and two people of one unit are two persons.
   */
  floorProxied: "count" | "ignore" | null;
  /** What to hand back when quorum is not met. Returned as data, never carried out. */
  onFailure: FailureAction;
  source: ParamSource;
}

export interface PresentPerson {
  emailId: string;
  mode: "in_person" | "remote";
  /**
   * The principals this person confirmed they are checking in for (their proxies). Only principals the voter list shows as this person's
   * proxies may be named: naming any other is refused, never counted. An empty list means none was confirmed. When proxies are counted and
   * this person holds proxies on the voter list, the list is required: without it computeQuorum returns a question (it never guesses that
   * every proxy shown was confirmed). `presentFromRows` always gives it.
   */
  proxiesConfirmed?: readonly string[];
}

export interface QuorumInput {
  snapshot: { data: unknown; /** you must set this to true only after YOU verified the signature, see README */ verifiedByCaller: boolean };
  present: readonly PresentPerson[];
  params: Partial<Record<keyof QuorumParams, unknown>>;
  /** Required whenever proxies are counted from a version 2 snapshot: the meeting or election the proxies were made for. Missing is a question; a mismatch is refused. */
  expectedProxyEvent?: string;
}

export interface Question { field: string; ask: string }
export interface Problem { field: string; message: string }

export type ReasonCode =
  | "not_on_snapshot" | "may_not_attend" | "no_vote" | "remote_not_counted" | "listed_twice" | "same_unit_counted_once"
  | "proxy_ignored_by_rule" | "proxy_holder_not_counted" | "principal_present" | "principal_unit_already_counted"
  | "principal_cannot_vote" | "proxy_not_confirmed" | "principal_not_on_snapshot" | "proxy_listed_twice" | "proxy_to_self" | "capped";

export interface ReportLine { code: ReasonCode; who: string | null; message: string }

export interface QuorumResult {
  present: number;
  needed: number;
  /** the least `present` that meets the rule (differs from `needed` only when strict and the share is exact) */
  minimumPresent: number;
  total: number;
  met: boolean;
  /** null when met; otherwise why not: the share, the least number of persons, or both */
  reason: null | "share" | "floor" | "share_and_floor";
  /** people present whose attendance counts, for the least number of persons (see floorProxied) */
  personsCounted: number;
  /** the least number of persons asked for, or null */
  floorPersons: number | null;
  basis: Basis;
  /** null when quorum is met; otherwise the caller's own onFailure value, returned as data */
  failureAction: FailureAction | null;
  asOf: string;
}

export interface QuorumRecord { record: unknown; canonical: string; hash: string }

export type QuorumOutcome =
  | { ok: true; result: QuorumResult; record: QuorumRecord; report: ReportLine[] }
  | { ok: false; kind: "question"; questions: Question[] }
  | { ok: false; kind: "refused"; problems: Problem[] };
