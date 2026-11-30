-- 0003: the self-mark window as a setting (AT-4). Additive only: four nullable columns, nothing is rewritten, no table is rebuilt, no trigger changes.
-- A voter can mark themselves in an online session from `self_early_min` minutes before its start until `self_late_min` minutes after it.
--   * NULL means "not set here". A session's value wins; if it has none, the list's value is used; if the list has none, the built-in default
--     (15 minutes before, 720 minutes = 12 hours after) is used, so every session made before this file behaves exactly as it did.
--   * The bounds are checked by the server (src/attendance.ts WINDOW_BOUNDS) and again here, so a row written another way cannot hold a value the server would refuse.
--   * Existing rules still hold: a closed session is final (trg_att_sessions_closed_final), an erased list is not edited (trg_att_lists_fixed).
-- No personal data is held in these columns, so the erase has nothing to remove for them.
ALTER TABLE att_lists ADD COLUMN self_early_min INTEGER CHECK (self_early_min IS NULL OR self_early_min BETWEEN 0 AND 1440);
ALTER TABLE att_lists ADD COLUMN self_late_min INTEGER CHECK (self_late_min IS NULL OR self_late_min BETWEEN 15 AND 2880);
ALTER TABLE att_sessions ADD COLUMN self_early_min INTEGER CHECK (self_early_min IS NULL OR self_early_min BETWEEN 0 AND 1440);
ALTER TABLE att_sessions ADD COLUMN self_late_min INTEGER CHECK (self_late_min IS NULL OR self_late_min BETWEEN 15 AND 2880);
