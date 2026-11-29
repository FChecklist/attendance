// Not a test file (A10). The Hindi language file and the helpers every Hindi test uses: read it the way the page does, find a line, and scan it for consent words.
// Ported from voter-list test/attendance-round7.test.ts (section 4), where they were written inside the test file. Changed: they live here so five test files can share them, and the
// "reviewed, not a consent line" list of the source is gone, because none of those Voter List lines is in this repo's file (a test says the scan finds nothing with an EMPTY exemption list).
import { readFileSync } from "node:fs";

export const HI_PATH = "public/assets/lang/hi.js";
export type Lang = { name?: string; tag?: string; words: Record<string, string>; patterns: Array<[RegExp, (...a: any[]) => string]> };

/** Run a language file the way a page does (it adds itself to window.VL_LANGS) and give back the Hindi entry. `tr` is the page's own helper, which a pattern may call. */
export function loadLang(path = HI_PATH): { hi: Lang; win: any } {
  const win: any = {}; new Function("window", readFileSync(path, "utf8"))(win);
  const hi = win.VL_LANGS.hi as Lang;
  win.VL = { tr: (s: string) => hindiOfIn(hi, s) || s };   // the country-list pattern and the "Change: ..." pattern turn a part into Hindi through the page's own helper
  return { hi, win };
}
export const hindiOfIn = (hi: Lang, s: string): string => { const t = s.trim(); if (Object.prototype.hasOwnProperty.call(hi.words, t)) return hi.words[t]!; for (const [re, fn] of hi.patterns) { const m = re.exec(t); if (m) return fn(...m.slice(1)); } return ""; };
export const hasHindiIn = (hi: Lang, s: string): boolean => Object.prototype.hasOwnProperty.call(hi.words, s.trim()) || hi.patterns.some(([re]) => re.test(s.trim()));

const loaded = loadLang();
export const hi = loaded.hi;
export const hasHindi = (s: string) => hasHindiIn(hi, s);
export const hindiOf = (s: string) => hindiOfIn(hi, s);

/** The Hindi words of a consent line: consent, agree, conditions (also in "terms and conditions"), rule, accept, permission. */
export const HI_CONSENT = /सहमति|सहमत|शर्त|नियम|स्वीकार|अनुमति/;
/** The English words and the Hindi words together. */
export const CONSENT_ANY = new RegExp(/By pressing|\bTerms\b|\bI (agree|accept)\b|\bagree to\b|\bconsent\b/i.source + "|" + HI_CONSENT.source, "i");
/** What a pattern writes: it is EXECUTED on sample inputs (one per capture group, in several shapes), never read as source text, so a line built from a table or pieces cannot hide a word. */
export const patternOutputs = (re: RegExp, fn: (...a: any[]) => string): string[] => {
  const groups = new RegExp(re.source + "|").exec("")!.length - 1;
  const outs: string[] = [];
  for (const sample of ["1", "Sample", "Sample One, Sample Two", "Tower 2", "India", "", "9", "3, 4, 5"]) {
    try { outs.push(String(fn(...Array.from({ length: groups }, () => sample)))); } catch { /* a sample this pattern cannot take */ }
  }
  return outs;
};
/** Every line (the English key, or a pattern) of a language file whose English or Hindi holds a consent word. A pattern's Hindi is what its function writes. */
export const hindiConsentHits = (lang: { words: Record<string, string>; patterns: Array<[RegExp, (...a: any[]) => string]> }): string[] => [
  ...Object.entries(lang.words).filter(([k, v]) => CONSENT_ANY.test(k) || CONSENT_ANY.test(v)).map(([k]) => k),
  ...lang.patterns.filter(([re, fn]) => CONSENT_ANY.test(re.source) || patternOutputs(re, fn).some((t) => CONSENT_ANY.test(t))).map(([re]) => String(re)),
];
/** Possessive words in Hindi (my, your, own). */
export const HI_POSSESSIVE = /(मेरा|मेरी|मेरे|आपका|आपकी|आपके|तुम्हारा|तुम्हारी|अपना|अपनी|अपने)/;

/** The lines a block of hi.js asks a native reader to check: `// NEEDS NATIVE REVIEW (<title>)` ... `// END NEEDS NATIVE REVIEW`, each as `//   N. "english"`. */
export function reviewBlocks(src: string): { title: string; rows: { n: number; text: string }[] }[] {
  return [...src.matchAll(/^\s*\/\/ NEEDS NATIVE REVIEW \(([^)]*)\)[^\n]*\n([\s\S]*?)^\s*\/\/ END NEEDS NATIVE REVIEW/gm)].map((m) => ({
    title: m[1]!,
    rows: [...m[2]!.matchAll(/^\s*\/\/\s+(\d+)\.\s+(".*")\s*$/gm)].map((r) => ({ n: Number(r[1]), text: JSON.parse(r[2]!) as string })),
  }));
}
