-- Attendance: core schema (Cloudflare D1 / SQLite). Applied in order by `wrangler d1 migrations apply` or src/db-sqlite.ts.
-- This is Attendance's OWN database. It shares no table, key or cookie with Voter List. MIGRATION-MAP.md says where each piece came from.
--
-- Rules this schema enforces itself, not only the application:
--   * every child row carries list_id and a composite foreign key, so a mark can never point at a person or session of another list
--     (and a session can never run on another list's snapshot)
--   * marks, people, snapshots and sessions are append-only for their identity; the audit trail is append-only without exception
--   * rows can be DELETED only when their list has been erased (att_lists.erased_at is set first, in the same batch). That is how the
--     Organizer erase (decision D6) works despite the append-only triggers; see src/erase.ts. An erased list accepts no new row with an address and no update onto it, on every table with a list_id except audit_entries (which holds no address); a row with list_id NULL is never refused.
--   * the audit trail and the rate-limit keys hold no e-mail address (triggers below); names are kept out by what the code writes
--   * INSERT OR REPLACE and UPDATE OR REPLACE cannot get round any of this. SQLite runs the DELETE triggers of a row removed by REPLACE
--     only when PRAGMA recursive_triggers is ON, and it is OFF in bun:sqlite and in D1. Two layers close that:
--       1. the six guarded tables (att_lists, att_snapshots, att_people, att_sessions, att_marks, audit_entries) are WITHOUT ROWID, so there is
--          no rowid / _rowid_ / oid to conflict on or to move: a statement that names one fails with "no such column", and every unique
--          constraint left is declared. (A rowid check in a trigger was rejected: NEW.rowid is -1 in a BEFORE INSERT trigger when no rowid is
--          given, so it cannot tell a normal insert from an explicit rowid of -1.)
--       2. each of them has a BEFORE INSERT trigger (trg_*_no_replace) that refuses a row that would conflict on ANY declared unique
--          constraint (primary key, UNIQUE, partial unique index), and UPDATEs are refused or limited by BEFORE UPDATE triggers, which do fire.
--     A plain duplicate INSERT gets the same refusal, worded like SQLite's own UNIQUE error. Because the trigger raises ABORT, INSERT OR IGNORE and
--     ON CONFLICT DO NOTHING / DO UPDATE on these tables also END IN AN ERROR instead of doing nothing (A5: check first, or catch "UNIQUE").
--     Not guarded (no append-only rule): users, sessions, otp_codes, rate_hits, mail_outbox, memberships.
--   * every address column (users.email, sessions.email, otp_codes.email, mail_outbox.to_addr, memberships.email, att_people.email_id) must have no
--     upper-case ASCII letter and no space, tab or line break at either end (CHECK), so the erase, which compares addresses for equality, cannot miss a row on
--     case or padding. LIMIT: SQLite lower-cases and compares ASCII only. A non-ASCII address ("ÉLISE@...") in a different case from another row's
--     ("élise@...") is NOT detected by the database. The writer (A6) must lower-case with full Unicode rules (and normalise to NFC) before writing.
--   * timestamps are integer milliseconds since the epoch (UTC); 'as_of' is 'YYYY-MM-DD' text
--   * no payment table: Attendance takes no payment
-- Foreign keys must be ON for the connection (src/db-sqlite.ts sets it; D1 always enforces them). A PRAGMA inside a migration transaction is a no-op in plain SQLite, so this line is a reminder, not the switch.
PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------------------------------------- sign-in
-- (from voter-list 0001; display_name dropped: Attendance does not use it, and less personal data is better)
CREATE TABLE users (
  id         TEXT PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (email NOT GLOB '*[A-Z]*' AND email COLLATE BINARY = trim(email, ' ' || char(9, 10, 11, 12, 13))),
  created_at INTEGER NOT NULL
);

-- A list is made first (below) and sessions point at it, so the list table comes before `sessions` in this file.

-- ----------------------------------------------------------------------------------------------------------- lists
-- One row per list Attendance works on. source 'snapshot': made from a signed Voter List snapshot. source 'upload': made from a sheet
-- the Organizer uploaded (no snapshot, no fingerprint: the pages say "uploaded by the Organizer, not verified by a Voter List").
-- The row is never deleted: an erased list keeps this row as a tombstone (so its link can answer "erased" and its audit chain still has a parent).
-- The erase blanks the free text of the row (name, country, created_by); id, source, source_list_id, verify_slug, tz_offset_min, created_at and erased_at stay.
CREATE TABLE att_lists (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  country        TEXT NOT NULL DEFAULT '',
  tz_offset_min  INTEGER NOT NULL DEFAULT 330 CHECK (tz_offset_min BETWEEN -720 AND 840),   -- minutes east of UTC
  source         TEXT NOT NULL CHECK (source IN ('snapshot','upload')),
  source_list_id TEXT,                                                                       -- the Voter List `listId` of a snapshot list
  verify_slug    TEXT NOT NULL UNIQUE CHECK (length(verify_slug) = 16 AND verify_slug NOT GLOB '*[^0-9a-f]*'),   -- the /attend/<link>, 16 hex
  created_by     TEXT NOT NULL,                                                              -- private code of the Organizer, never an e-mail ID
  created_at     INTEGER NOT NULL,
  erased_at      INTEGER,
  UNIQUE (id, source),
  CHECK ((source = 'snapshot') = (source_list_id IS NOT NULL))
) WITHOUT ROWID;
CREATE UNIQUE INDEX ux_att_lists_source_list ON att_lists(source_list_id) WHERE source_list_id IS NOT NULL;

-- A list is never deleted, an erase is final, and what names the list does not change.
-- (REPLACE guard: id, verify_slug and source_list_id are the unique constraints of this table; UNIQUE (id, source) is covered by id.)
CREATE TRIGGER trg_att_lists_no_replace BEFORE INSERT ON att_lists
WHEN EXISTS (SELECT 1 FROM att_lists WHERE id = NEW.id)
  OR EXISTS (SELECT 1 FROM att_lists WHERE verify_slug = NEW.verify_slug)
  OR (NEW.source_list_id IS NOT NULL AND EXISTS (SELECT 1 FROM att_lists WHERE source_list_id = NEW.source_list_id))
BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: att_lists.id, att_lists.verify_slug or att_lists.source_list_id'); END;
CREATE TRIGGER trg_att_lists_no_delete BEFORE DELETE ON att_lists
BEGIN SELECT RAISE(ABORT, 'a list is never deleted, only erased'); END;
CREATE TRIGGER trg_att_lists_fixed BEFORE UPDATE ON att_lists
WHEN NEW.id <> OLD.id OR NEW.source <> OLD.source OR NEW.source_list_id IS NOT OLD.source_list_id OR NEW.verify_slug <> OLD.verify_slug
  OR OLD.erased_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'a list keeps its identity, and an erased list stays erased and is not edited any more'); END;

