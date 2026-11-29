// Copied from voter-list src/db.ts (A4), not vendored: this file is Attendance's own. Differences from the source:
// the payment (PRICE_*, PAY_*), Meetings, Elections and Results keys and `batchChunked` are gone (PLAN-AT1 2a); every other key keeps its meaning. `waitUntil` moved, and the comments of SIGNING_KEY, PEPPER, TEST_MODE, CF_*, PERMANENT_HOST_EMAIL, RETENTION_DAYS and MAIL_STAFF_RESERVE were rewritten or shortened (comments only, no behaviour).
// The slice of Cloudflare D1 this application uses. The real D1 binding satisfies it; src/db-sqlite.ts provides a bun:sqlite stand-in
// that loads the SAME migrations (so the triggers and constraints under test are the real ones).
export interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  run(): Promise<{ meta?: { changes?: number; last_row_id?: number } }>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}
export interface D1 { prepare(sql: string): D1Stmt; batch(stmts: D1Stmt[]): Promise<unknown[]> }

export interface Env {
  DB: D1;
  /** Ed25519 private key (PKCS8, base64url) that signs Attendance's own audit chain. Never the Voter List key. Generated, never typed. */
  SIGNING_KEY: string;
  /** Secret mixed into private codes and session hashes. Never the Voter List pepper; generated, never the test value. */
  PEPPER: string;
  /** The Voter List public key (base64url, from its GET /api/public-key), PINNED here. A snapshot is accepted only if signed by exactly this key (src/snapshot.ts). Unset = every snapshot is refused. One key only: a rotation plan is decision D5. */
  SNAPSHOT_PUBLIC_KEY?: string;
  /** A12: the key a trusted product (Elections) sends to ask "is this person present" (POST /api/service/present). At least 32 characters, generated, never typed. Unset or shorter = that route does not exist (404). Never the signing key or the pepper. */
  SERVICE_KEY?: string;
  /** "1" only on a developer machine: relaxes Secure cookies and never sends real mail. */
  TEST_MODE?: string;
  /** The older mail route (Resend). Used only when the Cloudflare Email Service secrets below are not set. */
  RESEND_API_KEY?: string;
  /** Cloudflare Email Service: an API token allowed to send, and the account id. Both set = this route is used. */
  CF_EMAIL_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  /** E-mail IDs (comma separated) allowed to start lists as brand-new Organizers. Needed in production unless OPEN_SIGNUP is "1". */
  ORGANIZERS?: string;
  /** Cloudflare Turnstile (free). Both set = codes are sent only after the check was passed. The site key is public; the secret is not. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  /** Set by the Pages entry file: lets a request finish its slow work (the mail) after the answer went out. */
  waitUntil?: (p: Promise<unknown>) => void;
  /** Newcomer codes a list may use a day (default 25). */
  MAIL_LIST_CAP?: string;
  /** "1" lets anyone become an Organizer (a developer machine, or an owner who has put the Turnstile check in place). */
  OPEN_SIGNUP?: string;
  /** The standing host seat (decision D8). */
  PERMANENT_HOST_EMAIL?: string;
  /** Only if this is set (days, at least 30) may the Organizer erase a list's personal data after that many days. */
  RETENTION_DAYS?: string;
  MAIL_FROM?: string;
  MAIL_DAILY_CAP?: string;
  /** Mails a day kept back for staff (sign-in codes and invitations). Default 20. */
  MAIL_STAFF_RESERVE?: string;
  /** Mails a day one place (network) may cause from the staff pool / from the members pool. Defaults 8 and HALF the members' pool (30). Counts mails, not requests. */
  MAIL_PLACE_STAFF_DAY?: string;
  MAIL_PLACE_MEMBER_DAY?: string;
  /** Mails a day one list may use from the members' pool. Default and ceiling: the whole members' pool. */
  MAIL_LIST_DAY?: string;
  /** Code requests (any address) and code checks an hour from one place. Defaults 150 and 400. */
  OTP_IP_HOUR?: string;
  VERIFY_IP_HOUR?: string;
}

export const uid = (prefix: string) => `${prefix}_${[...globalThis.crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
