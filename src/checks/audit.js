import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { AUDIT_LEVELS } from "../config.js";

export function runNpm(repo, args) {
  const windows = process.platform === "win32";
  const result = spawnSync(windows ? "npm.cmd" : "npm", args, { cwd: repo, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, shell: windows });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

export function advisoriesAtOrAbove(report, severity) {
  const floor = AUDIT_LEVELS.indexOf(severity);
  const advisories = new Map();
  for (const [name, vulnerability] of Object.entries(report.vulnerabilities ?? {})) {
    for (const via of vulnerability.via ?? []) {
      if (typeof via !== "object" || AUDIT_LEVELS.indexOf(via.severity) < floor) continue;
      const id = via.url?.match(/GHSA-[a-z0-9-]+/i)?.[0] ?? `npm-${via.source}`;
      if (!advisories.has(id)) advisories.set(id, { id, severity: via.severity, package: via.name ?? name, title: via.title, range: via.range });
    }
  }
  return [...advisories.values()];
}

// An exception stops counting the day after it expires, so nothing is relaxed forever.
export function checkAudit({ report, severity = "critical", exceptions = [], today = new Date().toISOString().slice(0, 10) }) {
  const findings = [];
  for (const advisory of advisoriesAtOrAbove(report, severity)) {
    const exception = exceptions.find((entry) => entry.id.toLowerCase() === advisory.id.toLowerCase());
    if (exception && exception.expires >= today) continue;
    findings.push({
      id: "RG-DEPS-001",
      file: "package-lock.json",
      message: `${advisory.package}: ${advisory.title} (${advisory.severity}, ${advisory.id}, affected ${advisory.range}).`
        + (exception ? ` The exception expired on ${exception.expires}.` : " Upgrade the package, or add an audit exception with a reason and an expiry date."),
    });
  }
  return findings;
}

export function scanAudit({ repo, config, run = runNpm }) {
  const options = config.audit;
  if (!existsSync(path.join(repo, "package-lock.json"))) throw new Error("package-lock.json is missing, so dependencies cannot be audited");
  const { stdout, stderr } = run(repo, ["audit", "--json", ...(options.omitDev ? ["--omit=dev"] : [])]);
  let report;
  try { report = JSON.parse(stdout); }
  catch { throw new Error(`npm audit returned no report: ${stderr.trim().split("\n").pop() || "no output"}`); }
  if (report.error) throw new Error(`npm audit failed: ${report.error.summary ?? report.error.code}`);
  return checkAudit({ report, severity: options.severity, exceptions: options.exceptions });
}
