// Not a test file (A9). The tiny fake page the source's page tests use (attendance-round5/6/7): the scripts run with a stand-in for the shared helpers (window.VL), so a test
// can read what a page drew and say what the server answered. The ported tests keep their text; this file is the one place the fake page lives.
// (test/page-dom.ts is the other kind: the REAL helpers on a fake document, with the real router behind `fetch`.)
import { readFileSync } from "node:fs";

export const read = (p: string) => readFileSync(p, "utf8");
/** The page texts round 7 added (the pages are checked against these exact words). */
export const LIMITED_LINE = "Limited view: names and e-mail IDs are partly hidden, here and in the downloaded sheet. Only the Organizer sees them in full.";
export const FULL_LINE = "Full view: names and e-mail IDs are shown in full, here and in the downloaded sheet.";
export const MANY_FLATS_LINE = "This e-mail ID is on more than one flat. It counts as one person, so it can mark one person present in each session. To mark someone else, please ask the Organizer or a co-organizer.";
export const LOAD_FAILED = "This page could not be opened just now. Nothing was changed. Please try again.";
export const TRY_AGAIN = "Try again";

/** Run a page script on a tiny fake page. `api` answers every call the page makes. */
export function runPage(file: string, api: (m: string, p: string, b?: any) => Promise<any>, path = "/attend/abc") {
  const errs: string[] = []; const calls: string[] = [];
  const el = (tag: string, attrs: any = {}, ...kids: any[]) => ({ tag, attrs: attrs || {}, kids: kids.flat(9), addEventListener() {}, append(...k: any[]) { (this as any).kids.push(...k.flat(9)); } });
  const root: any = { kids: [] as any[], replaceChildren(...k: any[]) { this.kids = k.flat(9); } };
  const who: any = { kids: [] as any[], replaceChildren(...k: any[]) { this.kids = k.flat(9); } };
  const VL: any = {
    el, api: (m: string, p: string, b?: any) => { calls.push(m + " " + p); return api(m, p, b); }, toast() {}, fail: (e: any) => errs.push(e.message || String(e)), busy: async (_b: any, fn: () => Promise<void>) => fn(), captcha: () => ({ node: null, token: () => "t", reset() {} }),
    err: () => ({ clear() {}, show: (m: string) => errs.push(m) }), localTime: (s: any) => String(s), stepbar: () => null, plural: (n: number, a: string) => n + " " + a, copy() {}, focusStep() {}, fill() {}, table: (_h: any, rows: any) => el("table", {}, rows),
    confirm: async () => true,
    stepcards: (steps: any[]) => steps.map((st) => [st.title, st.state === "locked" ? st.lockedNote : typeof st.body === "function" ? st.body() : st.body]),
  };
  new Function("window", "document", "location", "fetch", read(file))({ VL }, { getElementById: (id: string) => (id === "app" ? root : who) }, { pathname: path, hash: "" }, () => { throw new Error("no fetch"); });
  const text = (n: any): string => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join(" ") : [...(n.kids || [])].map(text).join(" "));
  const find = (n: any, f: (x: any) => boolean, out: any[] = []): any[] => { if (n && typeof n === "object") { if (f(n)) out.push(n); (n.kids || []).forEach((k: any) => find(k, f, out)); } return out; };
  return { errs, calls, root, who, text: () => text(root.kids), find: (f: (x: any) => boolean) => find({ kids: root.kids }, f) };
}
export const tick = () => new Promise((r) => setTimeout(r, 5));
export const httpErr = (status: number, message = "Something went wrong.", code?: string) => Object.assign(new Error(message), { status, code });
export const retryButtons = (pg: ReturnType<typeof runPage>) => pg.find((n) => n.tag === "button" && n.kids.join("") === TRY_AGAIN);
