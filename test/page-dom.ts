// Not a test file (A9). A tiny page for running the real page scripts (public/assets/ui.js, steps.js and attendance.js or attend.js) in a test, with nothing but bun.
// The scripts are loaded as text and run with a fake document, so what they draw can be read back: every node, every text, every attribute.
// `innerHTML`, `outerHTML` and `insertAdjacentHTML` THROW here, so a page that put a value in as HTML would fail loudly. `fetch` goes to the real router (src/router.ts) on the
// real migrations, with its own cookie jar like a browser, so a click on the page is a real request.
import { readFileSync } from "node:fs";
import { handle } from "../src/router";
import type { Env } from "../src/db";

export class FNode { parent: FEl | null = null; }
export class FText extends FNode { constructor(public data: string) { super(); } }
export class FEl extends FNode {
  tag = ""; attrs: Record<string, string> = {}; kids: FNode[] = []; listeners: Record<string, Array<(e: any) => unknown>> = {};
  value = ""; disabled = false; files: Array<{ name: string; text: () => Promise<string>; bytes?: Uint8Array }> | undefined; hidden = false; selected = false; open = false; checked = false;
  get className() { return this.attrs.class ?? ""; } set className(v: string) { this.attrs.class = v; }
  get classList() { const s = this; return { add: (c: string) => { if (!s.className.split(" ").includes(c)) s.className = (s.className + " " + c).trim(); }, remove: (c: string) => { s.className = s.className.split(" ").filter((x) => x && x !== c).join(" "); } }; }
  get id() { return this.attrs.id ?? ""; }
  setAttribute(k: string, v: string) { this.attrs[k] = String(v); if (k === "value") this.value = String(v); }
  getAttribute(k: string) { return k in this.attrs ? this.attrs[k]! : null; }
  hasAttribute(k: string) { return k in this.attrs; }
  addEventListener(ev: string, fn: (e: any) => unknown) { (this.listeners[ev] ??= []).push(fn); }
  append(...k: Array<FNode | string>) { for (const c of k) this.add(typeof c === "string" ? new FText(c) : c); }
  appendChild(c: FNode) { this.add(c); return c; }
  private add(c: FNode) { c.parent = this; this.kids.push(c); }
  replaceChildren(...k: Array<FNode | string>) { this.kids = []; this.append(...k); }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((x) => x !== this); }
  static focused: FEl | null = null;   // AT-4: the element that last had focus() called on it (a test says where keyboard focus went)
  focus() { FEl.focused = this; } scrollIntoView() {} showModal() {} close() {}
  set textContent(t: string) { this.kids = [new FText(String(t))]; }
  get textContent(): string { return textOf(this); }
  set innerHTML(_v: string) { throw new Error("innerHTML was set: a page must put values in as text"); }
  set outerHTML(_v: string) { throw new Error("outerHTML was set: a page must put values in as text"); }
  insertAdjacentHTML() { throw new Error("insertAdjacentHTML was used: a page must put values in as text"); }
  closest() { return null; }
}
const ORIGINAL_APPEND = FEl.prototype.append;   // ui.js wraps append (it flattens arrays); every page of a test file starts from the plain one
export const textOf = (n: FNode | null | undefined): string => (!n ? "" : n instanceof FText ? n.data : (n as FEl).kids.map(textOf).join(""));
export const all = (n: FNode, f: (x: FEl) => boolean = () => true, out: FEl[] = []): FEl[] => { if (n instanceof FEl) { if (f(n)) out.push(n); n.kids.forEach((k) => all(k, f, out)); } return out; };
export const byText = (n: FNode, tag: string, text: string) => all(n, (x) => x.tag === tag && x.textContent.replace(/\s+/g, " ").trim() === text);

const asset = (f: string) => readFileSync("public/assets/" + f, "utf8");
export interface Page {
  root: FEl; app: FEl; who: FEl; status: FEl; win: any; body: FEl; clicked: string[];
  text: () => string; find: (f: (x: FEl) => boolean) => FEl[]; button: (label: string) => FEl; byId: (id: string) => FEl;
  setVisible: (v: boolean) => void; click: (el: FEl) => Promise<void>; submit: (el: FEl) => Promise<void>; type: (el: FEl, v: string) => void; settle: () => Promise<void>;
  toasts: string[]; requests: Array<{ method: string; path: string; headers: Record<string, string>; body: string | undefined; cache?: string | undefined }>;
}

export interface PageOpts { script: "attendance.js" | "attend.js"; env: Env; now: () => number; path?: string; https?: boolean; hash?: string; ip?: string; after?: (r: { method: string; path: string; body: string | undefined }) => Promise<void> | void }

/** The 20-second poll timer of a page goes through here. A test that wants to count or fire the timers of ITS pages sets `on`; a page it does not own gets `undefined` back and uses the real timer.
 *  Why not patch the global setTimeout: `bun test ./test` runs every file in one process, so a page left open by an earlier file (its real 20-second timer, or a read that ends late) would set a timer
 *  through the patched global too, and be counted as a timer of the test that is running. Timers are therefore the page's own (parameters of its script), never the global ones. */
