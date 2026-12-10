import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const TEST_FILE = /\.test\.(?:c|m)?(?:js|ts)$/;

export function requiredTestFiles(repo, dirs) {
  const found = [];
  const walk = (relative) => {
    let entries;
    try { entries = readdirSync(path.join(repo, relative), { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory() && entry.name !== "node_modules") walk(child);
      else if (entry.isFile() && TEST_FILE.test(entry.name)) found.push(child);
    }
  };
  for (const dir of dirs) walk(dir.replace(/\/+$/, ""));
  return [...new Set(found)].sort();
}

export function runNode(repo, args) {
  // An inherited NODE_TEST_CONTEXT makes the child report to a parent runner and exit 0 on failure.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const result = spawnSync(process.execPath, args, { cwd: repo, env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 10 * 60 * 1000 });
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/*
 * Runs the files directly with node --test rather than an npm script, so
 * whoever owns the test folders and the policy decides what runs; a change
 * to package.json cannot replace the suite with one that always passes.
 */
export function scanTests({ repo, config, run = runNode }) {
  const { dirs, nodeArgs } = config.tests;
  const files = requiredTestFiles(repo, dirs);
  if (!files.length) {
    return [{ id: "RG-TESTS-001", file: dirs.join(", "), message: `No required tests found in ${dirs.join(", ")}. Add *.test.js files there, or turn the tests check off.` }];
  }
  const { status, output } = run(repo, [...nodeArgs, "--test", ...files]);
  if (status === 0) return [];
  return [{
    id: "RG-TESTS-002",
    file: dirs.join(", "),
    message: `Required tests failed (exit ${status}).`,
    details: output.split(/\r?\n/).slice(-40).join("\n"),
  }];
}
