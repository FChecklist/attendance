# ASSUMPTIONS: what Attendance takes as decided, and by whom

Each line says what was assumed, where the code or a test holds it, and whether anyone with the authority has confirmed it. **"Default" means the BOSS default of PLAN-AT1 (29 Nov 2026, set under the owner's order "do not ask me"); the owner can change any of them.** Nothing here has been confirmed by the owner in a separate message that this repo can show.

## The open decisions of PLAN-AT1 (D1 to D10) and what this repo does about each

| ID | Default | What the repo does today |
|---|---|---|
| D1 | Split into slices; every behaviour assertion kept, plus `TEST-MAP.md` | Done as slices A0 to A11 (A12 is built, see docs/OUTBOUND.md). `TEST-MAP.md` says what became of each old test. The plan's line "all old tests pass unchanged" does not hold and is not claimed. |
| D2 | A version 3 snapshot carries each person's name (an Organizer-only file) | Taken. `src/snapshot.ts` reads `name` per person; `att_people.name` holds it. A name is shown in the Organizer's full view and to the person on their own rows, not in the co-organizer's limited view (README, SECURITY). |
| D3 | Sessions only on a frozen list, or on an uploaded sheet | Taken. Only version 3 files (which carry a frozen list) are imported (`src/intake.ts`); the upload path is `src/roster.ts`. |
| D4 | Co-organizers are invited again inside Attendance | Taken in the API (`src/team.ts`, at most 10). There is no screen for it yet. |
| D5 | One pinned Voter List public key; rotation plan written before live use | One key, in the setting `SNAPSHOT_PUBLIC_KEY`; with none set every file is refused. **The rotation plan is not written.** It must be written before any live use. |
| D6 | The Organizer erases marks and e-mail IDs in Attendance, on the same retention rule | The erase code exists (`src/erase.ts`, tested). **There is no route and no screen for it, and no retention job.** |
| D7 | A signed counts file for Meetings, Elections and Results | Built in A12 (0.17.0): a signed counts file and a public key address; one keyed yes or no address for Elections only, because counts cannot say whether one person is present. See docs/OUTBOUND.md. The Voter List readers are not switched (V2). |
| D8 | Separate sign-in and mail allowance; keep the host seat | Taken. Own cookies `att` and `attm`, own tables and mail pools. The host seat is the setting `PERMANENT_HOST_EMAIL` (no default in the code; it gets a short staff session and no role on any list). |
| D9 | Keep the existing repo; merge the filtered history on a branch; clean the author e-mail with a mailmap | Done in A1: the filtered history (28 commits kept of 82) was merged in under `split/` (merge 53227f5), author and committer e-mails that were personal were rewritten to the noreply form. `docs/split/commit-map.txt` and `MIGRATION-MAP.md` (section 7) map the old commits. |
| D10 | A secret scan and an e-mail allow-list check must pass before any history is pushed | The e-mail allow-list check runs in CI (`bun run check:emails`). **No gitleaks run on the filtered history has been made**; the audits used their own pattern scans. The repo is already public. |

## Other assumptions

- **Decided in round 8 (public list).** The public attendance list shows no title or place for any list kind; the owner can change this. A person sees the title and place of a session only when signed in as a member of that list who may attend (test: `test/attendance-round8.test.ts`, section 1). The public list shows counts, time, how and state.
- **Numbering.** This repo has its own numbering. PLAN-AT1 named 0.4.0 for A11; this repo was already at 0.15.0 when A11 began, and a version never goes backwards, so A11 is **0.16.0**. The release date is blank everywhere until the owner deploys.
- **A voter is matched by e-mail ID.** One e-mail ID is one person per list, however it is typed (case, spaces, a `+tag` is part of the ID). The person key is `sha256(unit + "\n" + e-mail ID)`; a re-spelled flat is a new person (A5 audit N7).
- **A newer file never rewrites an old session.** A session keeps the snapshot it was made on.
- **Hindi is not read by a native reader.** The 97 lines written for Attendance are in `docs/HINDI-NEW.md`; until a native reader checks them they are a machine-made draft. The two notice lines stay English on purpose.
- **No terms page.** The source's pages linked to a Terms page that does not exist here. The links are gone until the owner writes terms or chooses where to link.
- **No tick box and no "I agree" control.** The pages have none (a test scans every script and page). Marking present is a plain button under a notice that says what pressing it records. No Hindi line is about consent, agreeing or accepting.
- **Test data is made up.** Every address in a test or a fixture is `@sample.example` or `@example.com`; the allow-list check fails the build on any other.
- **Time zones.** A list carries its own offset (`tzOffsetMin`); a session's start is stored in UTC and shown in the list's offset.
- **Library values are the caller's.** The quorum and check-in library knows no law; every value comes from the caller and a missing value is a question, never a default (README, KNOWLEDGE).
- **Everything here is untested on the real platform.** No real D1, Cloudflare Pages, Turnstile, mail provider or browser has been used; `docs/OPEN-FINDINGS.md` lists what the audits could not verify.

- **Numbering (A12).** A12 is **0.17.0**, the next number after 0.16.0; the release date stays blank.
- **Numbering (AT-4).** The first slice of AT-4 is **0.18.0**, the next number after 0.17.0; the release date stays blank. The self-mark window is a setting with today's values as the default (15 minutes before, 12 hours after) and bounds the server checks (0 to 1440 and 15 to 2880 minutes); the bounds are this slice's own choice and can be changed in one place (`WINDOW_BOUNDS`).
