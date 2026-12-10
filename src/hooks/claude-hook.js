#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hasConfig, loadConfig } from "../config.js";
import { repoRoot } from "../git.js";
import { formatCheck, resolveBase, runChecks } from "../runner.js";
import { hookChecks } from "./git-hook.js";

const PUSH = /(?:^|[\s;&|(])git(?:\.exe)?(?:\s+-C\s+("[^"]+"|'[^']+'|\S+))?(?:\s+-c\s+\S+)*\s+push\b/;

export function pushTarget(event) {
  if (!["Bash", "PowerShell"].includes(event?.tool_name)) return null;
  const match = String(event.tool_input?.command ?? "").match(PUSH);
  if (!match) return null;
  const dir = match[1]?.replace(/^["']|["']$/g, "");
  return path.resolve(event.cwd ?? process.cwd(), dir ?? ".");
}

/*
 * Claude Code PreToolUse hook. Exit code 2 refuses the tool call and hands
 * stderr to Claude, which then fixes the findings instead of pushing.
 * Repositories without a policy file are left alone.
 */
export function review(event) {
  const dir = pushTarget(event);
  if (!dir) return { code: 0 };
  const repo = repoRoot(dir);
  if (!repo || !hasConfig(repo)) return { code: 0 };
  const config = loadConfig(repo);
  const results = runChecks(hookChecks(config), { repo, base: resolveBase(repo, config), config });
  if (!results.some((result) => result.status === "fail")) return { code: 0 };
  return {
    code: 2,
    message: [
      "Release Guard stopped this push. CI runs the same checks, so the pull request would fail too.",
      ...results.map(formatCheck),
      "Fix each finding, commit, and push again. Never print or paste a secret value. Run /release-guard:prepush for the full review.",
    ].join("\n"),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = review(JSON.parse(readFileSync(0, "utf8")));
    if (result.message) process.stderr.write(`${result.message}\n`);
    process.exitCode = result.code;
  } catch (error) {
    // A broken hook must not stop Claude from working; CI is the guarantee.
    process.stderr.write(`Release Guard hook could not run (${error.message}); CI still runs the checks.\n`);
  }
}
