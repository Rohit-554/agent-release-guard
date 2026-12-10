import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const CONFIG_FILE = "release-guard.config.json";
export const CHECK_NAMES = ["secrets", "forbidden", "audit", "tests"];
export const AUDIT_LEVELS = ["low", "moderate", "high", "critical"];
export const REVIEW_LEVELS = ["high", "medium", "low"];

export const DEFAULTS = Object.freeze({
  schemaVersion: 1,
  baseBranch: "main",
  checks: { secrets: true, forbidden: true, audit: true, tests: false },
  secrets: { rules: [], disabledRules: [], exclude: [] },
  forbidden: {
    hosts: [],
    excludeHosts: [],
    values: [],
    paths: ["**"],
    exclude: [
      "**/*.md", "**/*.test.*", "**/*.spec.*", "**/test/**", "**/tests/**", "**/__tests__/**", "**/e2e/**",
      "docs/**", "scripts/**", ".github/**", "**/package-lock.json", "**/pnpm-lock.yaml", "**/yarn.lock",
    ],
    safePatterns: [],
    allow: [],
  },
  audit: { severity: "critical", omitDev: false, exceptions: [] },
  tests: { dirs: ["tests/required"], nodeArgs: [] },
  review: { defaults: true, rules: [] },
  hooks: { blockOn: ["secrets", "forbidden"] },
});

const SECTIONS = ["checks", "secrets", "forbidden", "audit", "tests", "review", "hooks"];
const clone = (value) => JSON.parse(JSON.stringify(value));
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && value.trim() !== "";

export function mergeDefaults(raw = {}) {
  const config = clone(DEFAULTS);
  if (raw.baseBranch !== undefined) config.baseBranch = raw.baseBranch;
  for (const section of SECTIONS) {
    if (isObject(raw[section])) Object.assign(config[section], clone(raw[section]));
  }
  return config;
}

// The committed file keeps only what differs from the defaults, so it stays short and readable.
export function stripDefaults(config) {
  const out = { schemaVersion: 1 };
  if (config.baseBranch !== DEFAULTS.baseBranch) out.baseBranch = config.baseBranch;
  for (const section of SECTIONS) {
    const changed = {};
    for (const [key, value] of Object.entries(config[section] ?? {})) {
      if (JSON.stringify(value) !== JSON.stringify(DEFAULTS[section][key])) changed[key] = value;
    }
    if (Object.keys(changed).length) out[section] = changed;
  }
  return out;
}

export function compilePattern(source, flags = "") {
  return new RegExp(source, flags);
}

function checkPattern(errors, label, source, flags) {
  if (!isText(source)) return errors.push(`${label} needs a pattern`);
  if (flags !== undefined && !/^[imsu]*$/.test(flags)) return errors.push(`${label} flags may only use i, m, s and u`);
  try { compilePattern(source, flags); }
  catch (error) { errors.push(`${label} pattern is not a valid regular expression: ${error.message}`); }
}

function stringList(errors, value, label) {
  if (!Array.isArray(value) || !value.every(isText)) errors.push(`${label} must be an array of nonempty strings`);
}

function relativeDir(value) {
  return isText(value) && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
}

