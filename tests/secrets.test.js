import assert from "node:assert/strict";
import test from "node:test";
import { mergeDefaults } from "../src/config.js";
import { checkSecrets, detectSecret, isForbiddenFile, scanSecrets } from "../src/checks/secrets.js";
import { commit, fake, makeRepo, write } from "./helpers.js";

const line = (text, file = "src/app.js") => ({ file, line: 1, text });

test("detects well-known credential formats", () => {
  assert.equal(detectSecret(`const t = "${fake.githubToken()}";`)?.id, "github-token");
  assert.equal(detectSecret(`aws = ${fake.awsKey()}`)?.id, "aws-access-key");
  assert.equal(detectSecret(fake.privateKey())?.id, "private-key");
  assert.equal(detectSecret(`key: ${fake.stripeKey()}`)?.id, "stripe-key");
  assert.equal(detectSecret(`url = "postgres://app:${"Zx81qLmPw2"}@db.internal/app"`)?.id, "database-url");
});

test("ignores placeholders and code", () => {
  assert.equal(detectSecret('url = "postgres://app:${DB_PASSWORD}@db/app"'), null);
  assert.equal(detectSecret('password = "replace-me-before-deploying"'), null);
  assert.equal(detectSecret("API_TOKEN=process.env.UPSTREAM_TOKEN_VALUE"), null);
  assert.equal(detectSecret('const password = "aaaaaaaaaaaaaaaaaaaa";'), null);
});

test("catches high-entropy values assigned to credential names", () => {
  assert.equal(detectSecret(`DEPLOY_TOKEN=${"q8Fz2LmR7vX1nB4cT9wY"}`)?.id, "env-assignment");
  assert.equal(detectSecret(`const apiKey = "${"k3Jd9Qp2Lx7Vm4Rt8Zw1"}";`)?.id, "hardcoded-credential");
});

test("the allow marker skips a line", () => {
  assert.equal(detectSecret(`${fake.awsKey()} // release-guard:allow-secret`), null);
});

test("custom rules match and built-in rules can be disabled", () => {
  const config = mergeDefaults({ schemaVersion: 1, secrets: { rules: [{ id: "acme-key", name: "Acme API key", pattern: "acme_[a-z0-9]{32}" }], disabledRules: ["aws-access-key"] } }).secrets;
  const findings = checkSecrets({ files: [], lines: [line(`k = acme_${"a1".repeat(16)}`), line(fake.awsKey())], config });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "acme-key");
  assert.match(findings[0].message, /Acme API key/);
});

test("tracked env and key files are findings, templates are not", () => {
  assert.ok(isForbiddenFile(".env"));
  assert.ok(isForbiddenFile("config/.env.production"));
  assert.ok(isForbiddenFile("certs/server.pem"));
  assert.ok(!isForbiddenFile(".env.example"));
});

test("findings never contain the value", () => {
  const secret = fake.githubToken();
  const findings = checkSecrets({ files: [], lines: [line(`token = "${secret}"`)] });
  assert.equal(findings.length, 1);
  assert.ok(!JSON.stringify(findings).includes(secret));
});

test("scans each commit in the range, so a removed secret is still reported", () => {
  const repo = makeRepo();
  const base = commit(repo, { "app.js": "export {};\n" });
  const leaking = commit(repo, { "app.js": `export const k = "${fake.githubToken()}";\n` });
  commit(repo, { "app.js": "export {};\n" });
  const findings = scanSecrets({ repo, base, config: mergeDefaults({ schemaVersion: 1 }) });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].commit, leaking.slice(0, 12));
});

test("without a base every file is scanned, including untracked ones", () => {
  const repo = makeRepo();
  commit(repo, { "ok.js": "export {};\n" });
  write(repo, { "notes.txt": `${fake.awsKey()}\n`, ".env": "X=1\n" });
  const ids = scanSecrets({ repo, config: mergeDefaults({ schemaVersion: 1 }) }).map((item) => item.id).sort();
  assert.deepEqual(ids, ["RG-SECRET-001", "RG-SECRET-002"]);
});
