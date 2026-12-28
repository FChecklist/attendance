// A6: the mail outbox and the one place that hands a message to a provider. Trimmed from voter-list src/auth.ts (sendMail, deliver, mailPools, fromHeader).
// Differences from the source: no default sender (MAIL_FROM must be set, so no address of ours is baked into the code), a row can carry list_id (a member's code mail
// is tied to its list so the Organizer erase removes it), the daily pools are two (staff, members) with a per-place share (counted in code REQUESTS, rolling 24 hours: B6) and a per-list share (counted in mails), all settings (B4, B5, B6) and the per-list "newcomer" rule is gone (a member must already be on the list).
// NOTHING IS SENT unless the secrets for a provider AND MAIL_FROM are set. TEST_MODE (only when `testMode(env)` agrees: src/mode.ts) queues the row and sends nothing.
import { HttpError } from "./errors";
import type { Env } from "./db";
import { testMode } from "./mode";

export type MailKind = "otp-staff" | "otp-member";
const MEMBER_KINDS: MailKind[] = ["otp-member"];

/** A whole-number setting: unset, blank, junk or below `min` = the default. */
export const numSetting = (v: string | undefined, d: number, min = 0): number => { const n = v === undefined || String(v).trim() === "" ? d : Number(v); return Number.isFinite(n) && n >= min ? Math.floor(n) : d; };
export const MAIL_PLACE_STAFF_DAY = 8;       // default: code requests per rolling 24 hours one place may make for staff (with the default pool of 20, 3 places can use up the pool: 8 + 8 + 4)
export const OTP_IP_HOUR = 150;              // default: code requests an hour from one place, for any addresses (a hall of 100 fits)
export const VERIFY_IP_HOUR = 400;           // default: code checks an hour from one place (a hall of 100 with typos fits)

/**
 * Two pools a day: members (everything minus the staff reserve) and staff (sign-in codes). Neither can use the other's. Every limit is a setting with a checked default (BOSS decision, B5):
 * MAIL_DAILY_CAP 80, MAIL_STAFF_RESERVE 20, MAIL_PLACE_MEMBER_DAY (default HALF the members' pool: 30 REQUESTS), MAIL_PLACE_STAFF_DAY 8 requests, MAIL_LIST_DAY (default the whole members' pool; never above it),
 * OTP_IP_HOUR 150, VERIFY_IP_HOUR 400. A place's share counts code REQUESTS of any address, known or not (see startCode, B6), over a rolling 24 hours; the pools and the list share count MAILS in a UTC day.
 * A setting of 0: MAIL_DAILY_CAP=0 stops all mail; MAIL_STAFF_RESERVE=0 gives no staff pool (staff cannot sign in); MAIL_PLACE_MEMBER_DAY=0 and MAIL_PLACE_STAFF_DAY=0 refuse every place (429); MAIL_LIST_DAY=0 is read as 1; OTP_IP_HOUR=0 and VERIFY_IP_HOUR=0 are read as the default (they need 1 or more).
 */
export function mailPools(env: Env) {
  const cap = numSetting(env.MAIL_DAILY_CAP, 80);
  const staff = cap <= 1 ? cap : Math.min(Math.floor(cap / 2), numSetting(env.MAIL_STAFF_RESERVE, 20));   // the staff reserve never takes more than half of the day
  const members = Math.max(0, cap - staff);
  const placeMembers = numSetting(env.MAIL_PLACE_MEMBER_DAY, Math.max(1, Math.floor(members / 2)));
  const perList = members > 0 ? Math.min(members, Math.max(1, numSetting(env.MAIL_LIST_DAY, members))) : 0;
  return { cap, staff, members, placeStaff: numSetting(env.MAIL_PLACE_STAFF_DAY, MAIL_PLACE_STAFF_DAY), placeMembers, perList, otpIpHour: numSetting(env.OTP_IP_HOUR, OTP_IP_HOUR, 1), verifyIpHour: numSetting(env.VERIFY_IP_HOUR, VERIFY_IP_HOUR, 1) };
}

