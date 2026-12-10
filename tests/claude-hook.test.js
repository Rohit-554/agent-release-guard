import assert from "node:assert/strict";
import test from "node:test";
import { pushTarget, review } from "../src/hooks/claude-hook.js";
import { commit, fake, makeRepo, sh } from "./helpers.js";

const event = (command, cwd) => ({ tool_name: "Bash", tool_input: { command }, cwd });

test("recognises git push forms", () => {
  assert.ok(pushTarget(event("git push origin main", "/r")));
  assert.ok(pushTarget(event("npm test && git -C ../app push", "/r")));
  assert.equal(pushTarget(event("git status", "/r")), null);
  assert.equal(pushTarget({ tool_name: "Read", tool_input: {} }), null);
});

test("repositories without a policy are left alone", () => {
  const repo = makeRepo();
  commit(repo, { "a.js": `const k = "${fake.githubToken()}";\n` });
  assert.deepEqual(review(event("git push", repo)), { code: 0 });
});

test("a push adding a secret is refused with findings", () => {
  const remote = makeRepo();
  commit(remote, { "release-guard.config.json": '{ "schemaVersion": 1 }\n' });
  const repo = makeRepo();
  sh(repo, "remote", "add", "origin", remote);
  sh(repo, "fetch", "-q", "origin");
  sh(repo, "checkout", "-q", "-b", "work", "origin/main");
  commit(repo, { "a.js": `const k = "${fake.githubToken()}";\n` });
  const result = review(event("git push -u origin work", repo));
  assert.equal(result.code, 2);
  assert.match(result.message, /RG-SECRET-001/);
  assert.ok(!result.message.includes(fake.githubToken()));
});
