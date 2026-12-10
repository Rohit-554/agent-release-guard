import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { mergeDefaults } from "../src/config.js";
import { WORKFLOW_FILE, generateWorkflow, workflowStatus, writeWorkflow } from "../src/workflow.js";
import { makeRepo, write } from "./helpers.js";

test("one job per enabled check, pinned to the ref, no path filters", () => {
  const yaml = generateWorkflow(mergeDefaults({ schemaVersion: 1, baseBranch: "develop" }), { ref: "v9.9.9" });
  assert.match(yaml, /^ {2}secret-scan:$/m);
  assert.match(yaml, /^ {2}forbidden-values:$/m);
  assert.match(yaml, /^ {2}dependency-audit:$/m);
  assert.doesNotMatch(yaml, /required-tests/);
  assert.match(yaml, /Rohit-554\/agent-release-guard@v9\.9\.9/);
  assert.match(yaml, /branches: \[develop\]/);
  assert.doesNotMatch(yaml, /paths:/);
});

test("only the secret scan when only secrets is on", () => {
  const yaml = generateWorkflow(mergeDefaults({ schemaVersion: 1, checks: { forbidden: false, audit: false } }));
  assert.deepEqual(yaml.match(/^ {2}[a-z]+-[a-z]+:$/gm), ["  secret-scan:"]);
});

test("every check off is an error", () => {
  assert.throws(() => generateWorkflow(mergeDefaults({ schemaVersion: 1, checks: { secrets: false, forbidden: false, audit: false } })), /nothing to run/);
});

test("never overwrites a hand-written workflow; regenerates only with force", () => {
  const repo = makeRepo();
  const config = mergeDefaults({ schemaVersion: 1 });
  assert.equal(workflowStatus(repo), "missing");
  assert.equal(writeWorkflow(repo, config).ok, true);
  assert.equal(workflowStatus(repo), "generated");
  assert.equal(writeWorkflow(repo, config).ok, false);
  assert.equal(writeWorkflow(repo, config, { force: true }).ok, true);
  write(repo, { [WORKFLOW_FILE]: "name: mine\n" });
  assert.equal(writeWorkflow(repo, config, { force: true }).ok, false);
  assert.equal(readFileSync(path.join(repo, WORKFLOW_FILE), "utf8"), "name: mine\n");
});
