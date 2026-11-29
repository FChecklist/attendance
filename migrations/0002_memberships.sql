-- Attendance: who works on a list (staff only; a voter is not a membership: a voter is a row of att_people matched by e-mail ID).
-- Roles are the three-role subset of PLAN-AT1 2a without the voter: organizer (setup, close, full view, export, co-organizers) and
-- co-organizer (mark, limited view). The Hosts of a Voter List list are not visible here; the Organizer invites co-organizers again (D4).
-- (from voter-list 0001 `memberships`; society_id -> list_id, role 'officer' -> 'co-organizer', invited_by is a private code, not an e-mail ID.)
-- Foreign keys must be ON for the connection (src/db-sqlite.ts sets it; D1 always enforces them). A PRAGMA inside a migration transaction is a no-op in plain SQLite, so this line is a reminder, not the switch.
PRAGMA foreign_keys = ON;

CREATE TABLE memberships (
  list_id    TEXT NOT NULL REFERENCES att_lists(id),
  email      TEXT NOT NULL COLLATE NOCASE CHECK (email NOT GLOB '*[A-Z]*' AND email COLLATE BINARY = trim(email, ' ' || char(9, 10, 11, 12, 13))),   -- one normal form: see the note on addresses in 0001_core.sql
  role       TEXT NOT NULL CHECK (role IN ('organizer','co-organizer')),
  status     TEXT NOT NULL CHECK (status IN ('active','removed')),
  invited_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, email)
);
CREATE INDEX idx_memberships_email ON memberships(email);
-- A list has at most one active Organizer. A hand-over removes the old one in the same batch that adds the new one.
CREATE UNIQUE INDEX ux_memberships_one_organizer ON memberships(list_id) WHERE role = 'organizer' AND status = 'active';

CREATE TRIGGER trg_memberships_erased_ins BEFORE INSERT ON memberships
WHEN (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
CREATE TRIGGER trg_memberships_erased_upd BEFORE UPDATE ON memberships
WHEN (SELECT erased_at FROM att_lists WHERE id = NEW.list_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'this list was erased'); END;
