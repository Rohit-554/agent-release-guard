import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { isZeroSha, tryGit } from "../git.js";
import { formatReview, scanReview } from "../review.js";
import { formatCheck, runChecks } from "../runner.js";

export const HOOK_MARKER = "# release-guard pre-push hook";
const BIN = fileURLToPath(new URL("../../bin/release-guard.js", import.meta.url));

export function hookChecks(config) {
  return config.hooks.blockOn.filter((name) => config.checks[name]).map((name) => ({ name, skip: false }));
}

function remoteBase(repo, remote, config) {
  for (const ref of [`refs/remotes/${remote}/${config.baseBranch}`, `refs/remotes/${remote}/HEAD`]) {
    const sha = tryGit(repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    if (sha) return sha;
  }
  return null;
}

const isCommit = (repo, sha) => tryGit(repo, ["cat-file", "-t", sha]) === "commit";

/*
 * Git feeds one line per ref: <local ref> <local sha> <remote ref> <remote sha>.
 * Only a blocking finding stops the push; a check that cannot run locally is
 * reported and left to CI, so an offline laptop can still push.
 */
export function reviewPush({ repo, remote = "origin", input, write = (text) => process.stdout.write(text) }) {
  const config = loadConfig(repo);
  const selection = hookChecks(config);
  let blocked = false;
  for (const row of input.split(/\r?\n/).filter(Boolean)) {
    const [localRef, localSha, remoteRef, remoteSha] = row.split(" ");
    if (!localSha || isZeroSha(localSha) || !isCommit(repo, localSha)) continue;
    const base = !isZeroSha(remoteSha) && isCommit(repo, remoteSha) ? remoteSha : remoteBase(repo, remote, config);
    write(`\nRelease Guard: ${localRef} -> ${remoteRef}\n`);
    for (const result of runChecks(selection, { repo, base, head: localSha, config })) {
      write(`${formatCheck(result)}\n`);
      if (result.status === "fail") blocked = true;
    }
    if (base) {
      try {
        const report = scanReview({ repo, base, head: localSha, config });
        if (report.notes.length) write(`${formatReview(report)}\n`);
      } catch { /* Notes are advisory; a failure here must not stop the push. */ }
    }
  }
  if (blocked) write("\nPush stopped by Release Guard. Fix the findings above and push again. CI runs the same checks.\n");
  return blocked;
}

function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function hookPath(repo) {
  return path.resolve(repo, tryGit(repo, ["rev-parse", "--git-path", "hooks/pre-push"]));
}

// Never replaces someone else's hook: the user merges it by hand instead.
export function installHook(repo) {
  const hooksPath = tryGit(repo, ["config", "--get", "core.hooksPath"]);
  if (hooksPath && path.resolve(repo, hooksPath) !== path.resolve(repo, ".git/hooks")) {
    return { ok: false, message: `core.hooksPath is set to ${hooksPath}. Add this line to the pre-push hook there: node ${shellQuote(BIN.replaceAll("\\", "/"))} pre-push "$1"` };
  }
  const hook = hookPath(repo);
  if (existsSync(hook)) return { ok: false, message: `A pre-push hook already exists at ${hook}. It was left unchanged; add: node ${shellQuote(BIN.replaceAll("\\", "/"))} pre-push "$1"` };
  mkdirSync(path.dirname(hook), { recursive: true });
  writeFileSync(hook, `#!/bin/sh\n${HOOK_MARKER}: stops a push that adds a secret or a forbidden value.\nexec node ${shellQuote(BIN.replaceAll("\\", "/"))} pre-push "$1"\n`, { flag: "wx", mode: 0o755 });
  chmodSync(hook, 0o755);
  const note = /[\\/]_npx[\\/]/.test(BIN) ? " It points into the npx cache; install release-guard as a dev dependency or globally so the path stays valid." : "";
  return { ok: true, message: `Installed pre-push hook: ${hook}.${note}` };
}

export function hookInstalled(repo) {
  const hook = hookPath(repo);
  return existsSync(hook);
}
