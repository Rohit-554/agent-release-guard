import { compilePattern, matchesAny } from "../config.js";
import { addedFiles, addedLinesByCommit, isZeroSha, listFiles, readText } from "../git.js";

export const ALLOW_MARKER = "release-guard:allow-secret";
// Long minified lines are cut so a custom pattern cannot backtrack for minutes.
const MAX_LINE = 4000;

const FORBIDDEN_FILES = ["**/.env", "**/.env.*", "**/*.pem", "**/*.key", "**/*.p12", "**/*.pfx", "**/id_rsa", "**/id_dsa", "**/id_ecdsa", "**/id_ed25519", "**/.npmrc"];
const TEMPLATE_FILES = ["**/.env.example", "**/.env.sample", "**/.env.template", "**/.env.dist"];
const DEFAULT_EXCLUDE = ["**/package-lock.json", "**/pnpm-lock.yaml", "**/yarn.lock", "**/*.min.js", "**/*.map"];

export function isPlaceholder(value) {
  return /^(?:password|passw0rd|secret|changeme|change-me|example|placeholder|dummy|test|null|undefined|xxx+|\*+|\.+)$/i.test(value)
    || /^(?:<.*>|\$\{.*\}|\$\(.*\)|\$[A-Z_]+|%[A-Z_]+%|\{\{.*\}\}|your[_-].*|replace[_-]?me.*|insert[_-].*)$/i.test(value)
    || /(?:x{6,}|\.{3,}|\*{4,}|0{8,})/i.test(value);
}

// process.env.API_SECRET or getToken(...) is code, not a value.
function isExpression(value) {
  return /^[A-Za-z_$][\w$]*(?:\??\.[\w$]+)+$/.test(value) || /^[A-Za-z_$][\w$.]*\(/.test(value) || value.startsWith("$");
}

export function entropy(value) {
  const counts = new Map();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

const looksRandom = (value) => /[a-z]/i.test(value) && /\d/.test(value) && entropy(value) >= 3.5;

export const BUILTIN_RULES = [
  { id: "private-key", name: "private key", pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?-----/ },
  { id: "aws-access-key", name: "AWS access key ID", pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/ },
  { id: "github-token", name: "GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { id: "gitlab-token", name: "GitLab token", pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { id: "slack-token", name: "Slack token", pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { id: "slack-webhook", name: "Slack webhook URL", pattern: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/ },
  { id: "stripe-key", name: "Stripe secret or restricted key", pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/ },
  { id: "stripe-webhook", name: "Stripe webhook secret", pattern: /\bwhsec_[A-Za-z0-9+/=]{20,}/ },
  { id: "anthropic-key", name: "Anthropic API key", pattern: /\bsk-ant-[A-Za-z0-9_-]{32,}/ },
  { id: "openai-key", name: "OpenAI API key", pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/ },
  { id: "google-api-key", name: "Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "npm-token", name: "npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { id: "sendgrid-key", name: "SendGrid API key", pattern: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/ },
  { id: "jwt", name: "JSON web token", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  {
    id: "database-url",
    name: "database URL with a password",
    pattern: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:@/'"`]+:([^\s@/'"`]{6,})@/,
    real: (match) => !isPlaceholder(match[1]),
  },
  {
    id: "env-assignment",
    name: "token or key in an environment assignment",
    pattern: /\b[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|APIKEY|PRIVATE_KEY|ACCESS_KEY)[A-Z0-9_]*\s*[=:]\s*([^\s"'`#,;)]{16,})/,
    real: (match) => !isPlaceholder(match[1]) && !isExpression(match[1]) && looksRandom(match[1]),
  },
  {
    id: "hardcoded-credential",
    name: "hard-coded credential",
    pattern: /(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|access[_-]?key)["']?\s*[:=]\s*["'`]([^"'`\s]{16,})["'`]/i,
    real: (match) => !isPlaceholder(match[1]) && looksRandom(match[1]),
  },
];

export function buildRules(config = {}) {
  const disabled = new Set(config.disabledRules ?? []);
  const custom = (config.rules ?? []).map((rule) => ({ id: rule.id, name: rule.name, pattern: compilePattern(rule.pattern, rule.flags) }));
  return [...BUILTIN_RULES, ...custom].filter((rule) => !disabled.has(rule.id));
}

export function detectSecret(text, rules = BUILTIN_RULES) {
  if (text.includes(ALLOW_MARKER)) return null;
  const line = text.length > MAX_LINE ? text.slice(0, MAX_LINE) : text;
  for (const rule of rules) {
    const match = line.match(rule.pattern);
    if (match && (!rule.real || rule.real(match))) return rule;
  }
  return null;
}

export function isForbiddenFile(file) {
  return matchesAny(file, FORBIDDEN_FILES) && !matchesAny(file, TEMPLATE_FILES);
}

// The matched value never goes into a finding, so reports and CI logs cannot leak it.
export function checkSecrets({ files, lines, config = {} }) {
  const rules = buildRules(config);
  const skip = [...DEFAULT_EXCLUDE, ...(config.exclude ?? [])];
  const findings = [];
  for (const file of new Set(files)) {
    if (isForbiddenFile(file) && !matchesAny(file, config.exclude ?? [])) {
      findings.push({ id: "RG-SECRET-002", file, message: "Environment or key file is tracked. Remove it from Git, add it to .gitignore and rotate anything it held." });
    }
  }
  for (const entry of lines) {
    if (matchesAny(entry.file, skip)) continue;
    const rule = detectSecret(entry.text, rules);
    if (!rule) continue;
    findings.push({
      id: "RG-SECRET-001",
      rule: rule.id,
      file: entry.file,
      line: entry.line,
      ...(entry.commit ? { commit: entry.commit.slice(0, 12) } : {}),
      message: `Possible ${rule.name}. The value is not printed. Move it to an environment variable or secret store, and rotate it if it was ever pushed.`,
    });
  }
  return findings;
}

export function scanSecrets({ repo, base, head = "HEAD", config }) {
  const options = config.secrets;
  if (base && !isZeroSha(base)) {
    return checkSecrets({ files: addedFiles(repo, base, head), lines: addedLinesByCommit(repo, base, head), config: options });
  }
  const files = listFiles(repo);
  const lines = [];
  for (const file of files) {
    readText(repo, file)?.split(/\r?\n/).forEach((text, index) => { if (text) lines.push({ file, line: index + 1, text }); });
  }
  return checkSecrets({ files, lines, config: options });
}