// Returns every problem at once, so the dashboard can show them together.
export function validateConfig(raw) {
  const errors = [];
  if (!isObject(raw)) return ["The policy must be a JSON object"];
  if (raw.schemaVersion !== 1) errors.push("schemaVersion must be 1");
  for (const key of Object.keys(raw)) {
    if (!["schemaVersion", "baseBranch", ...SECTIONS].includes(key)) errors.push(`Unknown top-level key "${key}"`);
  }
  for (const section of SECTIONS) {
    if (raw[section] !== undefined && !isObject(raw[section])) errors.push(`${section} must be an object`);
  }
  if (errors.length) return errors;
  if (raw.baseBranch !== undefined && !isText(raw.baseBranch)) errors.push("baseBranch must be a nonempty string");

  const config = mergeDefaults(raw);
  for (const [name, value] of Object.entries(config.checks)) {
    if (!CHECK_NAMES.includes(name)) errors.push(`checks.${name} is not a check; use ${CHECK_NAMES.join(", ")}`);
    else if (typeof value !== "boolean") errors.push(`checks.${name} must be true or false`);
  }

  const { secrets, forbidden, audit, tests, review, hooks } = config;
  if (!Array.isArray(secrets.rules)) errors.push("secrets.rules must be an array");
  const ids = new Set();
  for (const [index, rule] of (Array.isArray(secrets.rules) ? secrets.rules : []).entries()) {
    const label = `secrets.rules[${index}]${isText(rule?.id) ? ` (${rule.id})` : ""}`;
    if (!isObject(rule)) { errors.push(`${label} must be an object`); continue; }
    if (!isText(rule.id) || !/^[a-z0-9][a-z0-9-]*$/.test(rule.id)) errors.push(`${label} needs an id in kebab-case`);
    else if (ids.has(rule.id)) errors.push(`${label} id is used twice`);
    ids.add(rule.id);
    if (!isText(rule.name)) errors.push(`${label} needs a name`);
    checkPattern(errors, label, rule.pattern, rule.flags);
  }
  stringList(errors, secrets.disabledRules, "secrets.disabledRules");
  stringList(errors, secrets.exclude, "secrets.exclude");

  for (const key of ["hosts", "excludeHosts", "values", "paths", "exclude", "safePatterns"]) stringList(errors, forbidden[key], `forbidden.${key}`);
  for (const host of Array.isArray(forbidden.hosts) ? forbidden.hosts : []) {
    if (isText(host) && !/^[a-z0-9*.-]+$/i.test(host)) errors.push(`forbidden.hosts entry "${host}" may only hold letters, digits, dots, hyphens and *`);
  }
  for (const [index, source] of (Array.isArray(forbidden.safePatterns) ? forbidden.safePatterns : []).entries()) {
    if (isText(source)) checkPattern(errors, `forbidden.safePatterns[${index}]`, source);
  }
  if (!Array.isArray(forbidden.allow)) errors.push("forbidden.allow must be an array");
  for (const [index, entry] of (Array.isArray(forbidden.allow) ? forbidden.allow : []).entries()) {
    if (!isText(entry?.path) || !isText(entry?.value) || !isText(entry?.reason)) errors.push(`forbidden.allow[${index}] needs path, value and reason`);
  }

  if (!AUDIT_LEVELS.includes(audit.severity)) errors.push(`audit.severity must be one of ${AUDIT_LEVELS.join(", ")}`);
  if (typeof audit.omitDev !== "boolean") errors.push("audit.omitDev must be true or false");
  if (!Array.isArray(audit.exceptions)) errors.push("audit.exceptions must be an array");
  for (const [index, entry] of (Array.isArray(audit.exceptions) ? audit.exceptions : []).entries()) {
    if (!isText(entry?.id) || !isText(entry?.reason) || typeof entry?.expires !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.expires)) {
      errors.push(`audit.exceptions[${index}] needs id, reason and expires (YYYY-MM-DD)`);
    }
  }

  if (!Array.isArray(tests.dirs) || !tests.dirs.length || !tests.dirs.every(relativeDir)) errors.push("tests.dirs must list folders inside the repository");
  if (!Array.isArray(tests.nodeArgs) || !tests.nodeArgs.every((arg) => typeof arg === "string" && arg.startsWith("--"))) {
    errors.push("tests.nodeArgs must be Node flags such as --experimental-strip-types");
  }

  if (typeof review.defaults !== "boolean") errors.push("review.defaults must be true or false");
  if (!Array.isArray(review.rules)) errors.push("review.rules must be an array");
  for (const [index, rule] of (Array.isArray(review.rules) ? review.rules : []).entries()) {
    const label = `review.rules[${index}]`;
    if (!isText(rule?.id)) errors.push(`${label} needs an id`);
    if (!Array.isArray(rule?.paths) || !rule.paths.length || !rule.paths.every(isText)) errors.push(`${label} needs a paths array`);
    if (!isText(rule?.message)) errors.push(`${label} needs a message`);
    if (rule?.severity !== undefined && !REVIEW_LEVELS.includes(rule.severity)) errors.push(`${label} severity must be high, medium or low`);
  }

  if (!Array.isArray(hooks.blockOn) || !hooks.blockOn.every((name) => CHECK_NAMES.includes(name))) {
    errors.push(`hooks.blockOn must list checks from ${CHECK_NAMES.join(", ")}`);
  }
  return errors;
}

export function configPath(repo, file = CONFIG_FILE) {
  return path.resolve(repo, file);
}

export function hasConfig(repo, file) {
  return existsSync(configPath(repo, file));
}

export function readRawConfig(repo, file) {
  const target = configPath(repo, file);
  if (!existsSync(target)) return null;
  try { return JSON.parse(readFileSync(target, "utf8")); }
  catch (error) { throw new Error(`${path.basename(target)} is not valid JSON: ${error.message}`); }
}

// A missing file means defaults; an invalid one stops the run rather than guessing.
export function loadConfig(repo, file) {
  const raw = readRawConfig(repo, file) ?? { schemaVersion: 1 };
  const errors = validateConfig(raw);
  if (errors.length) throw new Error(`Invalid policy: ${errors.join("; ")}`);
  return mergeDefaults(raw);
}

export function saveConfig(repo, raw, file) {
  const errors = validateConfig(raw);
  if (errors.length) return { ok: false, errors };
  const content = `${JSON.stringify(stripDefaults(mergeDefaults(raw)), null, 2)}\n`;
  writeFileSync(configPath(repo, file), content);
  return { ok: true, errors: [], content };
}

export function matchesGlob(file, glob) {
  const normalized = file.replaceAll("\\", "/");
  const source = glob.replaceAll("\\", "/")
    .replace(/[.+^${}()|[\]]/g, "\\$&")
    .replaceAll("**/", "\u0000")
    .replaceAll("**", "\u0001")
    .replaceAll("*", "[^/]*")
    .replaceAll("?", "[^/]")
    .replaceAll("\u0000", "(?:.*/)?")
    .replaceAll("\u0001", ".*");
  return new RegExp(`^${source}$`).test(normalized);
}

export function matchesAny(file, patterns = []) {
  return patterns.some((pattern) => matchesGlob(file, pattern));
}
