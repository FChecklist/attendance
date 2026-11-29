// New in A10 (no source test): the language switch (public/assets/i18n.js) run on a small fake page together with the real Hindi file.
// What it pins: a translation goes into a TEXT NODE (or an attribute) and nowhere else, so a translated line (or a Hindi file with markup in it) can never become HTML; a line with no Hindi stays the
// English the page wrote, never a key, `undefined` or the word of an object's own property; the choice is the person's own (it is kept in this browser only); and the switch can be turned back to English.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

// ---- a tiny page: just what i18n.js uses
class TextN { nodeType = 3; parentElement: ElN | null = null; constructor(public data: string) {} }
class ElN {
  nodeType = 1; parentElement: ElN | null = null; kids: Array<ElN | TextN> = []; attrs: Record<string, string> = {}; created = true;
  constructor(public tagName: string) {}
  append(...k: Array<ElN | TextN | string>) { for (const c of k) { const n = typeof c === "string" ? new TextN(c) : c; n.parentElement = this; this.kids.push(n); } }
  hasAttribute(a: string) { return a in this.attrs; } getAttribute(a: string) { return this.attrs[a] ?? null; } setAttribute(a: string, v: string) { this.attrs[a] = String(v); }
  closest(sel: string): ElN | null {   // only the selector i18n.js asks for: script, style, [translate='no'], [data-i18n='off']
    for (let n: ElN | null = this; n; n = n.parentElement) if (/^(script|style)$/i.test(n.tagName) || n.attrs.translate === "no" || n.attrs["data-i18n"] === "off") return n;
    return null;
  }
  set innerHTML(_v: string) { throw new Error("innerHTML was set"); } set outerHTML(_v: string) { throw new Error("outerHTML was set"); } insertAdjacentHTML() { throw new Error("insertAdjacentHTML was used"); }
  get value() { return this.attrs.value ?? ""; } set value(v: string) { this.attrs.value = v; }
}
function open(hiSrc: string | null, extra?: (win: any) => void, pref = "hi") {
  const body = new ElN("body"), top = new ElN("div"); top.attrs.class = "top-in";
  const html: any = { lang: "" }; const store = new Map<string, string>(); if (pref) store.set("vl-lang", pref);
  const doc: any = {
    body, documentElement: html, readyState: "loading", listeners: [] as Array<() => void>, createdElements: 0,
    addEventListener(_e: string, fn: () => void) { this.listeners.push(fn); },
    querySelector: (s: string) => (s === ".top-in" ? top : null),
    getElementById(id: string) { const find = (n: ElN): ElN | null => (n.attrs.id === id ? n : (n.kids.map((k) => (k instanceof ElN ? find(k) : null)).find(Boolean) ?? null)); return find(top) ?? find(body); },
    createTreeWalker(root: ElN | TextN) {
      const order: Array<ElN | TextN> = []; const walk = (n: ElN | TextN) => { order.push(n); if (n instanceof ElN) n.kids.forEach(walk); }; walk(root);
      let i = 0; return { get currentNode() { return order[i]; }, nextNode: () => (++i < order.length ? order[i] : null) };
    },
  };
  const observers: Array<{ cb: () => void }> = [];
  const MutationObserver = class { constructor(public cb: () => void) { observers.push(this); } observe() {} disconnect() {} };
  const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const win: any = { VL: { el: (tag: string, attrs: any = {}, ...kids: any[]) => { doc.createdElements++; const e = new ElN(tag); for (const [k, v] of Object.entries(attrs)) if (k !== "on") e.attrs[k] = String(v); e.append(...kids.flat(9).filter((x) => x != null)); if (attrs.on) (e as any).on = attrs.on; return e; } } };
  new Function("window", "document", "localStorage", "MutationObserver", "NodeFilter", read("public/assets/i18n.js"))(win, doc, ls, MutationObserver, { SHOW_TEXT: 4, SHOW_ELEMENT: 1 });
  if (hiSrc !== null) new Function("window", hiSrc)(win);   // the language file is a deferred script that runs after i18n.js, as on the pages
  extra?.(win);
  doc.readyState = "interactive"; doc.listeners.forEach((f: () => void) => f());   // DOMContentLoaded: now the switch starts
  top.append(); body.append(top);
  return { win, doc, body, top, store, html, tick: () => observers.forEach((o) => o.cb()), ls };
}
const hiSrc = read("public/assets/lang/hi.js");
const para = (...k: Array<ElN | TextN | string>) => { const p = new ElN("p"); p.append(...k); return p; };

