// Not a test file. The text of the signed audit lines to search in a test: the entry content only.
// A signed line is { entry, hash, sig }. The hash is hex and the signature is random base64url text, so a short word or a flat such as "B-2" can appear in them BY CHANCE.
// A test that looks for such a word must never read them (A9: this was a chance failure of attendance-attacks).
import type { SignedEntry } from "../src/vendor/log";

export const entryText = (entries: SignedEntry[]): string => JSON.stringify(entries.map((e) => e.entry));
