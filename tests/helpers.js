import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export function sh(repo, ...args) {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function makeRepo() {
  const repo = mkdtempSync(path.join(tmpdir(), "rg-repo-"));
  sh(repo, "init", "-q", "-b", "main");
  sh(repo, "config", "user.name", "Test");
  sh(repo, "config", "user.email", "test@example.invalid");
  sh(repo, "config", "commit.gpgsign", "false");
  sh(repo, "config", "core.hooksPath", ".git/hooks");
  return repo;
}

export function write(repo, files) {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(repo, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

export function commit(repo, files, message = "change") {
  write(repo, files);
  sh(repo, "add", "-A");
  sh(repo, "commit", "-q", "--allow-empty", "-m", message);
  return sh(repo, "rev-parse", "HEAD");
}

// Synthetic credentials are assembled at runtime so this repository never holds one.
export const fake = {
  githubToken: () => ["ghp", "_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join(""),
  awsKey: () => ["AKIA", "Z7Q2X9W4V6T1R3P8"].join(""),
  privateKey: () => ["-----BEGIN ", "PRIVATE KEY-----"].join(""),
  stripeKey: () => ["sk", "_live_", "51Hx9kQ2mZpL7vR3tYw8nB4c"].join(""),
};
