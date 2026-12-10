import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { createDashboard } from "../src/dashboard/server.js";
import { commit, makeRepo, sh } from "./helpers.js";

function request(port, { method = "GET", path: target = "/api/state", token, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: target,
      headers: {
        ...(token ? { "X-Release-Guard-Token": token } : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
    }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, json: res.headers["content-type"]?.startsWith("application/json") ? JSON.parse(data) : null, text: data }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function withDashboard(fn) {
  const repo = makeRepo();
  commit(repo, { "src/app.js": "export {};\n" });
  const app = createDashboard({ repo });
  const { port } = await app.listen(0);
  try { await fn({ repo, port, token: app.token, call: (options) => request(port, { token: app.token, ...options }) }); }
  finally { await app.close(); }
}

test("refuses requests without the token, from another origin or with a foreign Host", () => withDashboard(async ({ port, token }) => {
  assert.equal((await request(port, {})).status, 403);
  assert.equal((await request(port, { token, headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await request(port, { token, headers: { Host: `attacker.example:${port}` } })).status, 403);
  assert.equal((await request(port, { token })).status, 200);
}));

test("state reports defaults, hook and workflow status", () => withDashboard(async ({ call }) => {
  const { json } = await call({});
  assert.equal(json.exists, false);
  assert.equal(json.config.checks.secrets, true);
  assert.equal(json.hook.installed, false);
  assert.equal(json.workflow, "missing");
  assert.ok(json.builtinRules.some((rule) => rule.id === "github-token"));
}));

test("an invalid policy is not written; a valid one is, without defaults", () => withDashboard(async ({ repo, call }) => {
  const file = path.join(repo, "release-guard.config.json");
  const bad = await call({ method: "PUT", path: "/api/config", body: { config: { schemaVersion: 1, secrets: { rules: [{ id: "acme-key", name: "Acme", pattern: "(" }] } } } });
  assert.equal(bad.status, 422);
  assert.match(bad.json.errors.join(), /acme-key/);
  assert.equal(existsSync(file), false);
  const good = await call({ method: "PUT", path: "/api/config", body: { config: { schemaVersion: 1, checks: { audit: false, tests: false, secrets: true, forbidden: true } } } });
  assert.equal(good.status, 200);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { schemaVersion: 1, checks: { audit: false } });
}));

test("the pattern tester reports line numbers, never the match", () => withDashboard(async ({ call }) => {
  const sample = `ok\nkey = acme_${"b2".repeat(16)}\n`;
  const { json } = await call({ method: "POST", path: "/api/pattern", body: { pattern: "acme_[a-z0-9]{32}", sample } });
  assert.deepEqual(json, { valid: true, lines: [2] });
  assert.equal((await call({ method: "POST", path: "/api/pattern", body: { pattern: "(" } })).json.valid, false);
}));

test("runs checks against the working tree", () => withDashboard(async ({ call }) => {
  await call({ method: "PUT", path: "/api/config", body: { config: { schemaVersion: 1, checks: { audit: false } } } });
  const { json } = await call({ method: "POST", path: "/api/run", body: { full: true } });
  assert.deepEqual(json.results.map((result) => result.status), ["pass", "pass", "skipped", "skipped"]);
}));

test("installs the hook, writes the workflow and commits only managed files", () => withDashboard(async ({ repo, call }) => {
  assert.equal((await call({ method: "POST", path: "/api/hook", body: {} })).json.ok, true);
  assert.equal((await call({ method: "POST", path: "/api/commit", body: { message: "x" } })).status, 409);
  await call({ method: "PUT", path: "/api/config", body: { config: { schemaVersion: 1, forbidden: { hosts: ["example.com"] } } } });
  assert.equal((await call({ method: "POST", path: "/api/workflow", body: { ref: "v1.2.3" } })).json.ok, true);
  writeFileSync(path.join(repo, "unrelated.txt"), "keep me out\n");
  sh(repo, "add", "unrelated.txt");
  const result = await call({ method: "POST", path: "/api/commit", body: { message: "Configure Release Guard" } });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.deepEqual(sh(repo, "show", "--name-only", "--format=", "HEAD").split("\n").sort(), [".github/workflows/release-guard.yml", "release-guard.config.json"]);
  assert.equal(sh(repo, "log", "-1", "--format=%s"), "Configure Release Guard");
  assert.match(sh(repo, "status", "--porcelain"), /^A {2}unrelated\.txt$/m);
}));

test("serves the page with a strict content security policy", () => withDashboard(async ({ port }) => {
  const page = await request(port, { path: "/" });
  assert.equal(page.status, 200);
  assert.match(page.text, /<script type="module" src="\/app\.js">/);
  assert.match(page.headers["content-security-policy"], /script-src 'self';/);
  assert.equal((await request(port, { path: "/app.js" })).status, 200);
  assert.equal((await request(port, { path: "/../package.json" })).status, 404);
}));

test("paths under the home folder are shown with ~", async () => {
  const { displayPath } = await import("../src/dashboard/server.js");
  assert.equal(displayPath("C:\\Users\\sam\\code\\shop", "C:\\Users\\sam"), "~/code/shop");
  assert.equal(displayPath("/srv/shop", "/home/sam"), "/srv/shop");
});
