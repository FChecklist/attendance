// A6: TEST_MODE must never be able to weaken a real deployment. `testMode(env)` is the ONLY place that reads it.
// TEST_MODE = "1" counts only when no real mail or Turnstile secret is set (RESEND_API_KEY, CF_EMAIL_TOKEN, CF_ACCOUNT_ID, TURNSTILE_SECRET): a server that can send
// mail or check a person is a real server, and a stray TEST_MODE there is ignored. The router (src/router.ts) also drops it for any https request.
// What test mode changes, and nothing else: cookies lose `Secure`, a sign-in code is queued in the outbox as text and NOT sent, and anyone may start as an Organizer.
import type { Env } from "./db";

export const hasRealSecrets = (env: Env): boolean => !!(env.RESEND_API_KEY || env.CF_EMAIL_TOKEN || env.CF_ACCOUNT_ID || env.TURNSTILE_SECRET);
export const testMode = (env: Env): boolean => env.TEST_MODE === "1" && !hasRealSecrets(env);
/** Anyone may start as a new Organizer: a developer machine, or an owner who has put the Turnstile check in place (OPEN_SIGNUP = "1"). */
export const signupOpen = (env: Env): boolean => testMode(env) || env.OPEN_SIGNUP === "1";