/**
 * Is there room today for one more code mail of this kind (and, for a member, for this list)? Read-only, and it looks at no address, so asked BEFORE the known check
 * it gives the same answer for a known and an unknown address. "list" = the list's share (MAIL_LIST_DAY, default the whole pool) is used up; "pool" = the day's pool is used up.
 */
export async function mailRoom(env: Env, kind: MailKind, listId: string | null, now: number): Promise<"ok" | "pool" | "list"> {
  const p = mailPools(env), member = MEMBER_KINDS.includes(kind), dayStart = now - (now % 86_400_000);
  const KL = MEMBER_KINDS.map((k) => "'" + k + "'").join(",");
  const used = async (extra: string, ...v: unknown[]) => ((await env.DB.prepare("SELECT COUNT(*) AS n FROM mail_outbox WHERE (status = 'sent' OR (status = 'queued' AND created_at >= ?)) AND created_at >= ? AND kind " + (member ? "IN" : "NOT IN") + " (" + KL + ")" + extra).bind(now - 600_000, dayStart, ...v).first<{ n: number }>())?.n ?? 0);
  if ((await used("")) >= (member ? p.members : p.staff)) return "pool";
  if (member && listId && (await used(" AND list_id = ?", listId)) >= p.perList) return "list";
  return "ok";
}

const CF_ID = /^[0-9a-f]{32}$/i;   // a Cloudflare account id is 32 hex characters; anything else counts as not set
const cfRoute = (env: Env): boolean => !!env.CF_EMAIL_TOKEN && CF_ID.test((env.CF_ACCOUNT_ID ?? "").trim());
/** A provider is set up (Cloudflare Email Service, or Resend as the older route) AND a sender is named. */
export const mailConfigured = (env: Env): boolean => (cfRoute(env) || !!env.RESEND_API_KEY) && !!(env.MAIL_FROM ?? "").trim();

