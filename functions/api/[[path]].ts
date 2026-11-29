// Cloudflare Pages Function: every /api/* request goes to the same handler the tests exercise (src/router.ts). Pages sets waitUntil here and the cf-connecting-ip header on the request.
import { handle } from "../../src/router";
import type { Env } from "../../src/db";
export const onRequest = (ctx: { request: Request; env: Env; waitUntil: (p: Promise<unknown>) => void }) => handle(ctx.request, { ...ctx.env, waitUntil: (p) => ctx.waitUntil(p) });
