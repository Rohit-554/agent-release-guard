import assert from "node:assert/strict";
import test from "node:test";
import { mergeDefaults } from "../src/config.js";
import { requiredTestFiles, scanTests } from "../src/checks/tests.js";
import { makeRepo, write } from "./helpers.js";

const config = mergeDefaults({ schemaVersion: 1, tests: { dirs: ["tests/security"] } });

test("an empty folder fails with a clear message", () => {
  const repo = makeRepo();
  const [finding] = scanTests({ repo, config });
  assert.equal(finding.id, "RG-TESTS-001");
  assert.match(finding.message, /No required tests found in tests\/security/);
});

test("finds nested test files and ignores helpers", () => {
  const repo = makeRepo();
  write(repo, { "tests/security/a.test.js": "", "tests/security/deep/b.test.mjs": "", "tests/security/helper.js": "" });
  assert.deepEqual(requiredTestFiles(repo, ["tests/security"]), ["tests/security/a.test.js", "tests/security/deep/b.test.mjs"]);
});

test("a passing suite passes and a failing one reports its output", () => {
  const repo = makeRepo();
  write(repo, { "tests/security/ok.test.js": "import test from 'node:test';\ntest('ok', () => {});\n" });
  assert.deepEqual(scanTests({ repo, config }), []);
  write(repo, { "tests/security/bad.test.js": "import test from 'node:test';\ntest('tenant A cannot read tenant B', () => { throw new Error('leak'); });\n" });
  const [finding] = scanTests({ repo, config });
  assert.equal(finding.id, "RG-TESTS-002");
  assert.match(finding.details, /tenant A cannot read tenant B/);
});
