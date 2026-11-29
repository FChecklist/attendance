// Ported from voter-list test/attendance-round14.test.ts (A9): sections 1 and 2. Round 14: no checkbox anywhere; settings are toggle buttons built by VL.toggle.
// Section 3 (the documents-required toggle of the Voter List page) stays in Voter List; section 4 (the version) is A11. Changed from the source: see TEST-MAP.md (the scan names this repo files; the old-places test is dropped).
import { describe, expect, test } from "bun:test";
import { filesUnder, read } from "./scan";

const BOX = /type\s*:\s*["']checkbox["']|type\s*=\s*["']?checkbox|<input[^>]*type\s*=\s*["']?checkbox/i;

describe("1. no checkbox in any file under public/ or src/", () => {
  const files = [...filesUnder("public", /\.(js|ts|html)$/), ...filesUnder("src", /\.(js|ts|html)$/)];
  test("the scan reads real files", () => { expect(files).toContain("public/assets/ui.js"); expect(files).toContain("src/router.ts"); expect(files).toContain("public/assets/attendance.js"); expect(files).toContain("public/assets/attend.js"); });
  test("no file holds a checkbox input", () => { expect(files.filter((f) => BOX.test(read(f)))).toEqual([]); });
  test("the pattern is real: it catches each spelling", () => {
    for (const t of ['el("input", { type: "checkbox" })', "el('input', { type:'checkbox' })", '<input type="checkbox">', "<input id=x type=checkbox>"]) expect(BOX.test(t), t).toBe(true);
  });
  test("the pages never read .checked (no tick box exists to read)", () => {
    for (const f of ["public/assets/attendance.js", "public/assets/attend.js", "public/assets/ui.js", "public/assets/steps.js"]) expect(read(f), f).not.toContain(".checked");
  });
});

/** A minimal fake page: just enough of Element/document/Node for ui.js to load and build a button. No other page test builds DOM, so this is local to this file. */
function loadUi() {
  class Node {}
  class Element extends Node {
    tag = ""; attrs: Record<string, string> = {}; className = ""; kids: unknown[] = []; listeners: Record<string, Array<() => void>> = {};
    setAttribute(k: string, v: string) { this.attrs[k] = v; }
    getAttribute(k: string) { return this.attrs[k] ?? null; }
    addEventListener(ev: string, fn: () => void) { (this.listeners[ev] ??= []).push(fn); }
    click() { for (const f of this.listeners.click ?? []) f(); }
    append(...k: unknown[]) { this.kids.push(...k); }
    set textContent(t: string) { this.kids = [t]; }
    get textContent() { return this.kids.map((k) => (k instanceof Text ? k.t : String(k))).join(""); }
  }
  class Text extends Node { constructor(public t: string) { super(); } }
  const document = { createElement: (tag: string) => Object.assign(new Element(), { tag }), createTextNode: (t: string) => new Text(t) };
  const window: Record<string, any> = {};
  new Function("window", "document", "Element", "Node", read("public/assets/ui.js"))(window, document, Element, Node);
  return window.VL as { toggle: (l: string, p: boolean, c?: (on: boolean) => void, w?: string[]) => any };
}

describe("2. VL.toggle is a switch button", () => {
  test("role=switch, aria-pressed flips on click, words change, onChange gets the new state, and it is a button not an input", () => {
    const VL = loadUi(); const seen: boolean[] = [];
    const b = VL.toggle("Documents", false, (on) => seen.push(on));
    expect(b.tag).toBe("button"); expect(b.attrs.type).toBe("button"); expect(b.attrs.role).toBe("switch"); expect(b.attrs["aria-label"]).toBe("Documents");
    expect(b.className).toContain("btn"); expect(b.attrs["aria-pressed"]).toBe("false"); expect(b.textContent).toBe("Off"); expect(b.isOn()).toBe(false);
    b.click(); expect(b.attrs["aria-pressed"]).toBe("true"); expect(b.textContent).toBe("On"); expect(b.isOn()).toBe(true);
    b.click(); expect(b.attrs["aria-pressed"]).toBe("false"); expect(b.textContent).toBe("Off");
    b.click(); expect(seen).toEqual([true, false, true]);
  });
  test("starts pressed, and takes its own words (Selected / Select)", () => {
    const VL = loadUi(); const b = VL.toggle("Select A-1", true, undefined, ["Selected", "Select"]);
    expect(b.attrs["aria-pressed"]).toBe("true"); expect(b.textContent).toBe("Selected"); b.click(); expect(b.textContent).toBe("Select");
  });
  test("the button keeps the 44 px touch target through .btn", () => { expect(read("public/assets/app.css")).toMatch(/\.btn\{min-height:44px/); });
});
