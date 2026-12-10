// Usage: node scripts/check-syntax.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? walk(file) : [file];
  });
}

const scripts = ["bin", "src", "scripts"].flatMap(walk).filter((file) => /\.m?js$/.test(file));
for (const file of scripts) execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
const json = ["package.json", ".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", "hooks/hooks.json"].filter(existsSync);
for (const file of json) JSON.parse(readFileSync(file, "utf8"));
process.stdout.write(`Syntax OK: ${scripts.length} scripts, ${json.length} JSON files\n`);
