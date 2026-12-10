import assert from "node:assert/strict";
import test from "node:test";
import { mergeDefaults } from "../src/config.js";
import { exitCode, formatCheck, resolveBase, runChecks, selectChecks } from "../src/runner.js";
import { commit, fake, makeRepo, sh } from "./helpers.js";

test("all respects toggles, an explicit name does not", () => {
  const config = mergeDefaults({ schemaVersion: 1, checks: { audit: false } });
  assert.deepEqual(selectChecks("all", config).filter((item) => item.skip).map((item) => item.name), ["audit", "tests"]);
  assert.deepEqual(selectChecks("audit", config), [{ name: "audit", skip: false }]);
  assert.throws(() => selectChecks("lint", config), /Unknown check "lint"/);
});

test("exit codes: pass 0, fail 1, incomplete 2", () => {
  assert.equal(exitCode([{ status: "pass" }, { status: "skipped" }]), 0);
  assert.equal(exitCode([{ status: "pass" }, { status: "fail" }]), 1);
  assert.equal(exitCode([{ status: "fail" }, { status: "incomplete" }]), 2);
});

test("a check that throws is incomplete and skipped checks do not run", () => {
  const repo = makeRepo();
  commit(repo, { "a.js": `const k = "${fake.githubToken()}";\n` });
  const config = mergeDefaults({ schemaVersion: 1, checks: { forbidden: false } });
  const results = runChecks(selectChecks("secrets,audit", config).concat({ name: "forbidden", skip: true }), { repo, config });
  assert.deepEqual(results.map((item) => item.status), ["fail", "incomplete", "skipped"]);
  assert.equal(exitCode(results), 2);
  assert.match(formatCheck(results[1]), /could not complete \(package-lock\.json is missing.*This is not a pass/);
});

test("resolveBase prefers the upstream, then the fork point from the base branch", () => {
  const remote = makeRepo();
  const first = commit(remote, { "a.txt": "1\n" });
  const repo = makeRepo();
  sh(repo, "remote", "add", "origin", remote);
  sh(repo, "fetch", "-q", "origin");
  sh(repo, "checkout", "-q", "-b", "feature", "origin/main");
  commit(repo, { "b.txt": "2\n" });
  assert.equal(resolveBase(repo, mergeDefaults({ schemaVersion: 1 })), first);
  assert.equal(resolveBase(makeRepo(), mergeDefaults({ schemaVersion: 1 })), null);
});
