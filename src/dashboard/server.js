import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { CHECK_NAMES, CONFIG_FILE, DEFAULTS, compilePattern, loadConfig, mergeDefaults, readRawConfig, saveConfig, stripDefaults, validateConfig } from "../config.js";
import { git, tryGit } from "../git.js";
import { BUILTIN_RULES } from "../checks/secrets.js";
import { hookInstalled, installHook } from "../hooks/git-hook.js";
import { DEFAULT_RULES } from "../review.js";
import { CHECKS, resolveBase, runChecks, selectChecks } from "../runner.js";
import { scanReview } from "../review.js";
import { VERSION, WORKFLOW_FILE, generateWorkflow, workflowStatus, writeWorkflow } from "../workflow.js";

const STATIC = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};
const MAX_BODY = 1024 * 1024;
const MAX_SAMPLE = 200_000;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function sameToken(given, expected) {
  const a = Buffer.from(String(given ?? ""));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readJson(request) {
  if (!String(request.headers["content-type"] ?? "").startsWith("application/json")) throw new HttpError(415, "Send application/json");
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Request body is too large");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
  catch { throw new HttpError(400, "Body is not valid JSON"); }
}

function changedPaths(repo, files) {
  return git(repo, ["status", "--porcelain", "-z", "--untracked-files=all", "--", ...files])
    .split("\0").filter(Boolean).map((entry) => entry.slice(3));
}

export function displayPath(repo, home = homedir()) {
  const normalized = repo.replaceAll("\\", "/");
  const base = home.replaceAll("\\", "/");
  return normalized.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? `~${normalized.slice(base.length)}` : normalized;
}

export function createDashboard({ repo, configFile = CONFIG_FILE, token = randomBytes(32).toString("hex") }) {
  let port = 0;
  const managedFiles = [configFile.replaceAll("\\", "/"), WORKFLOW_FILE];

  function state() {
    let raw = null;
    let errors = [];
    try {
      raw = readRawConfig(repo, configFile);
      errors = raw ? validateConfig(raw) : [];
    } catch (error) { errors = [error.message]; }
    return {
      version: VERSION,
      repo,
      // Shown as ~/... so a shared screenshot does not reveal the account name.
      displayPath: displayPath(repo),
      name: repo.split(/[\\/]/).pop(),
      branch: tryGit(repo, ["branch", "--show-current"]) || "(detached)",
      configFile,
      exists: raw !== null,
      config: errors.length ? mergeDefaults({}) : mergeDefaults(raw ?? {}),
      errors,
      defaults: DEFAULTS,
      checks: CHECK_NAMES.map((name) => ({ name, job: CHECKS[name].job, title: CHECKS[name].title })),
      builtinRules: BUILTIN_RULES.map(({ id, name }) => ({ id, name })),
      reviewDefaults: DEFAULT_RULES.map(({ id, severity, message }) => ({ id, severity, message })),
      hook: { installed: hookInstalled(repo) },
      workflow: workflowStatus(repo),
      changes: changedPaths(repo, managedFiles),
    };
  }

  const routes = {
    "GET /api/state": () => state(),
    "POST /api/validate": ({ body }) => {
      const errors = validateConfig(body.config);
      return { errors, file: errors.length ? null : stripDefaults(mergeDefaults(body.config)) };
    },
    "PUT /api/config": ({ body }) => {
      const result = saveConfig(repo, body.config, configFile);
      if (!result.ok) throw Object.assign(new HttpError(422, "The policy is not valid"), { errors: result.errors });
      return { ok: true, state: state() };
    },
    // Reports where a pattern matches, never the matched text.
    "POST /api/pattern": ({ body }) => {
      const sample = String(body.sample ?? "").slice(0, MAX_SAMPLE);
      let pattern;
      try { pattern = compilePattern(String(body.pattern ?? ""), body.flags || ""); }
      catch (error) { return { valid: false, error: error.message, lines: [] }; }
      const lines = sample.split(/\r?\n/).flatMap((text, index) => (pattern.test(text.slice(0, 4000)) ? [index + 1] : []));
      return { valid: true, lines };
    },
    "POST /api/run": ({ body }) => {
      const config = loadConfig(repo, configFile);
      const selection = selectChecks(Array.isArray(body.checks) && body.checks.length ? body.checks.join(",") : "all", config);
      const base = body.full ? null : resolveBase(repo, config);
      const results = runChecks(selection, { repo, base, config, configFile });
      let review = null;
      try { review = scanReview({ repo, base, scope: base ? "working" : "all", config }); }
      catch (error) { review = { error: error.message, notes: [] }; }
      return { base, full: !base, results, review };
    },
    "POST /api/hook": () => installHook(repo),
    "POST /api/workflow/preview": ({ body }) => ({ content: generateWorkflow(mergeDefaults(body.config ?? {}), { ref: body.ref || undefined }) }),
    "POST /api/workflow": ({ body }) => {
      const result = writeWorkflow(repo, loadConfig(repo, configFile), { ref: body.ref || undefined, force: Boolean(body.force) });
      return { ...result, state: state() };
    },
    // Commits only the files the dashboard manages, so other staged work is never swept in.
    "POST /api/commit": ({ body }) => {
      const message = String(body.message ?? "").trim();
      if (!message) throw new HttpError(400, "Write a commit message");
      const files = changedPaths(repo, managedFiles);
      if (!files.length) throw new HttpError(409, "Nothing to commit: the policy and workflow are unchanged");
      git(repo, ["add", "--", ...files]);
      git(repo, ["commit", "--quiet", "-m", message, "--only", "--", ...files]);
      return { ok: true, commit: tryGit(repo, ["rev-parse", "--short", "HEAD"]), files, state: state() };
    },
  };

  const server = http.createServer(async (request, response) => {
    const send = (status, data, type = "application/json; charset=utf-8") => {
      response.writeHead(status, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      response.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
    };
    try {
      // Host and Origin checks stop DNS rebinding and other sites from reaching the API.
      const allowed = [`127.0.0.1:${port}`, `localhost:${port}`];
      if (!allowed.includes(request.headers.host)) throw new HttpError(403, "Unexpected Host header");
      const origin = request.headers.origin;
      if (origin && !allowed.some((host) => origin === `http://${host}`)) throw new HttpError(403, "Cross-origin requests are refused");
      const url = new URL(request.url, `http://${request.headers.host}`);

      if (request.method === "GET" && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        return send(200, readFileSync(new URL(`./${file}`, import.meta.url)), type);
      }
      const route = routes[`${request.method} ${url.pathname}`];
      if (!route) throw new HttpError(404, "Not found");
      if (!sameToken(request.headers["x-release-guard-token"], token)) throw new HttpError(403, "Missing or wrong session token; open the URL the dashboard printed");
      const body = request.method === "GET" ? {} : await readJson(request);
      return send(200, await route({ body }));
    } catch (error) {
      const status = error.status ?? 500;
      return send(status, { error: error.message, ...(error.errors ? { errors: error.errors } : {}) });
    }
  });

  return {
    server,
    token,
    listen(requested = 4545) {
      return new Promise((resolve, reject) => {
        const attempt = (candidate, triesLeft) => {
          const onError = (error) => {
            if (error.code === "EADDRINUSE" && triesLeft > 0) attempt(candidate + 1, triesLeft - 1);
            else reject(error);
          };
          server.once("error", onError);
          server.listen(candidate, "127.0.0.1", () => {
            server.off("error", onError);
            port = server.address().port;
            resolve({ port, url: `http://127.0.0.1:${port}/#token=${token}` });
          });
        };
        attempt(requested, requested === 0 ? 0 : 10);
      });
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

export function openBrowser(url) {
  const [command, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(command, args, { stdio: "ignore", detached: true, windowsHide: true }).unref(); }
  catch { /* The URL is printed as well, so a missing opener is harmless. */ }
}
