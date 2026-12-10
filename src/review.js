import { REVIEW_LEVELS, matchesAny } from "./config.js";
import { addedLines, changedFiles, git, listFiles, parseAddedLines, readText } from "./git.js";

const MIGRATIONS = ["**/migrations/**", "**/migrate/**", "**/*.migration.*", "**/schema.prisma"];
const DESTRUCTIVE_SQL = /\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA|COLUMN)|TRUNCATE\s+(?:TABLE\s+)?\w|ALTER\s+TABLE\s+\S+\s+DROP\b|DELETE\s+FROM\s+\w+\s*;)/i;

export const DEFAULT_RULES = [
  {
    id: "RG-REVIEW-AUTH",
    severity: "high",
    paths: ["**/auth.*", "**/auth/**", "**/middleware.*", "**/permissions.*", "**/roles.*", "**/session.*", "**/*policy*.*"],
    message: "Authorization code changed. Check the allowed role, a wrong role, another user's or tenant's data, and a signed-out request.",
  },
  {
    id: "RG-REVIEW-MIGRATION",
    severity: "high",
    paths: MIGRATIONS,
    message: "Database migration changed. Check ordering against deploys, a backup, and the rollback or forward fix.",
  },
  {
    id: "RG-REVIEW-DEPLOY",
    severity: "high",
    paths: [".github/workflows/**", "vercel.json", "netlify.toml", "fly.toml", "render.yaml", "**/Dockerfile", "**/docker-compose*.yml", "**/*.tf", "**/k8s/**", "**/helm/**"],
    message: "Deployment or CI configuration changed. Check which secrets and environments it can reach and that workflow permissions are minimal.",
  },
];

/*
 * Notes point a reviewer at risky changes. They never block, so a rule can be
 * broad without stopping anyone's work.
 */
export function review({ config, files, lines }) {
  const notes = [];
  const rules = [...(config.review.defaults ? DEFAULT_RULES : []), ...config.review.rules.map((rule) => ({ severity: "medium", ...rule }))];
  for (const rule of rules) {
    const hit = files.find((file) => matchesAny(file, rule.paths));
    if (hit) notes.push({ id: rule.id, severity: rule.severity, file: hit, message: rule.message });
  }
  if (config.review.defaults) {
    for (const entry of lines) {
      if (matchesAny(entry.file, MIGRATIONS) && DESTRUCTIVE_SQL.test(entry.text)) {
        notes.push({ id: "RG-REVIEW-SQL", severity: "high", file: entry.file, line: entry.line, message: "Destructive SQL added. Confirm the target, a backup and how to recover the data." });
      }
    }
  }
  return notes.sort((a, b) => REVIEW_LEVELS.indexOf(a.severity) - REVIEW_LEVELS.indexOf(b.severity) || a.id.localeCompare(b.id));
}

// Uncommitted and untracked work since the fork point, for a review before the first commit.
function workingChanges(repo, base) {
  const fork = git(repo, ["merge-base", base, "HEAD"]).trim();
  const untracked = git(repo, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
  const tracked = git(repo, ["diff", "--name-only", "-z", fork]).split("\0").filter(Boolean);
  const lines = parseAddedLines(git(repo, ["diff", "--no-ext-diff", "--no-color", "--unified=0", fork]));
  for (const file of untracked) {
    readText(repo, file)?.split(/\r?\n/).forEach((text, index) => { if (text) lines.push({ file, line: index + 1, text }); });
  }
  return { files: [...new Set([...tracked, ...untracked])], lines };
}

export function scanReview({ repo, base, head = "HEAD", scope = "commits", config }) {
  if (!["commits", "working", "all"].includes(scope)) throw new Error("scope must be commits, working or all");
  let changes;
  if (scope === "all") changes = { files: listFiles(repo), lines: [] };
  else if (!base) throw new Error("No comparison base found. Pass --base <ref>, or --scope all");
  else if (scope === "working") changes = workingChanges(repo, base);
  else changes = { files: changedFiles(repo, base, head), lines: addedLines(repo, base, head) };
  return { scope, changedFiles: changes.files, notes: review({ config, ...changes }) };
}

export function formatReview(report) {
  const lines = [`Review notes (advisory, never blocking): ${report.notes.length} for ${report.changedFiles.length} changed file${report.changedFiles.length === 1 ? "" : "s"}`];
  if (!report.notes.length) lines.push("No notes. This is not a security certification.");
  for (const note of report.notes) {
    lines.push(`[${note.severity.toUpperCase()}] ${note.id} (${note.file}${note.line ? `:${note.line}` : ""}): ${note.message}`);
  }
  return lines.join("\n");
}
