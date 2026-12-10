#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CONFIG_FILE, configPath, loadConfig } from "../src/config.js";
import { repoRoot, tryGit } from "../src/git.js";
import { installHook, reviewPush } from "../src/hooks/git-hook.js";
import { createDashboard, openBrowser } from "../src/dashboard/server.js";
import { formatReview, scanReview } from "../src/review.js";
import { generateWorkflow, writeWorkflow } from "../src/workflow.js";
import { exitCode, formatCheck, resolveBase, runChecks, selectChecks } from "../src/runner.js";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const HELP = `release-guard ${VERSION}

Usage:
  release-guard check <all|secrets,forbidden,audit,tests> [--base <ref>] [--head <ref>] [--full] [--format text|json]
  release-guard scan [--base <ref>] [--head <ref>] [--scope commits|working|all] [--format text|json]
  release-guard init
  release-guard dashboard [--port <n>] [--no-open]
  release-guard install-hook
  release-guard workflow [--ref <tag|sha>] [--node <version>] [--force] [--print]

Common options:
  --repo <path>     Repository to check (default: current directory)
  --config <path>   Policy file (default: ${CONFIG_FILE})

Exit codes: 0 pass, 1 blocking finding, 2 a check could not complete.`;

export function parseArgs(argv, spec) {
  const options = { positional: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) { options.positional.push(arg); continue; }
    const [key, inline] = arg.slice(2).split(/=(.*)/s);
    if (!(key in spec)) throw new Error(`Unknown option --${key}\n\n${HELP}`);
    if (spec[key] === "flag") { options[key] = true; continue; }
    const value = inline ?? argv[++i];
    if (value === undefined || value.startsWith("--")) throw new Error(`--${key} needs a value`);
    options[key] = value;
  }
  return options;
}

const COMMON = { repo: "value", config: "value", format: "value" };

function repoFrom(options) {
  const dir = path.resolve(options.repo ?? ".");
  const root = repoRoot(dir);
  if (!root) throw new Error(`${dir} is not inside a Git repository`);
  return root;
}

function print(options, data, text) {
  if (options.format && !["text", "json"].includes(options.format)) throw new Error("--format must be text or json");
  process.stdout.write(`${options.format === "json" ? JSON.stringify(data, null, 2) : text}\n`);
}

function check(argv) {
  const options = parseArgs(argv, { ...COMMON, base: "value", head: "value", full: "flag" });
  const repo = repoFrom(options);
  const config = loadConfig(repo, options.config);
  const selection = selectChecks(options.positional[0] ?? "all", config);
  const base = options.full ? null : options.base ?? resolveBase(repo, config);
  if (!options.full && !base && selection.some((item) => item.name === "secrets" && !item.skip)) {
    throw new Error("No comparison base found (no upstream and no origin/<baseBranch>). Pass --base <ref>, or --full to scan every file.");
  }
  const results = runChecks(selection, { repo, base, head: options.head ?? "HEAD", config, configFile: options.config });
  print(options, results, results.map(formatCheck).join("\n"));
  return exitCode(results);
}

function scan(argv) {
  const options = parseArgs(argv, { ...COMMON, base: "value", head: "value", scope: "value" });
  const repo = repoFrom(options);
  const config = loadConfig(repo, options.config);
  const report = scanReview({ repo, base: options.base ?? resolveBase(repo, config), head: options.head ?? "HEAD", scope: options.scope ?? "commits", config });
  print(options, report, formatReview(report));
  return 0;
}

function init(argv) {
  const options = parseArgs(argv, COMMON);
  const repo = repoFrom(options);
  const target = configPath(repo, options.config);
  if (existsSync(target)) throw new Error(`${path.relative(repo, target)} already exists; edit it, or run release-guard dashboard`);
  const remoteHead = tryGit(repo, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  const baseBranch = remoteHead?.replace(/^origin\//, "") || tryGit(repo, ["branch", "--show-current"]) || "main";
  // Without a lockfile the audit can only ever be incomplete, which would fail every run.
  const hasLockfile = existsSync(path.join(repo, "package-lock.json"));
  const policy = { schemaVersion: 1, baseBranch, ...(hasLockfile ? {} : { checks: { audit: false } }) };
  writeFileSync(target, `${JSON.stringify(policy, null, 2)}\n`);
  process.stdout.write(`Created ${path.relative(repo, target)} (base branch ${baseBranch}${hasLockfile ? "" : "; dependency audit off, no package-lock.json"}).\nNext: release-guard dashboard, or release-guard check all --full\n`);
  return 0;
}

function installHookCommand(argv) {
  const result = installHook(repoFrom(parseArgs(argv, COMMON)));
  (result.ok ? process.stdout : process.stderr).write(`${result.message}\n`);
  return result.ok ? 0 : 1;
}

// Called by the installed Git hook with the remote name; Git sends the refs on stdin.
function prePush(argv) {
  const repo = repoRoot(process.cwd());
  try {
    return reviewPush({ repo, remote: argv[0] || "origin", input: readFileSync(0, "utf8") }) ? 1 : 0;
  } catch (error) {
    process.stdout.write(`Release Guard: local check incomplete (${error.message}). Push allowed; CI still runs the checks.\n`);
    return 0;
  }
}

function workflow(argv) {
  const options = parseArgs(argv, { ...COMMON, ref: "value", node: "value", force: "flag", print: "flag" });
  const repo = repoFrom(options);
  const config = loadConfig(repo, options.config);
  const settings = { ref: options.ref, nodeVersion: options.node };
  if (options.print) { process.stdout.write(generateWorkflow(config, settings)); return 0; }
  const result = writeWorkflow(repo, config, { ...settings, force: options.force });
  (result.ok ? process.stdout : process.stderr).write(`${result.message}\n`);
  return result.ok ? 0 : 1;
}

async function dashboard(argv) {
  const options = parseArgs(argv, { ...COMMON, port: "value", "no-open": "flag" });
  const repo = repoFrom(options);
  const requested = Number(options.port ?? 4545);
  if (!Number.isInteger(requested) || requested < 0 || requested > 65535) throw new Error("--port must be a port number");
  const app = createDashboard({ repo, configFile: options.config });
  const { url } = await app.listen(requested);
  process.stdout.write(`Release Guard dashboard for ${repo}\n${url}\nThe link holds a session token; do not share it. Press Ctrl+C to stop.\n`);
  if (!options["no-open"]) openBrowser(url);
  return undefined;
}

export const COMMANDS = { check, scan, init, workflow, dashboard, "install-hook": installHookCommand, "pre-push": prePush };

export function main(argv) {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") { process.stdout.write(`${HELP}\n`); return 0; }
  if (command === "--version" || command === "-v") { process.stdout.write(`${VERSION}\n`); return 0; }
  const run = COMMANDS[command];
  if (!run) throw new Error(`Unknown command "${command}"\n\n${HELP}`);
  return run(rest);
}

try {
  const code = await main(process.argv.slice(2));
  if (typeof code === "number") process.exitCode = code;
} catch (error) {
  process.stderr.write(`release-guard: ${error.message}\n`);
  process.exitCode = 2;
}
