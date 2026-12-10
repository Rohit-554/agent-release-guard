import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { mergeDefaults } from "../src/config.js";
import { checkAudit, scanAudit } from "../src/checks/audit.js";

const report = {
  vulnerabilities: {
    left: { via: [{ source: 1, name: "left", title: "Prototype pollution", url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc", severity: "critical", range: "<2.0.0" }] },
    right: { via: [{ source: 2, name: "right", title: "ReDoS", url: "https://github.com/advisories/GHSA-dddd-eeee-ffff", severity: "high", range: "<1.4.0" }] },
    parent: { via: ["left"] },
  },
};

test("blocks at or above the configured severity", () => {
  assert.equal(checkAudit({ report }).length, 1);
  assert.equal(checkAudit({ report, severity: "high" }).length, 2);
});

test("an unexpired exception skips the advisory, an expired one does not", () => {
  const exceptions = [{ id: "GHSA-aaaa-bbbb-cccc", reason: "not reachable", expires: "2026-06-01" }];
  assert.equal(checkAudit({ report, exceptions, today: "2026-05-31" }).length, 0);
  const findings = checkAudit({ report, exceptions, today: "2026-06-02" });
  assert.match(findings[0].message, /expired on 2026-06-01/);
});

test("a missing lockfile or a failed audit is an error, not a pass", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "rg-audit-"));
  const config = mergeDefaults({ schemaVersion: 1 });
  assert.throws(() => scanAudit({ repo, config, run: () => ({ stdout: "{}" }) }), /package-lock\.json is missing/);
  writeFileSync(path.join(repo, "package-lock.json"), "{}");
  assert.throws(() => scanAudit({ repo, config, run: () => ({ stdout: "", stderr: "ENOTFOUND registry" }) }), /no report: ENOTFOUND/);
  assert.throws(() => scanAudit({ repo, config, run: () => ({ stdout: JSON.stringify({ error: { code: "EAUDITNOLOCK" } }) }) }), /EAUDITNOLOCK/);
});

test("passes --omit=dev when configured", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "rg-audit-"));
  writeFileSync(path.join(repo, "package-lock.json"), "{}");
  let args;
  scanAudit({ repo, config: mergeDefaults({ schemaVersion: 1, audit: { omitDev: true } }), run: (_, given) => { args = given; return { stdout: "{}" }; } });
  assert.deepEqual(args, ["audit", "--json", "--omit=dev"]);
});
