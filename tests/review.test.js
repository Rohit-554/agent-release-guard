import assert from "node:assert/strict";
import test from "node:test";
import { mergeDefaults } from "../src/config.js";
import { review, scanReview } from "../src/review.js";
import { commit, makeRepo, write } from "./helpers.js";

const config = (extra = {}) => mergeDefaults({ schemaVersion: 1, ...extra });

test("built-in rules cover auth, migrations, deploy config and destructive SQL", () => {
  const notes = review({
    config: config(),
    files: ["src/auth/session.js", "db/migrations/002.sql", ".github/workflows/ci.yml"],
    lines: [{ file: "db/migrations/002.sql", line: 3, text: "DROP TABLE users;" }],
  });
  assert.deepEqual(notes.map((note) => note.id).sort(), ["RG-REVIEW-AUTH", "RG-REVIEW-DEPLOY", "RG-REVIEW-MIGRATION", "RG-REVIEW-SQL"]);
});

test("custom rules report their own id and message; defaults can be removed", () => {
  const notes = review({
    config: config({ review: { defaults: false, rules: [{ id: "billing", paths: ["billing/**"], message: "Billing changed: ask finance.", severity: "high" }] } }),
    files: ["billing/invoice.js", "db/migrations/1.sql"],
    lines: [],
  });
  assert.deepEqual(notes, [{ id: "billing", severity: "high", file: "billing/invoice.js", message: "Billing changed: ask finance." }]);
});

test("scanReview reads committed and working changes", () => {
  const repo = makeRepo();
  const base = commit(repo, { "a.js": "1\n" });
  commit(repo, { "src/middleware.js": "export {};\n" });
  assert.deepEqual(scanReview({ repo, base, config: config() }).notes.map((note) => note.id), ["RG-REVIEW-AUTH"]);
  write(repo, { "db/migrations/3.sql": "TRUNCATE TABLE logs;\n" });
  const working = scanReview({ repo, base, scope: "working", config: config() });
  assert.deepEqual(working.notes.map((note) => note.id), ["RG-REVIEW-AUTH", "RG-REVIEW-MIGRATION", "RG-REVIEW-SQL"]);
});