-- kind 'staff': signed in by e-mail code, list_id NULL (the person may work on several lists)
-- kind 'member': signed in through one list's /attend link; sees only the rows of that e-mail on that list
-- (the cookies are `att` for staff and `attm` for members, so Voter List's cookies are never accepted; that is A6)
CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,                        -- sha256 of the token, never the token
  kind       TEXT NOT NULL CHECK (kind IN ('staff','member')),
  email      TEXT NOT NULL COLLATE NOCASE CHECK (email NOT GLOB '*[A-Z]*' AND email COLLATE BINARY = trim(email, ' ' || char(9, 10, 11, 12, 13))),
  list_id    TEXT REFERENCES att_lists(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK ((kind = 'member') = (list_id IS NOT NULL))
);
CREATE INDEX idx_sessions_list ON sessions(list_id);

CREATE TABLE otp_codes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL COLLATE NOCASE CHECK (email NOT GLOB '*[A-Z]*' AND email COLLATE BINARY = trim(email, ' ' || char(9, 10, 11, 12, 13))),
  purpose    TEXT NOT NULL CHECK (purpose IN ('staff','member')),
  list_id    TEXT,
  code_hash  TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  used_at    INTEGER
);
CREATE INDEX idx_otp_lookup ON otp_codes(email, purpose, list_id, id);