/** The From header: a display name is always quoted, so a name with a comma or other special character cannot break the header. */
export function fromHeader(env: Env): string {
  const raw = (env.MAIL_FROM ?? "").trim();
  const m = /^([^<>]*?)\s*<([^<>\s]+)>$/.exec(raw);
  if (!m) return raw.replace(/[\u0000-\u001f\u007f]/g, "");
  const name = m[1]!.replace(/["\u0000-\u001f\u007f\\]/g, " ").replace(/\s+/g, " ").trim();
  return name ? `"${name}" <${m[2]}>` : m[2]!;
}
function fromObject(env: Env): string | { address: string; name: string } {
  const h = fromHeader(env);
  const m = /^"(.*)" <([^<>\s]+)>$/.exec(h);
  return m ? { address: m[2]!, name: m[1]! } : h;
}

/**
 * Owner rule of 2 Dec 2026: every e-mail shows the Devanagari mark at its very top, in the text part and in the HTML part
 * (top centre, 6px bold). The message is escaped for HTML, so nothing a person typed is ever read as markup.
 */
export function markedMail(body: string): { text: string; html: string } {
  const safe = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return {
    text: `\u0967\u0969\u096f\n\n${body}`,
    html: `<!doctype html><html><body><div class="mark139 notranslate" lang="hi" translate="no" style="text-align:center;font-size:6px;font-weight:700;line-height:1">\u0967\u0969\u096f</div><div style="white-space:pre-wrap;font-family:sans-serif">${safe}</div></body></html>`,
  };
}

/** Hands one message to the provider. True only when the provider accepted it. The only place in the repo that opens a network connection for mail. */
async function deliver(env: Env, to: string, subject: string, body: string): Promise<boolean> {
  // The mark is added only at hand-over, so the outbox keeps the plain message.
  const parts = markedMail(body);
  if (cfRoute(env)) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${(env.CF_ACCOUNT_ID ?? "").trim()}/email/sending/send`, { signal: AbortSignal.timeout(10_000), method: "POST", headers: { authorization: "Bearer " + env.CF_EMAIL_TOKEN, "content-type": "application/json" }, body: JSON.stringify({ from: fromObject(env), to: [to], subject, ...parts }) });
    if (!r.ok) return false;
    const j = await r.json().catch(() => null) as { success?: boolean; result?: { delivered?: unknown; queued?: unknown } } | null;
    if (j?.success !== true) return false;
    const res = j.result;
    return Array.isArray(res?.delivered) && Array.isArray(res?.queued) ? res.delivered.length + res.queued.length > 0 : true;
  }
  const r = await fetch("https://api.resend.com/emails", { signal: AbortSignal.timeout(10_000), method: "POST", headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" }, body: JSON.stringify({ from: fromHeader(env), to: [to], subject, ...parts }) });
  return r.ok;
}

/** What is kept in the outbox for a message. A sign-in code is a password for ten minutes: it is mailed, never stored (only in test mode, where nothing is mailed and a test must read it). */
const outboxText = (env: Env, text: string) => (testMode(env) ? text : text.replace(/\b\d{6}\b/g, "[code not stored]"));

/**
 * Queue one message and, only if a provider is configured and this is not test mode, hand it over. `to` must already be in the one normal form (`addressOf`).
 * `listId` ties a member's mail to its list (the erase removes it; the database refuses it for an erased list). Throws HttpError for "not set up", "capped", "failed".
 */
export async function sendMail(env: Env, to: string, subject: string, body: string, kind: MailKind, listId: string | null, now: number): Promise<void> {
  if (!testMode(env) && !mailConfigured(env)) throw new HttpError(503, "E-mail is not set up on this server yet.", "mail_not_configured");
  const p = mailPools(env);
  const dayStart = now - (now % 86_400_000);
  const member = MEMBER_KINDS.includes(kind), limit = member ? p.members : p.staff;
  const KL = MEMBER_KINDS.map((k) => "'" + k + "'").join(",");
  const subj = outboxText(env, subject), text = outboxText(env, body);
  let status: "queued" | "sent" | "failed" | "capped" = "queued";
  if (testMode(env)) {
    await env.DB.prepare("INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES (?, ?, ?, ?, 'queued', ?, ?)").bind(to, subj, text, kind, now, listId).run();
    return;
  }
  // The slot is claimed and counted in ONE statement, so a burst of requests cannot overshoot the day's allowance (a row stays 'queued' until the provider answers).
  // B4: a member's mail also counts against its LIST's share, in the same statement.
  const live = "(status = 'sent' OR (status = 'queued' AND created_at >= ?)) AND created_at >= ? AND kind " + (member ? "IN" : "NOT IN") + " (" + KL + ")";
  const claim = await env.DB.prepare("INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) SELECT ?, ?, ?, ?, 'queued', ?, ? WHERE (SELECT COUNT(*) FROM mail_outbox WHERE " + live + ") < ? AND (? IS NULL OR (SELECT COUNT(*) FROM mail_outbox WHERE " + live + " AND list_id = ?) < ?)")
    .bind(to, subj, text, kind, now, listId, now - 600_000, dayStart, limit, member ? listId : null, now - 600_000, dayStart, listId, p.perList).run();   // a claim nobody answered for 10 minutes stops counting
  if (!claim.meta?.changes) status = "capped";
  else {
    try { status = (await deliver(env, to, subject, body)) ? "sent" : "failed"; } catch { status = "failed"; }
    try { await env.DB.prepare("UPDATE mail_outbox SET status = ? WHERE id = ?").bind(status, claim.meta.last_row_id).run(); } catch { /* the row stays 'queued' and stops counting after 10 minutes */ }
  }
  if (status === "capped") {
    await env.DB.prepare("INSERT INTO mail_outbox (to_addr, subject, body, kind, status, created_at, list_id) VALUES (?, ?, ?, ?, 'capped', ?, ?)").bind(to, subj, text, kind, now, listId).run();
    throw new HttpError(503, "E-mail is taking a short rest. Please try again a little later, or tomorrow.", "mail_capped");
  }
  if (status === "failed") throw new HttpError(502, "The e-mail could not be sent. Please try again in a few minutes.", "mail_failed");
}
