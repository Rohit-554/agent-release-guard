import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DEFAULTS, loadConfig, matchesGlob, mergeDefaults, saveConfig, stripDefaults, validateConfig } from "../src/config.js";

const tempRepo = () => mkdtempSync(path.join(tmpdir(), "rg-config-"));

test("a missing policy file loads the defaults", () => {
  const config = loadConfig(tempRepo());
  assert.deepEqual(config.checks, DEFAULTS.checks);
  assert.equal(config.baseBranch, "main");
});

test("an empty policy is valid", () => {
  assert.deepEqual(validateConfig({ schemaVersion: 1 }), []);
});

test("schemaVersion must be 1", () => {
  assert.match(validateConfig({ schemaVersion: 2 }).join(), /schemaVersion/);
});

test("an invalid secret pattern names the rule", () => {
  const errors = validateConfig({ schemaVersion: 1, secrets: { rules: [{ id: "acme-key", name: "Acme", pattern: "acme_[" }] } });
  assert.match(errors.join(), /acme-key.*not a valid regular expression/);
});

test("an unknown check lists the valid ones", () => {
  const errors = validateConfig({ schemaVersion: 1, checks: { lint: true } });
  assert.match(errors.join(), /checks\.lint is not a check; use secrets, forbidden, audit, tests/);
});

test("allow entries and audit exceptions need a reason", () => {
  assert.match(validateConfig({ schemaVersion: 1, forbidden: { allow: [{ path: "a.js", value: "x" }] } }).join(), /allow\[0\]/);
  assert.match(validateConfig({ schemaVersion: 1, audit: { exceptions: [{ id: "GHSA-1", reason: "r", expires: "soon" }] } }).join(), /expires/);
});

test("tests.dirs cannot leave the repository", () => {
  assert.match(validateConfig({ schemaVersion: 1, tests: { dirs: ["../other"] } }).join(), /tests\.dirs/);
});

test("stripDefaults keeps only what the user changed", () => {
  const config = mergeDefaults({ schemaVersion: 1, checks: { audit: false }, forbidden: { hosts: ["example.com"] } });
  assert.deepEqual(stripDefaults(config), { schemaVersion: 1, checks: { audit: false }, forbidden: { hosts: ["example.com"] } });
});

test("saveConfig refuses an invalid policy and writes a valid one", () => {
  const repo = tempRepo();
  const file = path.join(repo, "release-guard.config.json");
  writeFileSync(file, "{}\n");
  assert.equal(saveConfig(repo, { schemaVersion: 1, audit: { severity: "urgent" } }).ok, false);
  assert.equal(readFileSync(file, "utf8"), "{}\n");
  assert.equal(saveConfig(repo, { schemaVersion: 1, baseBranch: "develop" }).ok, true);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { schemaVersion: 1, baseBranch: "develop" });
});

test("loadConfig reports invalid JSON", () => {
  const repo = tempRepo();
  writeFileSync(path.join(repo, "release-guard.config.json"), "{ nope");
  assert.throws(() => loadConfig(repo), /not valid JSON/);
});

test("glob matching", () => {
  assert.ok(matchesGlob("src/app/page.js", "src/**"));
  assert.ok(matchesGlob("a/b/c.test.js", "**/*.test.*"));
  assert.ok(matchesGlob("README.md", "**/*.md"));
  assert.ok(!matchesGlob("src/app.js", "*.js"));
  assert.ok(matchesGlob("anything/at/all", "**"));
});