describe("the language switch with the Hindi file", () => {
  test("a known English line becomes Hindi in the SAME text node, nothing is added to the page, and the other text is left alone", () => {
    const t1 = new TextN("Cancel"), t2 = new TextN("  Try again  "), t3 = new TextN("Rahul Sample"), p = para(t1, t2, t3);
    const page = open(hiSrc); page.body.append(p);
    const boxParts = page.doc.createdElements; expect(boxParts).toBe(5);   // the language box only: label, caption, select and its two options
    page.tick();
    expect(t1.data).toBe("रद्द करें"); expect(t2.data).toBe("  फिर कोशिश कीजिए  ");   // the space round it is kept
    expect(t3.data).toBe("Rahul Sample");               // a name is not a key
    expect(p.kids).toEqual([t1, t2, t3]);                // the same nodes, in the same order, no element added
    expect(page.html.lang).toBe("hi-IN");
    expect(page.doc.createdElements).toBe(boxParts);   // translating made no element
  });

  test("a pattern turns a number into Hindi, and a part with no Hindi inside it stays English (never a raw key)", () => {
    const a = new TextN("3 of 10 present."), b = new TextN("Row 4: A reason nobody has written in Hindi."), c = new TextN("Change: Step 1. Sign in");
    const page = open(hiSrc); page.body.append(para(a, b, c)); page.tick();
    expect(a.data).toBe("10 में से 3 उपस्थित।");
    expect(b.data).toBe("पंक्ति 4: A reason nobody has written in Hindi.");
    expect(c.data).toBe("बदलें: चरण 1. साइन इन");
  });

  test("a line with no Hindi stays exactly as the page wrote it; the words of an object's own properties are not keys", () => {
    const words = ["This line is new and has no Hindi yet.", "Pressing Mark present records the entry in the signed log.", "constructor", "toString", "__proto__", "hasOwnProperty", "valueOf", "words", "patterns", "name", "tag"];
    const nodes = words.map((w) => new TextN(w)); const page = open(hiSrc); page.body.append(para(...nodes)); page.tick();
    expect(nodes.map((n) => n.data)).toEqual(words);
  });

  test("a translation is put in as text: even a Hindi file with markup in it cannot make an element, and an attribute gets the text as text", () => {
    const evil = '<img src=x onerror=alert(1)><b>bold</b> & "quoted"';
    const src = `(window.VL_LANGS = window.VL_LANGS || {}).xx = { name: "Test", tag: "xx", words: { "Hello": ${JSON.stringify(evil)}, "Name": ${JSON.stringify(evil)} }, patterns: [[/^Count (\\d+)$/, (n) => ${JSON.stringify(evil)} + n]] };`;
    const t = new TextN("Hello"), t2 = new TextN("Count 5"), input = new ElN("input"); input.attrs.placeholder = "Name"; input.attrs["aria-label"] = "Hello"; input.attrs.title = "Not translated";
    const p = para(t, t2, input); const page = open(src, undefined, "xx"); page.body.append(p); page.tick();
    expect(t.data).toBe(evil); expect(t2.data).toBe(evil + "5");
    expect(input.attrs.placeholder).toBe(evil); expect(input.attrs["aria-label"]).toBe(evil); expect(input.attrs.title).toBe("Not translated");
    expect(p.kids.map((k) => (k as any).tagName ?? "#text")).toEqual(["#text", "#text", "input"]);   // still two text nodes and the input: nothing was parsed
    expect(page.doc.createdElements).toBe(5);   // the language box only (label, caption, select and its two options), nothing made from the markup
  });

  test("the choice is the person's own: it is kept in this browser's own storage only, and the page can go back to English at once", () => {
    const t = new TextN("Cancel"); const page = open(hiSrc, undefined, ""); page.body.append(para(t)); page.tick();
    expect(t.data).toBe("Cancel");   // nothing chosen: English
    const sel = page.doc.getElementById("vl-lang"); expect(sel).not.toBeNull();
    expect(sel.kids.map((o: ElN) => [o.attrs.value, (o.kids[0] as TextN).data])).toEqual([["en", "English"], ["hi", "हिन्दी"]]);
    page.win.VL.setLang("hi"); expect(t.data).toBe("रद्द करें"); expect([...page.store.entries()]).toEqual([["vl-lang", "hi"]]);
    page.win.VL.setLang("en"); expect(t.data).toBe("Cancel"); expect(page.html.lang).toBe("en-IN"); expect(page.store.get("vl-lang")).toBe("en");
    page.win.VL.setLang("klingon"); expect(t.data).toBe("Cancel"); expect(page.store.get("vl-lang")).toBe("en");   // a language that is not there is English
    expect(page.win.VL.tr("Cancel")).toBe("Cancel"); page.win.VL.setLang("hi"); expect(page.win.VL.tr("Cancel")).toBe("रद्द करें"); expect(page.win.VL.tr("No Hindi for this one.")).toBe("No Hindi for this one.");
  });

  test("text the page writes later is translated, and text the page rewrites is read again as the new English", () => {
    const t = new TextN("Cancel"); const p = para(t); const page = open(hiSrc); page.body.append(p); page.tick(); expect(t.data).toBe("रद्द करें");
    const later = new TextN("Try again"); p.append(later); page.tick(); expect(later.data).toBe("फिर कोशिश कीजिए");
    t.data = "Session closed."; page.tick(); expect(t.data).toBe("सत्र बंद हो गया।");
    t.data = "A brand new English sentence."; page.tick(); expect(t.data).toBe("A brand new English sentence.");
  });

  test("text inside a script, a style, translate=no and data-i18n=off is never touched", () => {
    const a = new TextN("Cancel"), b = new TextN("Cancel"), c = new TextN("Cancel"), d = new TextN("Cancel");
    const s = new ElN("script"); s.append(a); const y = new ElN("style"); y.append(b); const n = new ElN("span"); n.attrs.translate = "no"; n.append(c); const o = new ElN("span"); o.attrs["data-i18n"] = "off"; o.append(d);
    const page = open(hiSrc); page.body.append(s, y, n, o); page.tick();
    expect([a.data, b.data, c.data, d.data]).toEqual(["Cancel", "Cancel", "Cancel", "Cancel"]);
  });

  test("the switch and the Hindi file are plain: no HTML sink, no eval, no network, in either file", () => {
    for (const f of ["public/assets/i18n.js", "public/assets/lang/hi.js"]) {
      const code = read(f).replace(/\/\/[^\n]*/g, "");
      expect(/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(|\bfetch\(|XMLHttpRequest|createContextualFragment|DOMParser|\.srcdoc|setAttribute\(\s*["']on/i.test(code), f).toBe(false);
    }
    expect(read("public/assets/i18n.js")).toContain("node.data = next");   // the line that writes a translation into a text node
  });
});
