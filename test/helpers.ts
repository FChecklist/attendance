// Test helpers. All addresses are @example.com. All parameter values below are TEST INPUTS, not law.
import { computeQuorum, type QuorumInput, type QuorumOutcome } from "../src/index";

export interface P { n: string; unit?: string; w?: number; canVote?: boolean; canAttend?: boolean; proxies?: string[] }
export const em = (n: string) => `${n}@example.com`;
const HEX = "a".repeat(64);

/** A well-formed snapshot (signature fields are placeholders: this library does not check them). */
export function snap(people: P[], opts: { version?: 1 | 2; proxyEvent?: string; tweak?: (s: Record<string, unknown>) => void } = {}): Record<string, unknown> {
  const version = opts.version ?? 2;
  const rows = people.map((p) => {
    const canVote = p.canVote ?? true;
    const row: Record<string, unknown> = {
      emailId: em(p.n), unit: p.unit ?? "U-" + p.n, capacity: "member", canVote, canAttend: p.canAttend ?? true,
      weightMilli: canVote ? (p.w ?? 1000) : 0, weightBasis: null, arrears: null, proxyFor: null,
    };
    if (version === 2 && p.proxies && p.proxies.length) { const l = p.proxies.map(em).sort(); row.proxyFor = l[0]; row.proxiesFor = l; }
    return row;
  });
  const s: Record<string, unknown> = {
    snapshotVersion: version, asOf: "2026-03-01", listId: "list-1", event: { name: "Test meeting", type: "meeting" },
    frozenList: { id: "f1", seq: 1, fingerprint: HEX, cutoffAt: 0, auditSeq: 1 },
    rules: { weightMode: "unequal", duesEnabled: false, duesCutoff: null, duesDatesKept: false },
    issuedAt: 0, people: rows,
    counts: { people: rows.length, canVote: rows.filter((r) => r.canVote).length, canAttend: rows.filter((r) => r.canAttend).length, inArrears: 0 },
    snapshotFingerprint: HEX, signature: { algorithm: "Ed25519", publicKey: "test-key", sig: "test-sig" },
  };
  if (version === 2) s.proxyEvent = opts.proxyEvent ?? "ev-1";
  opts.tweak?.(s);
  return s;
}

/** Complete parameters; every value is a TEST INPUT. */
export const params = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  attempt: "first", basis: "weight", percent: { num: 3, den: 10 }, strict: false, cap: "none", proxies: "ignore", remote: "count",
  floorPersons: "none", onFailure: "adjourn", source: { kind: "organizer", label: "TEST INPUT, not law" }, ...over,
});

export const here = (...names: string[]) => names.map((n) => ({ emailId: em(n), mode: "in_person" as const }));
export const remote = (...names: string[]) => names.map((n) => ({ emailId: em(n), mode: "remote" as const }));

/** Old AT-2 style: a present entry with no list is read as "this holder confirmed every proxy the list shows" (the test says so on purpose). */
export function confirmAll(people: P[], present: QuorumInput["present"]): QuorumInput["present"] {
  return present.map((p) => p.proxiesConfirmed !== undefined ? p : { ...p, proxiesConfirmed: (people.find((x) => em(x.n) === p.emailId)?.proxies ?? []).map(em) });
}
export function run(people: P[], present: QuorumInput["present"], over: Record<string, unknown> = {}, snapOpts: Parameters<typeof snap>[1] = {}): QuorumOutcome {
  return computeQuorum({ snapshot: { data: snap(people, snapOpts), verifiedByCaller: true }, present: confirmAll(people, present), params: params(over), expectedProxyEvent: snapOpts.proxyEvent ?? "ev-1" });
}
export function ok(o: QuorumOutcome) {
  if (!o.ok) throw new Error("expected a result, got " + JSON.stringify(o));
  return o;
}
export const flats = (n: number, w = (i: number) => 1000): P[] => Array.from({ length: n }, (_, i) => ({ n: "f" + (i + 1), w: w(i) }));
export const names = (n: number): string[] => Array.from({ length: n }, (_, i) => "f" + (i + 1));
