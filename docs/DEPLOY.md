# Deploying Attendance (release manager)

Target: Cloudflare Pages project **attendance**, at **https://attendance.townhall-records.com** (fallback name `attendance.pages.dev`).
Run everything from the repo root, on the release commit, with `bun` and `wrangler` installed and logged in (`wrangler login`). Never paste a secret into a file, a chat or a commit; `wrangler pages secret put` asks for it.

1. **Check the commit.** `git status` is clean; `bun test ./test` and `bun run check` pass.
2. **Create the database.** `wrangler d1 create attendance`. Copy the `database_id` it prints.
3. **Put the id in `wrangler.toml`.** Replace `REPLACE_AT_DEPLOY` under `[[d1_databases]]`. Do the same for the preview database: `wrangler d1 create attendance-preview`, and put its id in place of `REPLACE_AT_DEPLOY_PREVIEW`.
4. **Apply the migrations.** `wrangler d1 migrations apply attendance --remote` (0001_core, 0002_memberships, 0003_self_mark_window). For the preview database: `wrangler d1 migrations apply attendance-preview --remote`.
5. **Set the secrets** (`wrangler pages secret put NAME --project-name attendance`, one run each):
   - `SIGNING_KEY` - Ed25519 private key (PKCS8, base64url) signing Attendance's own audit chain. Generate it with `bun scripts/gen-dev-vars.ts` on a throw-away copy and take only the `SIGNING_KEY` line, or with `bun -e "import {generateSigningKey} from './src/vendor/crypto'; console.log((await generateSigningKey()).privateKeyPkcs8)"`, and paste it at the prompt. Not the Voter List key. Do not reuse a local test key.
   - `PEPPER` - 32 random bytes hex: `openssl rand -hex 32`. Not the Voter List pepper. **Never change it later** (private codes and sessions depend on it).
   - `CF_EMAIL_TOKEN` - Cloudflare Email Service API token with send permission (or `RESEND_API_KEY` for the older Resend route instead).
   - `TURNSTILE_SECRET` - the secret of a Cloudflare Turnstile widget for attendance.townhall-records.com.
   - `SERVICE_KEY` - only if Elections will ask who is present: 32 random bytes hex (`openssl rand -hex 32`). Skip it and that route stays 404.
6. **Set the plain settings** (dashboard: Workers & Pages > attendance > Settings > Variables and Secrets, Production; `wrangler pages secret put` also works): `SNAPSHOT_PUBLIC_KEY` (the Voter List public key from its `GET /api/public-key`), `CF_ACCOUNT_ID`, `MAIL_FROM`, `TURNSTILE_SITE_KEY`, `ORGANIZERS` (e-mail IDs, comma separated), and if wanted `PERMANENT_HOST_EMAIL`, `RETENTION_DAYS`, the `MAIL_*` caps, `OTP_IP_HOUR`, `VERIFY_IP_HOUR`. What each one is: the comments in `wrangler.toml` and `src/db.ts`. No `[vars]` table is in `wrangler.toml` on purpose.
   **Test mode must be OFF:** the setting `TEST_MODE` must not exist in production (never `1`). Leave `OPEN_SIGNUP` unset unless the owner says so. (The code ignores `TEST_MODE` when a mail or Turnstile secret is set, and for any https request, but do not rely on that.)
7. **Build.** `bun run build:pages` (copies `public/` to `dist/`, stops on secret-looking text).
8. **Create the project once, then deploy.** First time only: `wrangler pages project create attendance --production-branch main`. Then `wrangler pages deploy dist --project-name attendance --branch main`. Wrangler uploads `./functions` together with `dist`, so run it from the repo root.
9. **Custom domain.** Dashboard: Workers & Pages > attendance > Custom domains > Set up a domain > `attendance.townhall-records.com`. In the `townhall-records.com` DNS add `CNAME attendance -> attendance.pages.dev` (proxied) if it was not added for you. Wait until the domain shows Active.
10. **Live checks** (all must pass):
    - `curl -si https://attendance.townhall-records.com/` answers `302` to `/attendance/`.
    - `curl -s -o /dev/null -w "%{http_code}" https://attendance.townhall-records.com/attendance/` is `200`; the same for `/attend/anything`.
    - `curl -s https://attendance.townhall-records.com/api/health` is `{"ok":true,"service":"attendance"}`.
    - `curl -s https://attendance.townhall-records.com/version.json` shows version `0.20.0`.
    - Signed-out API call: `curl -s -o /dev/null -w "%{http_code}" https://attendance.townhall-records.com/api/me` is `401`.
    - Sign in once with a real Organizer address from `ORGANIZERS`: the code arrives by e-mail (it is not shown on the page, which proves test mode is off).
11. **Roll back** if a check fails: Workers & Pages > attendance > Deployments > the earlier deployment > Rollback. The database keeps its data.
