import assert from "node:assert/strict";
import test from "node:test";
import { addedLinesByCommit, listFiles, parseAddedLines, readText } from "../src/git.js";
import { commit, makeRepo, write } from "./helpers.js";

test("parseAddedLines tracks file and line numbers", () => {
  const diff = [
    "diff --git a/a.js b/a.js",
    "--- a/a.js",
    "+++ b/a.js",
    "@@ -1,0 +2,2 @@",
    "+one",
    "+two",
    "diff --git a/gone.js b/gone.js",
    "--- a/gone.js",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-old",
  ].join("\n");
  assert.deepEqual(parseAddedLines(diff), [
    { file: "a.js", line: 2, text: "one" },
    { file: "a.js", line: 3, text: "two" },
  ]);
});

test("addedLinesByCommit keeps lines removed by a later commit", () => {
  const repo = makeRepo();
  const base = commit(repo, { "a.txt": "start\n" });
  const added = commit(repo, { "a.txt": "start\nsecret line\n" });
  commit(repo, { "a.txt": "start\n" });
  const lines = addedLinesByCommit(repo, base, "HEAD");
  assert.deepEqual(lines, [{ file: "a.txt", line: 2, text: "secret line", commit: added }]);
});

test("listFiles includes untracked files and readText skips binaries", () => {
  const repo = makeRepo();
  commit(repo, { "tracked.txt": "x\n" });
  write(repo, { "new.txt": "y\n", "bin.dat": "a\0b" });
  assert.deepEqual(listFiles(repo).sort(), ["bin.dat", "new.txt", "tracked.txt"]);
  assert.equal(readText(repo, "bin.dat"), null);
  assert.equal(readText(repo, "new.txt"), "y\n");
});
