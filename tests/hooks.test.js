import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { HOOK_MARKER, installHook, reviewPush } from "../src/hooks/git-hook.js";
import { commit, fake, makeRepo, sh } from "./helpers.js";

function pushInput(repo, remoteSha = "0".repeat(40)) {
  return `refs/heads/main ${sh(repo, "rev-parse", "HEAD")} refs/heads/main ${remoteSha}\n`;
}

test("a push that adds a secret is stopped without printing it", () => {
  const repo = makeRepo();
  const base = commit(repo, { "a.js": "export {};\n" });
  commit(repo, { "a.js": `export const k = "${fake.githubToken()}";\n` });
  let output = "";
  const blocked = reviewPush({ repo, input: pushInput(repo, base), write: (text) => { output += text; } });
  assert.equal(blocked, true);
  assert.match(output, /Push stopped/);
  assert.ok(!output.includes(fake.githubToken()));
});

test("a clean push passes and a branch deletion is ignored", () => {
  const repo = makeRepo();
  const base = commit(repo, { "a.js": "export {};\n" });
  commit(repo, { "b.js": "export const b = 1;\n" });
  assert.equal(reviewPush({ repo, input: pushInput(repo, base), write: () => {} }), false);
  assert.equal(reviewPush({ repo, input: `(delete) ${"0".repeat(40)} refs/heads/old ${base}\n`, write: () => {} }), false);
});

test("forbidden values block when listed in hooks.blockOn", () => {
  const repo = makeRepo();
  const base = commit(repo, { "release-guard.config.json": JSON.stringify({ schemaVersion: 1, forbidden: { hosts: ["example.com"] } }) });
  commit(repo, { "src/api.js": 'fetch("https://example.com")\n' });
  assert.equal(reviewPush({ repo, input: pushInput(repo, base), write: () => {} }), true);
  commit(repo, { "release-guard.config.json": JSON.stringify({ schemaVersion: 1, forbidden: { hosts: ["example.com"] }, hooks: { blockOn: ["secrets"] } }) });
  assert.equal(reviewPush({ repo, input: pushInput(repo, base), write: () => {} }), false);
});

test("installer writes a hook once and never overwrites", () => {
  const repo = makeRepo();
  commit(repo, { "a.js": "1\n" });
  const first = installHook(repo);
  assert.equal(first.ok, true, first.message);
  const hook = path.join(repo, ".git", "hooks", "pre-push");
  assert.match(readFileSync(hook, "utf8"), new RegExp(HOOK_MARKER));
  writeFileSync(hook, "#!/bin/sh\necho mine\n");
  const second = installHook(repo);
  assert.equal(second.ok, false);
  assert.equal(readFileSync(hook, "utf8"), "#!/bin/sh\necho mine\n");
});

test("installer refuses a custom core.hooksPath", () => {
  const repo = makeRepo();
  mkdirSync(path.join(repo, ".husky"));
  sh(repo, "config", "core.hooksPath", ".husky");
  const result = installHook(repo);
  assert.equal(result.ok, false);
  assert.match(result.message, /core\.hooksPath is set to \.husky/);
});