export const timerHook: { on: null | { set(p: Page, f: () => unknown): number | undefined; clear(p: Page, id: unknown): boolean } } = { on: null };

/** Load the real scripts on the fake page. Requests go to the real router with `env`; `now()` is the clock of the test. */
export function openPage(o: PageOpts): Page {
  const document: any = {};
  const mk = (tag: string) => Object.assign(new FEl(), { tag });
  const body = mk("body"), app = Object.assign(mk("main"), { attrs: { id: "app" } }), who = Object.assign(mk("div"), { attrs: { id: "who" } }), head = mk("head");
  const status = Object.assign(mk("div"), { attrs: { id: "status", role: "status", class: "sr" } });
  body.append(who, status, app);
  document.createElement = (t: string) => { const e = mk(t); if (t === "select") Object.defineProperty(e, "value", { get() { const sel = e.kids.find((k) => k instanceof FEl && k.selected) ?? e.kids[0]; return sel instanceof FEl ? sel.value || sel.textContent : ""; }, set(v: string) { for (const k of e.kids) if (k instanceof FEl) k.selected = (k.value || k.textContent) === v; }, configurable: true }); return e; };
  document.createTextNode = (t: string) => new FText(t);
  document.getElementById = (id: string) => all(body, (x) => x.attrs.id === id)[0] ?? null;
  document.body = body; document.head = head;
  // 0.19.0: the tab's visibility, so a test can hide the page and show it again (the page listens once for "visibilitychange")
  const vis: Array<() => unknown> = []; document.visibilityState = "visible";
  document.addEventListener = (ev: string, fn: () => unknown) => { if (ev === "visibilitychange") vis.push(fn); };
  const jar = new Map<string, string>(); const requests: Page["requests"] = []; const toasts: string[] = [];
  const https = o.https ?? false;
  const fetchStub = async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string; cache?: string } = {}) => {
    const headers: Record<string, string> = { "cf-connecting-ip": o.ip ?? "10.9.9.9", ...(init.headers ?? {}) };
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    requests.push({ method: (init.method ?? "GET").toUpperCase(), path: url, headers: { ...(init.headers ?? {}) }, body: init.body, cache: init.cache });
    const res = await handle(new Request((https ? "https://t.local" : "http://t.local") + url, { method: init.method ?? "GET", headers, ...(init.body === undefined ? {} : { body: init.body }) }), o.env, o.now());
    if (o.after) await o.after({ method: (init.method ?? "GET").toUpperCase(), path: url, body: init.body });   // a test can hold an answer back (the server has already done its work)
    const sc = res.headers.get("set-cookie"); const m = sc ? /^(att|attm)=([0-9a-f]*);/.exec(sc) : null; if (m) { if (m[2]) jar.set(m[1]!, m[2]); else jar.delete(m[1]!); }
    return res;
  };
  const win: any = {};
  const location = { pathname: o.path ?? "/attendance/", hash: o.hash ?? "", hostname: "t.local", origin: "http://t.local" };
  const pageSetTimeout = (f: () => unknown, ms?: number, ...a: unknown[]) => { if (ms === 20000 && timerHook.on) { const i = timerHook.on.set(p, f); if (i !== undefined) return i; } return (globalThis.setTimeout as any)(f, ms, ...a); };
  const pageClearTimeout = (i: unknown) => { if (typeof i === "number" && timerHook.on?.clear(p, i)) return; (globalThis.clearTimeout as any)(i); };
  const run = (f: string) => new Function("window", "document", "Element", "Node", "location", "fetch", "matchMedia", "localStorage", "setTimeout", "clearTimeout", asset(f))(win, document, FEl, FNode, location, fetchStub, () => ({ matches: true }), undefined, pageSetTimeout, pageClearTimeout);
  FEl.prototype.append = ORIGINAL_APPEND;
  run("ui.js"); run("steps.js");
  win.VL.toast = (m: string) => { toasts.push(m); };
  win.VL.confirm = async () => true;
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 4)); };
  const p: Page = {
    setVisible: (v) => { document.visibilityState = v ? "visible" : "hidden"; for (const f of vis) f(); },
    root: body, app, who, status, win, body, clicked: [], toasts, requests, settle,
    text: () => textOf(app) + " " + textOf(who),
    find: (f) => all(body, f),
    byId: (id) => { const e = all(body, (x) => x.attrs.id === id)[0]; if (!e) throw new Error("no element with id " + id); return e; },
    button: (label) => { const b = all(body, (x) => (x.tag === "button" || x.tag === "a") && x.textContent.replace(/\s+/g, " ").trim() === label); if (!b.length) throw new Error("no button " + label + "; the page has: " + all(body, (x) => x.tag === "button").map((x) => x.textContent.trim()).join(" | ")); return b[0]!; },
    click: async (e) => { for (const f of e.listeners.click ?? []) await f({ preventDefault() {} }); await settle(); },
    submit: async (e) => { for (const f of e.listeners.submit ?? []) await f({ preventDefault() {} }); await settle(); },
    type: (e, v) => { e.value = v; for (const f of e.listeners.input ?? []) f({}); },
  };
  (document as any).__page = p;
  run(o.script);
  return p;
}
