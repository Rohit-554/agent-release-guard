import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { commit, fake, makeRepo, write } from "./helpers.js";

const BIN = fileURLToPath(new URL("../bin/release-guard.js", import.meta.url));

export function cli(repo, ...args) {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const result = spawnSync(process.execPath, [BIN, ...args], { cwd: repo, encoding: "utf8", env });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

test("help and version", () => {
  const repo = makeRepo();
  assert.match(cli(repo, "--help").out, /Usage:/);
  assert.match(cli(repo, "--version").out, /^\d+\.\d+\.\d+/);
  assert.equal(cli(repo, "nope").code, 2);
});

test("check exits 0 on a clean repository and 1 on a secret", () => {
  const repo = makeRepo();
  commit(repo, { "a.js": "export {};\n" });
  assert.equal(cli(repo, "check", "secrets,forbidden", "--full").code, 0);
  write(repo, { "b.js": `const t = "${fake.githubToken()}";\n` });
  const result = cli(repo, "check", "secrets", "--full");
  assert.equal(result.code, 1);
  assert.match(result.out, /RG-SECRET-001\/github-token\] b\.js:1/);
  assert.ok(!result.out.includes(fake.githubToken()));
});

test("check all skips checks the policy turns off and reports JSON", () => {
  const repo = makeRepo();
  commit(repo, { "release-guard.config.json": JSON.stringify({ schemaVersion: 1, checks: { audit: false } }) });
  const result = cli(repo, "check", "all", "--full", "--format", "json");
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(JSON.parse(result.out).map((item) => item.status), ["pass", "pass", "skipped", "skipped"]);
});

test("check without a base asks for --base or --full", () => {
  const repo = makeRepo();
  commit(repo, { "a.js": "1\n" });
  const result = cli(repo, "check", "secrets");
  assert.equal(result.code, 2);
  assert.match(result.err, /--full/);
});

test("an invalid policy stops with exit 2", () => {
  const repo = makeRepo();
  commit(repo, { "release-guard.config.json": JSON.stringify({ schemaVersion: 1, checks: { lint: true } }) });
  const result = cli(repo, "check", "all", "--full");
  assert.equal(result.code, 2);
  assert.match(result.err, /checks\.lint is not a check/);
});

test("init writes a starter policy once", () => {
  const repo = makeRepo();
  commit(repo, { "a.js": "1\n" });
  assert.equal(cli(repo, "init").code, 0);
  assert.deepEqual(JSON.parse(readFileSync(path.join(repo, "release-guard.config.json"), "utf8")), { schemaVersion: 1, baseBranch: "main", checks: { audit: false } });
  assert.equal(cli(repo, "init").code, 2);
});

test("scan exits 0 even with high notes", () => {
  const repo = makeRepo();
  commit(repo, { "a.js": "1\n" });
  write(repo, { "src/auth/login.js": "export {};\n" });
  const result = cli(repo, "scan", "--scope", "all");
  assert.equal(result.code, 0);
  assert.match(result.out, /RG-REVIEW-AUTH/);
});
