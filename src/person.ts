// The id of a person on a list (PLAN-AT1 M2): a snapshot gives no person id, but (unit, e-mail ID) is unique on a list, so
// person_key = sha256(unit + "\n" + email_id) in hex, with the e-mail ID trimmed and in lower case. A person who moves flat gets a new key.
// The key is derived from personal data and can be guessed for a small list, so it is personal data too: it is removed with the list (src/erase.ts).
import { sha256Hex } from "./vendor/crypto";

export const personKey = (unit: string, emailId: string): Promise<string> => sha256Hex(unit + "\n" + emailId.trim().toLowerCase());