-- A key must be a code, never an e-mail address (voter-list built keys like `otp-email:<address>`; that held a person's address
-- for a day). The trigger makes the rule the database's, so the Organizer erase has no address in rate_hits to find.
CREATE TABLE rate_hits (
  k  TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX idx_rate_hits ON rate_hits(k, ts);
CREATE INDEX idx_rate_hits_ts ON rate_hits(ts);                -- for the clean-up of old rows (voter-list 0006)
CREATE TRIGGER trg_rate_hits_no_email BEFORE INSERT ON rate_hits
WHEN instr(NEW.k, '@') > 0
BEGIN SELECT RAISE(ABORT, 'a rate-limit key must not hold an e-mail address'); END;
CREATE TRIGGER trg_rate_hits_no_email_upd BEFORE UPDATE ON rate_hits
WHEN instr(NEW.k, '@') > 0
BEGIN SELECT RAISE(ABORT, 'a rate-limit key must not hold an e-mail address'); END;

-- list_id is new (voter-list had none): a mail about one list is tied to it, so the erase can remove it. NULL = staff sign-in mail.
-- The schema cannot force list_id on a member sign-in code mail (kind is free text and the kinds belong to A6). So the erase also removes a
-- mail with list_id NULL that is addressed to a person of the erased list and is not active staff of another list (src/erase.ts), and A6 sets list_id on every member code mail (src/auth.ts).
CREATE TABLE mail_outbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  to_addr    TEXT NOT NULL COLLATE NOCASE CHECK (to_addr NOT GLOB '*[A-Z]*' AND to_addr COLLATE BINARY = trim(to_addr, ' ' || char(9, 10, 11, 12, 13))),
  subject    TEXT NOT NULL,
  body       TEXT NOT NULL,
  kind       TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('queued','sent','failed','capped')),
  created_at INTEGER NOT NULL,
  list_id    TEXT REFERENCES att_lists(id)
);
CREATE INDEX idx_mail_outbox_list ON mail_outbox(list_id);

