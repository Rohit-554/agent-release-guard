import assert from "node:assert/strict";
import test from "node:test";
import { mergeDefaults } from "../src/config.js";
import { buildMatchers, checkForbiddenFile, scanForbidden } from "../src/checks/forbidden.js";
import { commit, makeRepo } from "./helpers.js";

const matchers = buildMatchers({ hosts: ["example.com", "app-*.vercel.app"], excludeHosts: ["staging.example.com", "app-*-preview.vercel.app"], values: ["pk_live_"] });
const run = (content, options = {}) => checkForbiddenFile({ file: "src/api.js", content, matchers, ...options });

test("a host matches itself and its subdomains", () => {
  assert.equal(run('fetch("https://api.example.com/v1")').length, 1);
  assert.equal(run('const u = "example.com";').length, 1);
  assert.equal(run('const u = "notexample.com";').length, 0);
});

test("wildcards and excluded hosts", () => {
  assert.equal(run('"https://app-shop.vercel.app"').length, 1);
  assert.equal(run('"https://app-shop-preview.vercel.app"').length, 0);
  assert.equal(run('"https://staging.example.com"').length, 0);
  assert.equal(run('"https://eu.staging.example.com"').length, 0);
});

test("forbidden values match anywhere on the line", () => {
  assert.equal(run('const key = "pk_live_abc";').length, 1);
});

test("comments, escaped hosts, safe patterns and allow entries pass", () => {
  assert.equal(run("// see https://example.com").length, 0);
  assert.equal(run("const re = /example\\.com/;").length, 0);
  assert.equal(run('const u = isProduction() ? "https://example.com" : base;', { safePatterns: [/\bisProduction\(\)/] }).length, 0);
  assert.equal(run('const docs = "https://docs.example.com";', { allow: [{ path: "src/**", value: "docs.example.com", reason: "public docs link" }] }).length, 0);
});

test("scanForbidden respects paths, excludes and never scans the policy file", () => {
  const repo = makeRepo();
  commit(repo, {
    "release-guard.config.json": JSON.stringify({ schemaVersion: 1, forbidden: { hosts: ["example.com"] } }),
    "src/a.js": 'fetch("https://example.com")\n',
    "src/a.test.js": 'fetch("https://example.com")\n',
    "README.md": "https://example.com\n",
  });
  const config = mergeDefaults({ schemaVersion: 1, forbidden: { hosts: ["example.com"] } });
  assert.deepEqual(scanForbidden({ repo, config }).map((item) => `${item.file}:${item.line}`), ["src/a.js:1"]);
});

test("no hosts or values means nothing to check", () => {
  const repo = makeRepo();
  commit(repo, { "src/a.js": 'fetch("https://example.com")\n' });
  assert.deepEqual(scanForbidden({ repo, config: mergeDefaults({ schemaVersion: 1 }) }), []);
});
