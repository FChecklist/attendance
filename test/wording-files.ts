// Not a test file (A10). The files the wording scans read, written out one by one (PLAN-AT1 section 5, row A10: "the scan can only get weaker with fewer files, so pin the list").
// test/wording.test.ts checks that this list is EXACTLY what the folders hold (apart from the three library files and the Hindi file, which have their own rule), so a file that is
// added, renamed or removed fails there until someone decides on purpose whether the scan reads it.

/**
 * The AT-2 / AT-3 libraries. They have no route, no storage and no screen (README, KNOWLEDGE.md), and their messages go to the program that calls the library, which writes "your rules" about the
 * caller's own rules on purpose (src/params.ts, src/quorum.ts). They are NOT read by the my / mine / your / yours scans. wording.test.ts checks that no file the server or the pages use imports them.
 */
export const LIBRARY_FILES: readonly string[] = ["src/checkin.ts", "src/params.ts", "src/quorum.ts"];

/** Every other file under src/ (the vendored copies included): these build the texts the pages show. */
export const SCANNED_SRC: readonly string[] = [
  "src/attendance.ts", "src/audit.ts", "src/auth.ts", "src/canonical.ts", "src/db-sqlite.ts", "src/db.ts", "src/erase.ts", "src/error-messages.ts", "src/errors.ts", "src/index.ts", "src/intake.ts",
  "src/mail.ts", "src/mode.ts", "src/outbound.ts", "src/person.ts", "src/roster.ts", "src/router.ts", "src/snapshot.ts", "src/team.ts", "src/template.ts", "src/time.ts", "src/types.ts",
  "src/vendor/canonical.ts", "src/vendor/crypto.ts", "src/vendor/csv.ts", "src/vendor/importer.ts", "src/vendor/log.ts", "src/vendor/masking.ts", "src/vendor/model.ts", "src/vendor/text.ts", "src/vendor/xlsx.ts", "src/vendor/zip.ts", "src/verify-counts.ts",
];
export const SCANNED_OTHER_TS: readonly string[] = ["functions/api/[[path]].ts", "dev.ts", "scripts/build-pages.ts", "scripts/check-emails.ts", "scripts/check-no-cross-imports.ts", "scripts/check-vendor.ts", "scripts/gen-dev-vars.ts", "scripts/lib.ts", "scripts/write-vendor-lock.ts"];
/** The scripts of the pages (the Hindi file is not here: its keys are English text, scanned by its own test). */
export const SCANNED_PAGE_JS: readonly string[] = ["public/assets/attend.js", "public/assets/attendance.js", "public/assets/i18n.js", "public/assets/steps.js", "public/assets/ui.js"];
export const HINDI_FILE = "public/assets/lang/hi.js";
export const PAGES_HTML: readonly string[] = ["public/attend/index.html", "public/attendance/index.html"];
/** The JSON files served as they are (the release notes are read by people). */
export const PAGES_JSON: readonly string[] = ["public/version.json"];

/** Every script the my / mine / your / yours scan of the code reads. */
export const SCANNED_CODE: readonly string[] = [...SCANNED_SRC, ...SCANNED_OTHER_TS, ...SCANNED_PAGE_JS];