-- An erased list takes no new row with an address, and no row can be moved or changed onto it: BEFORE INSERT and BEFORE UPDATE triggers on every
-- table that carries a list_id and holds an address (sessions, otp_codes, mail_outbox here; memberships in 0002; the att_* tables below).
-- audit_entries is the one table that still accepts rows for an erased list: it holds no address (trigger below). A row with list_id NULL is never
-- refused: a late mail without list_id cannot be tied to a list by the database.
CREATE TRIGGER trg_sessions_erased_ins BEFORE INSERT ON sessions
WHEN NEW.list_id IS NOT NULL AND (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_sessions_erased_upd BEFORE UPDATE ON sessions
WHEN NEW.list_id IS NOT NULL AND (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_otp_codes_erased_ins BEFORE INSERT ON otp_codes
WHEN NEW.list_id IS NOT NULL AND (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_otp_codes_erased_upd BEFORE UPDATE ON otp_codes
WHEN NEW.list_id IS NOT NULL AND (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_mail_outbox_erased_ins BEFORE INSERT ON mail_outbox
WHEN NEW.list_id IS NOT NULL AND (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_mail_outbox_erased_upd BEFORE UPDATE ON mail_outbox
WHEN NEW.list_id IS NOT NULL AND (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;

-- ----------------------------------------------------------------------------------------------------------- audit trail
-- One signed hash chain per list (eid = list_id), with Attendance's own SIGNING_KEY and PEPPER. Entries are never changed or deleted,
-- not even by the erase. They hold private codes (HMAC of the e-mail ID with the PEPPER), counts, fingerprints and ids; never an
-- e-mail ID, phone number or name. src/vendor/log.ts refuses a payload with a whole e-mail or phone number, and the trigger below
-- is a second line for e-mail (in entry_json and in type). verifyAudit in src/audit.ts checks that the ts and type columns equal the signed entry. Names are kept out by what the callers write (a test fails if a seeded name reaches the chain).
CREATE TABLE audit_entries (
  list_id    TEXT NOT NULL REFERENCES att_lists(id),
  seq        INTEGER NOT NULL,
  ts         INTEGER NOT NULL,
  type       TEXT NOT NULL,
  hash       TEXT NOT NULL,
  sig        TEXT NOT NULL,
  entry_json TEXT NOT NULL,
  PRIMARY KEY (list_id, seq)
) WITHOUT ROWID;
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_entries BEGIN SELECT RAISE(ABORT, 'audit trail is append-only'); END;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_entries BEGIN SELECT RAISE(ABORT, 'audit trail is append-only'); END;
CREATE TRIGGER trg_audit_no_email BEFORE INSERT ON audit_entries
WHEN instr(NEW.entry_json, '@') > 0 OR instr(NEW.type, '@') > 0
BEGIN SELECT RAISE(ABORT, 'the audit trail must not hold an e-mail address'); END;
-- REPLACE guard (the primary key is the only unique constraint). The text names table and key: src/audit.ts looks for them to retry a collision.
CREATE TRIGGER trg_audit_no_replace BEFORE INSERT ON audit_entries
WHEN EXISTS (SELECT 1 FROM audit_entries WHERE list_id = NEW.list_id AND seq = NEW.seq)
BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: audit_entries.list_id, audit_entries.seq'); END;

-- a write-only "assertion" that aborts a whole D1 batch (from voter-list 0004): an INSERT INTO guard_assert placed right after an
-- UPDATE ... WHERE status = 'open' turns "someone else got there first" into a clean rollback of everything in the batch.
CREATE VIEW guard_assert AS SELECT 1 AS ok, '' AS why;
CREATE TRIGGER trg_guard_assert INSTEAD OF INSERT ON guard_assert
WHEN NEW.ok IS NOT 1
BEGIN SELECT RAISE(ABORT, 'guard_failed:' || IFNULL(NEW.why, '') || '::end'); END;

-- ----------------------------------------------------------------------------------------------------------- snapshots (and uploads)
-- One row per snapshot imported (source 'snapshot') or per sheet uploaded (source 'upload') for a list. A session runs on exactly one of
-- these, and its people rows stay as they were when a newer snapshot arrives (PLAN-AT1 M7). An upload has no fingerprint.
-- Nothing personal is stored here (the Organizer's e-mail ID, `issuedTo`, is checked on import and not kept).
CREATE TABLE att_snapshots (
  id                   TEXT PRIMARY KEY,
  list_id              TEXT NOT NULL REFERENCES att_lists(id),
  seq                  INTEGER NOT NULL CHECK (seq >= 1),                    -- 1, 2, 3 ... per list
  source               TEXT NOT NULL CHECK (source IN ('snapshot','upload')),
  snapshot_version     INTEGER CHECK (snapshot_version IN (1,2,3)),
  as_of                TEXT CHECK (as_of GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  snapshot_fingerprint TEXT CHECK (length(snapshot_fingerprint) = 64 AND snapshot_fingerprint NOT GLOB '*[^0-9a-f]*'),
  frozen_fingerprint   TEXT CHECK (length(frozen_fingerprint) = 64 AND frozen_fingerprint NOT GLOB '*[^0-9a-f]*'),   -- frozenList.fingerprint
  frozen_cutoff_at     INTEGER,                                                                                      -- frozenList.cutoffAt
  people_count         INTEGER NOT NULL CHECK (people_count >= 0),
  imported_by          TEXT NOT NULL,                                        -- private code, never an e-mail ID
  imported_at          INTEGER NOT NULL,
  FOREIGN KEY (list_id, source) REFERENCES att_lists(id, source),
  UNIQUE (list_id, seq),
  UNIQUE (list_id, id),
  UNIQUE (list_id, id, source),
  UNIQUE (list_id, snapshot_fingerprint),                                    -- a second import of the same file is the same row
  CHECK ((source = 'snapshot') = (snapshot_fingerprint IS NOT NULL AND snapshot_version IS NOT NULL AND as_of IS NOT NULL AND frozen_fingerprint IS NOT NULL))
) WITHOUT ROWID;

-- A snapshot row is never changed (fingerprints, as_of, people_count, seq ...): a session ran on it as it was.
-- REPLACE guard: id, (list_id, seq) and (list_id, snapshot_fingerprint) are the unique constraints; the other UNIQUEs are covered by id.
CREATE TRIGGER trg_att_snapshots_no_update BEFORE UPDATE ON att_snapshots
BEGIN SELECT RAISE(ABORT, 'a snapshot row is never changed'); END;
CREATE TRIGGER trg_att_snapshots_no_replace BEFORE INSERT ON att_snapshots
WHEN EXISTS (SELECT 1 FROM att_snapshots WHERE id = NEW.id)
  OR EXISTS (SELECT 1 FROM att_snapshots WHERE list_id = NEW.list_id AND seq = NEW.seq)
  OR (NEW.snapshot_fingerprint IS NOT NULL AND EXISTS (SELECT 1 FROM att_snapshots WHERE list_id = NEW.list_id AND snapshot_fingerprint = NEW.snapshot_fingerprint))
BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: att_snapshots.id, (list_id, seq) or (list_id, snapshot_fingerprint)'); END;

-- ----------------------------------------------------------------------------------------------------------- people
-- Everyone a snapshot or a sheet lists for one snapshot row. A snapshot is frozen, so a row is never changed; a new freeze is a new att_snapshots row.
--   from snapshot version 3 (docs/snapshot-v3.json of voter-list): emailId -> email_id, name -> name, unit -> unit, capacity -> capacity,
--     canAttend -> can_attend. Versions 1 and 2 have no name (name = ''). weight, dues, arrears and proxies are not read by Attendance.
--   from an uploaded sheet (src/vendor/importer.ts): unit, name, mobile, email (an e-mail ID and a name are required, as before).
--     A snapshot has no mobile number, so source 'snapshot' must have mobile = ''.
-- person_key = sha256(unit + "\n" + email_id) in hex (PLAN-AT1 M2, src/person.ts). It is the id the pages and marks use.
CREATE TABLE att_people (
  list_id      TEXT NOT NULL,
  snapshot_id  TEXT NOT NULL,
  person_key   TEXT NOT NULL CHECK (length(person_key) = 64 AND person_key NOT GLOB '*[^0-9a-f]*'),
  source       TEXT NOT NULL CHECK (source IN ('snapshot','upload')),
  unit         TEXT NOT NULL CHECK (length(unit) > 0),
  unit_key     TEXT NOT NULL CHECK (length(unit_key) > 0),
  email_id     TEXT NOT NULL CHECK (instr(email_id, '@') > 1 AND email_id = lower(email_id) AND email_id COLLATE BINARY = trim(email_id, ' ' || char(9, 10, 11, 12, 13))),
  name         TEXT NOT NULL DEFAULT '',
  capacity     TEXT CHECK (capacity IN ('Owner','Co-owner','Tenant','Member')),
  mobile       TEXT NOT NULL DEFAULT '',
  can_attend   INTEGER NOT NULL DEFAULT 1 CHECK (can_attend IN (0,1)),
  PRIMARY KEY (snapshot_id, person_key),
  FOREIGN KEY (list_id, snapshot_id, source) REFERENCES att_snapshots(list_id, id, source),
  UNIQUE (list_id, snapshot_id, person_key),
  UNIQUE (snapshot_id, unit_key, email_id),
  CHECK (source = 'upload' OR mobile = '')
) WITHOUT ROWID;
CREATE INDEX idx_att_people_email ON att_people(list_id, email_id);
-- REPLACE guard: (snapshot_id, person_key) and (snapshot_id, unit_key, email_id) are the unique constraints (the third UNIQUE is covered by the first).
CREATE TRIGGER trg_att_people_no_replace BEFORE INSERT ON att_people
WHEN EXISTS (SELECT 1 FROM att_people WHERE snapshot_id = NEW.snapshot_id AND person_key = NEW.person_key)
  OR EXISTS (SELECT 1 FROM att_people WHERE snapshot_id = NEW.snapshot_id AND unit_key = NEW.unit_key AND email_id = NEW.email_id)
BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: att_people.snapshot_id, att_people.person_key or (snapshot_id, unit_key, email_id)'); END;

-- ----------------------------------------------------------------------------------------------------------- sessions
-- (from voter-list 0009 + 0011) title 2..80 letters by trigger, as 0011 did; society_id -> list_id; new snapshot_id.
CREATE TABLE att_sessions (
  id           TEXT PRIMARY KEY,
  list_id      TEXT NOT NULL,
  snapshot_id  TEXT NOT NULL,
  title        TEXT NOT NULL CHECK (length(title) >= 2),
  starts_at    INTEGER NOT NULL,                                   -- UTC ms
  place        TEXT NOT NULL DEFAULT '',
  mode         TEXT NOT NULL CHECK (mode IN ('in_person','online','offline')),
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by   TEXT NOT NULL,                                      -- private code, never an e-mail ID
  created_at   INTEGER NOT NULL,
  closed_at    INTEGER,
  FOREIGN KEY (list_id, snapshot_id) REFERENCES att_snapshots(list_id, id),
  UNIQUE (id, list_id, snapshot_id)
) WITHOUT ROWID;
CREATE INDEX idx_att_sessions_list ON att_sessions(list_id, starts_at);

-- Session titles are at most 80 letters (voter-list 0011).
CREATE TRIGGER trg_att_sessions_title_ins BEFORE INSERT ON att_sessions
WHEN length(NEW.title) > 80
BEGIN SELECT RAISE(ABORT, 'session title is at most 80 letters'); END;
CREATE TRIGGER trg_att_sessions_title_upd BEFORE UPDATE OF title ON att_sessions
WHEN length(NEW.title) > 80
BEGIN SELECT RAISE(ABORT, 'session title is at most 80 letters'); END;
-- A session never moves to another list or snapshot (marks hang on that pair).
CREATE TRIGGER trg_att_sessions_fixed BEFORE UPDATE ON att_sessions
WHEN NEW.id <> OLD.id OR NEW.list_id <> OLD.list_id OR NEW.snapshot_id <> OLD.snapshot_id
BEGIN SELECT RAISE(ABORT, 'a session keeps its list and snapshot'); END;
-- A closed session is final: not reopened, nothing on it edited. (Closing is the UPDATE that sets status = 'closed' on an open one.)
CREATE TRIGGER trg_att_sessions_closed_final BEFORE UPDATE ON att_sessions
WHEN OLD.status = 'closed'
BEGIN SELECT RAISE(ABORT, 'a closed session is final'); END;
-- REPLACE guard: the id is the only unique constraint (UNIQUE (id, list_id, snapshot_id) is covered by it).
CREATE TRIGGER trg_att_sessions_no_replace BEFORE INSERT ON att_sessions
WHEN EXISTS (SELECT 1 FROM att_sessions WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: att_sessions.id'); END;

-- ----------------------------------------------------------------------------------------------------------- marks
-- One row per person per session: the database refuses a second one, whatever the code does.
-- The two composite foreign keys tie a mark to a session AND a person of the same list and the same snapshot.
CREATE TABLE att_marks (
  session_id    TEXT NOT NULL,
  list_id       TEXT NOT NULL,
  snapshot_id   TEXT NOT NULL,
  person_key    TEXT NOT NULL,
  method        TEXT NOT NULL CHECK (method IN ('email','organizer')),   -- email = the person signed in with a code sent to the e-mail ID
  marked_by     TEXT NOT NULL,                                           -- private code of whoever marked it (never an e-mail ID)
  marked_at     INTEGER NOT NULL,
  unit_at_mark  TEXT NOT NULL,                                           -- the flat the person was in when marked (voter-list 0015, now NOT NULL from the start)
  PRIMARY KEY (session_id, person_key),
  FOREIGN KEY (session_id, list_id, snapshot_id) REFERENCES att_sessions(id, list_id, snapshot_id),
  FOREIGN KEY (list_id, snapshot_id, person_key) REFERENCES att_people(list_id, snapshot_id, person_key)
) WITHOUT ROWID;
-- One person marks themselves once per session (voter-list 0012). A mark made by e-mail code keeps the private code of the e-mail ID in
-- `marked_by`, so one code appears once per session among those marks. Marks by the Organizer or a co-organizer are not held to this.
CREATE UNIQUE INDEX ux_att_marks_one_self_mark ON att_marks(session_id, marked_by) WHERE method = 'email';

-- Append-only (voter-list 0009). The one exception to "never deleted" is an erased list (0010); the purge exceptions of 0013 and 0014
-- are gone because a snapshot is frozen, so no person can be withdrawn from under a mark.
CREATE TRIGGER trg_att_marks_no_update BEFORE UPDATE ON att_marks BEGIN SELECT RAISE(ABORT, 'attendance marks are append-only'); END;
CREATE TRIGGER trg_att_marks_no_delete BEFORE DELETE ON att_marks
WHEN (SELECT erased_at FROM att_lists WHERE id = OLD.list_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'attendance marks are append-only'); END;
-- REPLACE guard: (session_id, person_key) and the one-self-mark index are the unique constraints.
CREATE TRIGGER trg_att_marks_no_replace BEFORE INSERT ON att_marks
WHEN EXISTS (SELECT 1 FROM att_marks WHERE session_id = NEW.session_id AND person_key = NEW.person_key)
  OR (NEW.method = 'email' AND EXISTS (SELECT 1 FROM att_marks WHERE session_id = NEW.session_id AND marked_by = NEW.marked_by AND method = 'email'))
BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: att_marks.session_id, att_marks.person_key or att_marks.marked_by'); END;
-- The flat on the mark is the person's flat on the snapshot the session runs on.
CREATE TRIGGER trg_att_marks_unit BEFORE INSERT ON att_marks
WHEN NEW.unit_at_mark <> (SELECT unit FROM att_people WHERE list_id = NEW.list_id AND snapshot_id = NEW.snapshot_id AND person_key = NEW.person_key)
BEGIN SELECT RAISE(ABORT, 'the flat on a mark is the flat of that person on the snapshot'); END;

-- ----------------------------------------------------------------------------------------------------------- erase (decision D6)
-- Rows of a list are deleted only after att_lists.erased_at is set. The same switch stops anything new being written to an erased list.
CREATE TRIGGER trg_att_snapshots_no_delete BEFORE DELETE ON att_snapshots
WHEN (SELECT erased_at FROM att_lists WHERE id = OLD.list_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'snapshots are kept until the list is erased'); END;
CREATE TRIGGER trg_att_people_no_delete BEFORE DELETE ON att_people
WHEN (SELECT erased_at FROM att_lists WHERE id = OLD.list_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'people are kept until the list is erased'); END;
CREATE TRIGGER trg_att_people_no_update BEFORE UPDATE ON att_people BEGIN SELECT RAISE(ABORT, 'a snapshot is frozen: its people are never changed'); END;
CREATE TRIGGER trg_att_sessions_no_delete BEFORE DELETE ON att_sessions
WHEN (SELECT erased_at FROM att_lists WHERE id = OLD.list_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'sessions are kept until the list is erased'); END;

CREATE TRIGGER trg_att_snapshots_erased_ins BEFORE INSERT ON att_snapshots
WHEN (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_att_people_erased_ins BEFORE INSERT ON att_people
WHEN (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_att_sessions_erased_ins BEFORE INSERT ON att_sessions
WHEN (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_att_marks_erased_ins BEFORE INSERT ON att_marks
WHEN (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
