import { CONFIG_FILE, compilePattern, matchesAny } from "../config.js";
import { listFiles, readText } from "../git.js";

const COMMENT = /^\s*(?:\/\/|\/\*|\*|#|<!--|--|;)/;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// In a host, * stands for one or more label characters, so app-*.example.com covers every app- host.
function hostSource(host) {
  return host.split("*").map(escapeRegExp).join("[a-z0-9-]+");
}

// A host also matches its subdomains; an escaped host (example\.com) is a pattern, not a reference, so it is skipped.
export function buildMatchers({ hosts = [], excludeHosts = [], values = [] }) {
  const excluded = excludeHosts.map((host) => new RegExp(`^(?:[a-z0-9-]+\\.)*${hostSource(host)}$`, "i"));
  const hostMatchers = hosts.map((host) => {
    const pattern = new RegExp(`(?<![A-Za-z0-9\\\\-])(?:[a-z0-9-]+\\.)*${hostSource(host)}(?![A-Za-z0-9-])`, "gi");
    return { label: host, test: (line) => [...line.matchAll(pattern)].some((match) => !excluded.some((rule) => rule.test(match[0]))) };
  });
  const valueMatchers = values.map((value) => ({ label: value, test: (line) => line.includes(value) }));
  return [...hostMatchers, ...valueMatchers];
}

export function checkForbiddenFile({ file, content, matchers, safePatterns = [], allow = [] }) {
  const findings = [];
  content.split(/\r?\n/).forEach((raw, index) => {
    if (COMMENT.test(raw)) return;
    const line = raw.replace(/\s\/\/\s.*$/, "");
    const matcher = matchers.find((candidate) => candidate.test(line));
    if (!matcher || safePatterns.some((pattern) => pattern.test(raw))) return;
    if (allow.some((entry) => matchesAny(file, [entry.path]) && line.includes(entry.value))) return;
    findings.push({
      id: "RG-FORBIDDEN-001",
      file,
      line: index + 1,
      message: `Forbidden value "${matcher.label}" in code that also runs outside production. Read it from an environment variable, guard it with an accepted safe pattern, or add a forbidden.allow entry with a reason.`,
    });
  });
  return findings;
}

export function scanForbidden({ repo, config, configFile = CONFIG_FILE }) {
  const options = config.forbidden;
  const matchers = buildMatchers(options);
  if (!matchers.length) return [];
  const safePatterns = options.safePatterns.map((source) => compilePattern(source));
  // The policy file lists the forbidden values itself, so it is never scanned.
  const exclude = [...options.exclude, configFile.replaceAll("\\", "/")];
  const findings = [];
  for (const file of listFiles(repo)) {
    if (!matchesAny(file, options.paths) || matchesAny(file, exclude)) continue;
    const content = readText(repo, file);
    if (content) findings.push(...checkForbiddenFile({ file, content, matchers, safePatterns, allow: options.allow }));
  }
  return findings;
}
