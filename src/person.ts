// The id of a person on a list (PLAN-AT1 M2): a snapshot gives no person id, but (unit, e-mail ID) is unique on a list, so
// person_key = sha256(unit + "\n" + email_id) in hex, with the e-mail ID in the one normal form of `addressOf`. A person who moves flat gets a new key.
// The key is derived from personal data and can be guessed for a small list, so it is personal data too: it is removed with the list (src/erase.ts).
import { sha256Hex } from "./vendor/crypto";

/**
 * The ONE normal form of an e-mail ID that is written to the database (A4 audit: SQLite can only fold ASCII, so the writer must do the rest).
 * Trim all white space (Unicode too: no-break space, line separator, BOM ...), Unicode NFC, lower case by full Unicode rules, NFC again.
 * Returns null when the result is not one address: it must have exactly one "@", something on both sides, a dot in the domain, no white space or
 * control or invisible (format) character anywhere, at most 254 characters, and only the characters of the source rule (see below).
 */
export function addressOf(s: unknown): string | null {
  if (typeof s !== "string" || s.length > 600) return null;
  const t = s.trim().normalize("NFC").toLowerCase().normalize("NFC").trim();
  if (t.length < 5 || t.length > 254) return null;
  if (/[\s\p{C}]/u.test(t)) return null;
  const at = t.indexOf("@");
  if (at < 1 || at !== t.lastIndexOf("@")) return null;
  // The character rule of voter-list's cleanEmail ([a-z0-9._%+'-] @ [a-z0-9-] . [a-z0-9-]), widened in the normal form only to letters, combining marks and digits of any script
  // (the lower case of capital dotted I is "i" + a combining dot, so marks must pass). Everything else is refused: , ; < > ( ) " \ / = ! and so on can never reach a mail provider as part of an "address".
  const local = t.slice(0, at), domain = t.slice(at + 1);
  if (!/^[\p{L}\p{M}\p{N}_%+'-]+(\.[\p{L}\p{M}\p{N}_%+'-]+)*$/u.test(local)) return null;
  if (!/^[\p{L}\p{M}\p{N}-]+(\.[\p{L}\p{M}\p{N}-]+)+$/u.test(domain) || domain.split(".").some((l) => l.startsWith("-") || l.endsWith("-"))) return null;
  return t;
}

export const personKey = (unit: string, emailId: string): Promise<string> => sha256Hex(unit + "\n" + (addressOf(emailId) ?? emailId.trim().toLowerCase()));
