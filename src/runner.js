import { CHECK_NAMES, CONFIG_FILE } from "./config.js";
import { tryGit } from "./git.js";
import { scanAudit } from "./checks/audit.js";
import { scanForbidden } from "./checks/forbidden.js";
import { scanSecrets } from "./checks/secrets.js";
import { scanTests } from "./checks/tests.js";

// The job names become required status checks on GitHub; renaming one strands every branch rule using it.
export const CHECKS = {
  secrets: { job: "secret-scan", title: "Secret scan", run: scanSecrets },
  forbidden: { job: "forbidden-values", title: "Forbidden values", run: scanForbidden },
  audit: { job: "dependency-audit", title: "Dependency audit", run: scanAudit },
  tests: { job: "required-tests", title: "Required tests", run: scanTests },
};

// What a push sends: the upstream branch if there is one, otherwise the fork point from the base branch.
export function resolveBase(repo, config) {
  const upstream = tryGit(repo, ["rev-parse", "--verify", "--quiet", "@{upstream}"]);
  if (upstream) return upstream;
  for (const branch of [...new Set([config.baseBranch, "main", "master"])]) {
    const fork = tryGit(repo, ["merge-base", `origin/${branch}`, "HEAD"]);
    if (fork) return fork;
  }
  return null;
}

/*
 * "all" runs only the checks the policy turns on; a check named explicitly
 * runs even when it is off, because the user asked for it.
 */
export function selectChecks(spec, config) {
  if (spec === "all") return CHECK_NAMES.map((name) => ({ name, skip: !config.checks[name] }));
  const names = String(spec ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  const unknown = names.filter((name) => !CHECKS[name]);
  if (!names.length || unknown.length) throw new Error(`Unknown check "${unknown[0] ?? ""}". Use all or one of: ${CHECK_NAMES.join(", ")}`);
  return [...new Set(names)].map((name) => ({ name, skip: false }));
}

export function runCheck(name, { repo, base = null, head = "HEAD", config, configFile = CONFIG_FILE, ...extra }) {
  const check = CHECKS[name];
  try {
    const findings = check.run({ repo, base, head, config, configFile, ...extra });
    return { check: name, job: check.job, status: findings.length ? "fail" : "pass", findings };
  } catch (error) {
    return { check: name, job: check.job, status: "incomplete", findings: [], error: error.message };
  }
}

export function runChecks(selection, options) {
  return selection.map(({ name, skip }) => (skip
    ? { check: name, job: CHECKS[name].job, status: "skipped", findings: [] }
    : runCheck(name, options)));
}

// 0 all passed, 1 a blocking finding, 2 a check could not complete; incomplete wins because it is not a pass.
export function exitCode(results) {
  if (results.some((result) => result.status === "incomplete")) return 2;
  return results.some((result) => result.status === "fail") ? 1 : 0;
}

export function formatCheck(result) {
  const label = `${CHECKS[result.check].title} (${result.job})`;
  const lines = [];
  if (result.status === "pass") lines.push(`✓ ${label}: pass`);
  if (result.status === "skipped") lines.push(`- ${label}: off in the policy`);
  if (result.status === "incomplete") lines.push(`! ${label}: could not complete (${result.error}). This is not a pass.`);
  if (result.status === "fail") lines.push(`✗ ${label}: ${result.findings.length} blocking finding${result.findings.length === 1 ? "" : "s"}`);
  for (const item of result.findings) {
    const where = item.file ? ` ${item.file}${item.line ? `:${item.line}` : ""}${item.commit ? ` (commit ${item.commit})` : ""}` : "";
    lines.push(`  [${item.id}${item.rule ? `/${item.rule}` : ""}]${where}: ${item.message}`);
    if (item.details) lines.push(...item.details.split("\n").map((text) => `    ${text}`));
  }
  return lines.join("\n");
}
