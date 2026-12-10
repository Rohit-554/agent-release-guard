import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";

export const MAX_FILE_BYTES = 1024 * 1024;

export function git(repo, args, input) {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: repo,
    encoding: "utf8",
    input,
    maxBuffer: 64 * 1024 * 1024,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
  });
}

export function tryGit(repo, args) {
  try { return git(repo, args).trim(); }
  catch { return null; }
}

export function repoRoot(dir) {
  return tryGit(dir, ["rev-parse", "--show-toplevel"]);
}

export function isZeroSha(value) {
  return /^0+$/.test(value ?? "");
}

const splitZ = (output) => output.split("\0").filter(Boolean).map((file) => file.replaceAll("\\", "/"));

export function changedFiles(repo, base, head = "HEAD") {
  return splitZ(git(repo, ["diff", "--name-only", "--diff-filter=ACMRD", "-z", `${base}...${head}`]));
}

export function addedFiles(repo, base, head = "HEAD") {
  return splitZ(git(repo, ["diff", "--name-only", "--diff-filter=ACMR", "-z", `${base}...${head}`]));
}

export function addedLines(repo, base, head = "HEAD") {
  return parseAddedLines(git(repo, ["diff", "--no-ext-diff", "--no-color", "--unified=0", `${base}...${head}`]));
}

// Every commit in the range, so a secret added and removed again before the push is still caught.
export function addedLinesByCommit(repo, base, head = "HEAD") {
  const log = git(repo, ["log", "--no-merges", "--no-ext-diff", "--no-color", "--unified=0", "--diff-filter=ACMR", "--format=%x00%H", "-p", `${base}..${head}`]);
  return log.split("\0").filter(Boolean).flatMap((chunk) => {
    const commit = chunk.slice(0, 40);
    return parseAddedLines(chunk.slice(40)).map((entry) => ({ ...entry, commit }));
  });
}

export function listFiles(repo) {
  return splitZ(git(repo, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]));
}

// Binary, oversized, missing and symlinked files return null and are not scanned.
export function readText(repo, file, limit = MAX_FILE_BYTES) {
  try {
    const absolute = path.join(repo, file);
    const stat = lstatSync(absolute);
    if (!stat.isFile() || stat.size > limit) return null;
    const content = readFileSync(absolute, "utf8");
    return content.includes("\0") ? null : content;
  } catch {
    return null;
  }
}

function headerPath(line) {
  let value = line.slice(4);
  if (value.startsWith("\"")) value = JSON.parse(value);
  return value.startsWith("b/") ? value.slice(2) : null;
}

export function parseAddedLines(diff) {
  const result = [];
  let file = null;
  let lineNumber = 0;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+++ ")) {
      file = headerPath(line);
    } else if (line.startsWith("@@")) {
      const match = line.match(/\+(\d+)(?:,\d+)?\s/);
      if (match) lineNumber = Number(match[1]);
    } else if (line.startsWith("+")) {
      if (file) result.push({ file, line: lineNumber, text: line.slice(1) });
      lineNumber += 1;
    } else if (line.startsWith(" ")) {
      lineNumber += 1;
    }
  }
  return result;
}
