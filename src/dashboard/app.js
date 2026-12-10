// Every value from the policy is rendered with textContent, never innerHTML: a policy file can come from anyone.
const $ = (selector) => document.querySelector(selector);
const fill = (el, ...children) => el.replaceChildren(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== "string") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// The session token arrives in the URL fragment, which browsers never send to a server or a log.
const hashParams = new URLSearchParams(location.hash.slice(1));
const fromHash = hashParams.get("token");
if (fromHash) {
  sessionStorage.setItem("rg-token", fromHash);
  history.replaceState(null, "", `${location.pathname}${hashParams.get("section") ? `#${hashParams.get("section")}` : ""}`);
}
const TOKEN = sessionStorage.getItem("rg-token");

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: { "X-Release-Guard-Token": TOKEN ?? "", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
  if (!response.ok) throw Object.assign(new Error(data.error ?? `HTTP ${response.status}`), { errors: data.errors });
  return data;
}

let server = null;
let config = null;
let savedJson = "";
let errors = [];
let lastRun = null;
let section = "overview";
const linked = location.hash.slice(1);
let validateTimer = null;

const clone = (value) => JSON.parse(JSON.stringify(value));
const dirty = () => JSON.stringify(config) !== savedJson;

function toast(message, kind = "") {
  const el = $("#toast");
  el.textContent = message;
  el.className = `show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = ""; }, kind === "error" ? 6000 : 3000);
}

function adopt(state) {
  server = state;
  config = clone(state.config);
  savedJson = JSON.stringify(config);
  errors = state.errors;
}

function changed() {
  updateChrome();
  clearTimeout(validateTimer);
  validateTimer = setTimeout(async () => {
    try {
      errors = (await api("POST", "/api/validate", { config })).errors;
      renderErrors();
      updateChrome();
    } catch (error) { toast(error.message, "error"); }
  }, 350);
}

function updateChrome() {
  $("#repo-label").textContent = `${server.name} · ${server.branch}`;
  const pill = $("#save-state");
  if (errors.length) { pill.textContent = `${errors.length} problem${errors.length === 1 ? "" : "s"}`; pill.className = "pill fail"; }
  else if (dirty()) { pill.textContent = "Unsaved changes"; pill.className = "pill warn"; }
  else if (!server.exists) { pill.textContent = "Defaults, not saved yet"; pill.className = "pill warn"; }
  else { pill.textContent = "Saved"; pill.className = "pill ok"; }
  $("#save").disabled = errors.length > 0 || (!dirty() && server.exists);
  $("#commit-open").disabled = !server.changes.length;
}

/* ---------- Form building blocks ---------- */

function card(title, description, ...content) {
  return h("section", { class: "card" }, h("h2", { text: title }), description ? h("p", { class: "muted", text: description }) : null, ...content);
}

function toggle(title, description, get, set) {
  return h("label", { class: "toggle" },
    h("input", { type: "checkbox", checked: Boolean(get()), onchange: (event) => { set(event.target.checked); changed(); } }),
    h("div", {}, h("div", { class: "title", text: title }), description ? h("div", { class: "muted", text: description }) : null));
}

function field(label, input) {
  return h("label", {}, h("span", { text: label }), input);
}

function textInput(get, set, placeholder = "") {
  return h("input", { value: get() ?? "", placeholder, oninput: (event) => { set(event.target.value); changed(); } });
}

function listEditor(list, placeholder) {
  const box = h("div");
  const draw = () => {
    box.replaceChildren(
      ...list.map((value, index) => h("div", { class: "list-row" },
        h("input", { value, oninput: (event) => { list[index] = event.target.value; changed(); } }),
        h("button", { class: "small danger", type: "button", text: "Remove", onclick: () => { list.splice(index, 1); draw(); changed(); } }))),
      h("div", { class: "list-row" },
        h("input", { placeholder: placeholder ? `e.g. ${placeholder}` : "", onkeydown: (event) => { if (event.key === "Enter") { event.preventDefault(); add(event.target); } } }),
        h("button", { class: "small", type: "button", text: "Add", onclick: (event) => add(event.target.previousSibling) })),
    );
  };
  const add = (input) => {
    const value = input.value.trim();
    if (!value) return;
    list.push(value);
    draw();
    changed();
    box.querySelector(".list-row:last-child input").focus();
  };
  draw();
  return box;
}

/*
 * columns: { key, label, placeholder, type, grow, options, list }. A list
 * column edits an array as comma-separated text.
 */
function tableEditor(rows, columns, empty) {
  const box = h("div");
  const draw = () => {
    box.replaceChildren(
      rows.length ? h("div", { class: "table-head" }, ...columns.map((column) => h("span", { class: column.grow ? "grow" : "", text: column.label })), h("span", { class: "spacer" })) : h("p", { class: "muted", text: "None yet." }),
      ...rows.map((row, index) => h("div", { class: "table-row" },
        ...columns.map((column) => {
          const read = () => (column.list ? (row[column.key] ?? []).join(", ") : row[column.key] ?? "");
          const write = (value) => {
            row[column.key] = column.list ? value.split(",").map((part) => part.trim()).filter(Boolean) : value;
            if (!column.list && value === "" && column.optional) delete row[column.key];
            changed();
          };
          if (column.options) {
            return h("select", { class: column.grow ? "grow" : "", onchange: (event) => write(event.target.value) },
              ...column.options.map((option) => h("option", { value: option, text: option, selected: read() === option })));
          }
          return h("input", { class: column.grow ? "grow" : "", type: column.type ?? "text", value: read(), placeholder: column.placeholder ?? "", "aria-label": column.label, oninput: (event) => write(event.target.value) });
        }),
        h("button", { class: "small danger", type: "button", text: "Remove", onclick: () => { rows.splice(index, 1); draw(); changed(); } }))),
      h("button", { class: "small", type: "button", text: "Add", onclick: () => { rows.push(empty()); draw(); changed(); } }),
    );
  };
  draw();
  return box;
}

const statusPill = (status) => h("span", { class: `pill ${{ pass: "ok", fail: "fail", incomplete: "fail", skipped: "" }[status] ?? ""}`, text: status });

/* ---------- Sections ---------- */

const SECTIONS = {
  overview: { label: "Overview", render: renderOverview },
  checks: { label: "Checks", render: renderChecks },
  secrets: { label: "Secret scan", render: renderSecrets },
  forbidden: { label: "Forbidden values", render: renderForbidden },
  audit: { label: "Dependency audit", render: renderAudit },
  tests: { label: "Required tests", render: renderTests },
  review: { label: "Review notes", render: renderReview },
  ci: { label: "Hooks and CI", render: renderCi },
  raw: { label: "Raw JSON", render: renderRaw },
};

function renderOverview() {
  const enabled = server.checks.filter((check) => config.checks[check.name]);
  const picks = Object.fromEntries(server.checks.map((check) => [check.name, config.checks[check.name]]));
  let full = !lastRun || lastRun.full;
  const results = h("div");
  const drawResults = () => {
    if (!lastRun) return results.replaceChildren(h("p", { class: "muted", text: "Run the checks to see results here. They use the saved policy." }));
    fill(results,
      h("p", { class: "muted", text: lastRun.full ? "Scanned every file." : `Compared with ${lastRun.base.slice(0, 12)}.` }),
      ...lastRun.results.map((result) => h("div", { class: "result" },
        h("div", { class: "row" }, h("strong", { text: server.checks.find((check) => check.name === result.check).title }), h("code", { text: result.job }), statusPill(result.status)),
        result.error ? h("p", { class: "muted", text: `Could not complete: ${result.error}. This is not a pass.` }) : null,
        ...result.findings.map((item) => h("div", { class: "finding" },
          h("div", { class: "where", text: `${item.id}${item.rule ? `/${item.rule}` : ""}  ${item.file ?? ""}${item.line ? `:${item.line}` : ""}${item.commit ? ` (commit ${item.commit})` : ""}` }),
          h("div", { text: item.message }),
          item.details ? h("pre", { text: item.details }) : null)))),
      lastRun.review?.notes?.length ? h("div", { class: "result" }, h("strong", { text: "Review notes (advisory)" }),
        ...lastRun.review.notes.map((note) => h("div", { class: "finding" },
          h("div", { class: "where", text: `${note.severity.toUpperCase()} ${note.id}  ${note.file}${note.line ? `:${note.line}` : ""}` }),
          h("div", { text: note.message })))) : null,
    );
  };
  drawResults();
  const run = async (button) => {
    if (dirty()) toast("Checks run against the saved policy; save first to include your edits.");
    button.disabled = true;
    button.textContent = "Running…";
    try {
      lastRun = await api("POST", "/api/run", { checks: Object.keys(picks).filter((name) => picks[name]), full });
      drawResults();
    } catch (error) { toast(error.message, "error"); }
    finally { button.disabled = false; button.textContent = "Run checks"; }
  };
  return [
    h("h1", { text: "Overview" }),
    card("Repository", null, h("div", { class: "grid" },
      stat("Path", server.displayPath),
      stat("Branch", server.branch),
      stat("Policy", server.exists ? server.configFile : "Not created yet (defaults)"),
      stat("Checks on", enabled.map((check) => check.job).join(", ") || "none"),
      stat("Pre-push hook", server.hook.installed ? "Installed" : "Not installed"),
      stat("CI workflow", { missing: "Not generated", generated: "Generated", custom: "Hand-written" }[server.workflow]),
      stat("Uncommitted", server.changes.join(", ") || "Nothing"))),
    card("Run checks", "Runs on this machine against the working tree. The audit needs network access; required tests run your test files.",
      h("div", { class: "row" },
        ...server.checks.map((check) => h("label", { class: "row" },
          h("input", { type: "checkbox", checked: picks[check.name], onchange: (event) => { picks[check.name] = event.target.checked; } }), check.title)),
        h("label", { class: "row" }, h("input", { type: "checkbox", checked: full, onchange: (event) => { full = event.target.checked; } }), "Every file, not just unpushed commits"),
        h("button", { class: "primary", type: "button", text: "Run checks", onclick: (event) => run(event.target) })),
      results),
  ];
}

function stat(label, value) {
  return h("div", { class: "stat" }, h("div", { class: "label", text: label }), h("div", { class: "value", text: value }));
}

const CHECK_HELP = {
  secrets: "Keys, tokens, passwords and private keys in added lines, plus tracked .env and key files.",
  forbidden: "Production hosts, IDs and live keys in code that also runs on staging, preview or a laptop.",
  audit: "npm audit advisories at or above a severity, with dated exceptions.",
  tests: "Tests that must pass on every pull request, such as access-control or tenant-isolation tests.",
};

function renderChecks() {
  return [
    h("h1", { text: "Checks" }),
    card("Blocking checks", "Each check that is on runs in CI as its own status check and can stop a push. Off means skipped everywhere.",
      ...server.checks.map((check) => toggle(`${check.title} (${check.job})`, CHECK_HELP[check.name], () => config.checks[check.name], (value) => { config.checks[check.name] = value; }))),
    card("Base branch", "Pull requests usually target this branch. It is the comparison point for a new branch with no upstream.",
      field("Branch", textInput(() => config.baseBranch, (value) => { config.baseBranch = value; }, "main"))),
  ];
}

function renderSecrets() {
  const s = config.secrets;
  const tester = { pattern: "", flags: "", sample: "" };
  const outcome = h("p", { class: "muted" });
  const test = async () => {
    try {
      const result = await api("POST", "/api/pattern", tester);
      outcome.textContent = !result.valid ? `Invalid pattern: ${result.error}` : result.lines.length ? `Matches on line ${result.lines.join(", ")}.` : "No match.";
      outcome.className = !result.valid ? "pill fail" : result.lines.length ? "pill ok" : "pill";
    } catch (error) { toast(error.message, "error"); }
  };
  return [
    h("h1", { text: "Secret scan" }),
    card("Built-in rules", "Turn off a rule that misfires in this repository. Prefer a precise exclude or the release-guard:allow-secret marker when only one line is affected.",
      h("div", { class: "rules" }, ...server.builtinRules.map((rule) => h("label", {},
        h("input", {
          type: "checkbox",
          checked: !s.disabledRules.includes(rule.id),
          onchange: (event) => {
            s.disabledRules = event.target.checked ? s.disabledRules.filter((id) => id !== rule.id) : [...s.disabledRules, rule.id];
            changed();
          },
        }),
        h("span", { text: rule.name }), h("code", { text: rule.id }))))),
    card("Custom rules", "Add formats only your team uses, such as internal API keys. Patterns are JavaScript regular expressions.",
      tableEditor(s.rules, [
        { key: "id", label: "ID (kebab-case)", placeholder: "acme-key" },
        { key: "name", label: "Name", placeholder: "Acme API key" },
        { key: "pattern", label: "Pattern", placeholder: "acme_[a-z0-9]{32}", grow: true },
        { key: "flags", label: "Flags", placeholder: "i", optional: true },
      ], () => ({ id: "", name: "", pattern: "" }))),
    card("Try a pattern", "Paste sample text to see which lines match. Nothing is saved, and matches are reported by line number only.",
      field("Pattern", h("input", { class: "mono", placeholder: "acme_[a-z0-9]{32}", oninput: (event) => { tester.pattern = event.target.value; } })),
      field("Flags", h("input", { placeholder: "i", oninput: (event) => { tester.flags = event.target.value; } })),
      field("Sample text", h("textarea", { class: "mono", oninput: (event) => { tester.sample = event.target.value; } })),
      h("div", { class: "row" }, h("button", { type: "button", text: "Test", onclick: test }), outcome)),
    card("Excluded paths", "Glob patterns the line scan skips, such as test fixtures. Tracked .env and key files are still reported unless excluded here.",
      listEditor(s.exclude, "fixtures/**")),
  ];
}

function renderForbidden() {
  const f = config.forbidden;
  return [
    h("h1", { text: "Forbidden values" }),
    card("Production hosts", "A host also covers its subdomains. Use * for part of one label, for example app-*.vercel.app.",
      listEditor(f.hosts, "example.com")),
    card("Hosts that stay allowed", "Staging and preview hosts that would otherwise match, for example staging.example.com.",
      listEditor(f.excludeHosts, "staging.example.com")),
    card("Forbidden values", "Exact text that must not appear in deployed code: live key prefixes, production account or organisation IDs.",
      listEditor(f.values, "pk_live_")),
    card("Safe patterns", "Regular expressions for lines that may hold a production value because they are guarded, for example \\bisProduction\\(\\).",
      listEditor(f.safePatterns, "\\bisProduction\\(\\)")),
    card("Allowed exceptions", "A value that is genuinely safe in one place. Every entry needs a reason a reviewer can check.",
      tableEditor(f.allow, [
        { key: "path", label: "Path (glob)", placeholder: "src/links.js" },
        { key: "value", label: "Value", placeholder: "docs.example.com" },
        { key: "reason", label: "Reason", placeholder: "Public documentation link", grow: true },
      ], () => ({ path: "", value: "", reason: "" }))),
    card("Scanned paths", "Which files count as deployed code. The policy file itself is never scanned.",
      h("h3", { text: "Include" }), listEditor(f.paths, "src/**"),
      h("h3", { text: "Exclude" }), listEditor(f.exclude, "docs/**")),
  ];
}

function renderAudit() {
  const a = config.audit;
  return [
    h("h1", { text: "Dependency audit" }),
    card("Threshold", "Runs npm audit on package-lock.json. A missing lockfile or an audit that cannot reach the registry fails as incomplete, never as a pass.",
      field("Block at or above", h("select", { onchange: (event) => { a.severity = event.target.value; changed(); } },
        ...["critical", "high", "moderate", "low"].map((level) => h("option", { value: level, text: level, selected: a.severity === level })))),
      toggle("Production dependencies only", "Pass --omit=dev to npm audit.", () => a.omitDev, (value) => { a.omitDev = value; })),
    card("Exceptions", "An advisory that does not affect you. It counts until its expiry date, then blocks again.",
      tableEditor(a.exceptions, [
        { key: "id", label: "Advisory ID", placeholder: "GHSA-xxxx-xxxx-xxxx" },
        { key: "reason", label: "Reason", placeholder: "Not reachable: feature disabled", grow: true },
        { key: "expires", label: "Expires", type: "date" },
      ], () => ({ id: "", reason: "", expires: "" }))),
  ];
}

function renderTests() {
  const t = config.tests;
  return [
    h("h1", { text: "Required tests" }),
    card("Test folders", "Every *.test.js, .mjs, .cjs or .ts file in these folders runs with node --test. No files, or one failing test, fails the check. Protect these folders with CODEOWNERS.",
      listEditor(t.dirs, "tests/security")),
    card("Node flags", "Extra flags for node, such as --experimental-strip-types for TypeScript tests.",
      listEditor(t.nodeArgs, "--experimental-strip-types")),
  ];
}

function renderReview() {
  const r = config.review;
  return [
    h("h1", { text: "Review notes" }),
    card("Built-in notes", "Advisory only: notes never block a push or a merge.",
      toggle("Use the built-in notes", null, () => r.defaults, (value) => { r.defaults = value; }),
      ...server.reviewDefaults.map((rule) => h("p", {}, h("code", { text: rule.id }), " ", h("span", { class: "muted", text: rule.message })))),
    card("Custom notes", "Point reviewers at paths that matter to you. Separate several globs with commas.",
      tableEditor(r.rules, [
        { key: "id", label: "ID", placeholder: "billing" },
        { key: "paths", label: "Paths", placeholder: "billing/**, src/payments/**", list: true, grow: true },
        { key: "severity", label: "Severity", options: ["high", "medium", "low"] },
        { key: "message", label: "Message", placeholder: "Billing changed: ask finance to review.", grow: true },
      ], () => ({ id: "", paths: [], severity: "medium", message: "" }))),
  ];
}

function renderCi() {
  const preview = h("pre", { class: "mono", hidden: true });
  let ref = "";
  const write = async (force) => {
    try {
      const result = await api("POST", "/api/workflow", { ref, force });
      result.ok ? toast(result.message) : toast(result.message, "error");
      adoptServer(result.state);
    } catch (error) { toast(error.message, "error"); }
  };
  return [
    h("h1", { text: "Hooks and CI" }),
    card("Checks that stop a push", "The local pre-push hook and the Claude Code hook run these. Keep them fast; CI runs everything.",
      h("div", { class: "row" }, ...server.checks.map((check) => h("label", { class: "row" },
        h("input", {
          type: "checkbox",
          checked: config.hooks.blockOn.includes(check.name),
          onchange: (event) => {
            config.hooks.blockOn = event.target.checked ? [...config.hooks.blockOn, check.name] : config.hooks.blockOn.filter((name) => name !== check.name);
            changed();
          },
        }), check.title)))),
    card("Git pre-push hook", server.hook.installed ? "A pre-push hook is installed in this clone." : "Installs .git/hooks/pre-push in this clone. An existing hook is never overwritten.",
      h("button", {
        type: "button",
        text: server.hook.installed ? "Installed" : "Install hook",
        disabled: server.hook.installed,
        onclick: async () => {
          try {
            const result = await api("POST", "/api/hook", {});
            result.ok ? toast(result.message) : toast(result.message, "error");
            adoptServer(await api("GET", "/api/state"));
          } catch (error) { toast(error.message, "error"); }
        },
      })),
    card("GitHub Actions workflow", "Writes .github/workflows/release-guard.yml with one job per check that is on. Then require those job names in branch protection. Save the policy first: the workflow is built from the saved file.",
      field("Action version (tag or commit SHA; a SHA is safest)", h("input", { placeholder: `v${server.version}`, oninput: (event) => { ref = event.target.value.trim(); } })),
      h("div", { class: "row" },
        h("button", {
          type: "button",
          text: "Preview",
          onclick: async () => {
            try {
              preview.textContent = (await api("POST", "/api/workflow/preview", { config, ref })).content;
              preview.hidden = false;
            }
            catch (error) { toast(error.message, "error"); }
          },
        }),
        server.workflow === "custom"
          ? h("span", { class: "muted", text: "A hand-written workflow exists at that path; it will not be replaced." })
          : h("button", { class: "primary", type: "button", text: server.workflow === "generated" ? "Regenerate workflow" : "Write workflow", onclick: () => write(server.workflow === "generated") })),
      preview),
  ];
}

function renderRaw() {
  const area = h("textarea", { class: "code", spellcheck: false });
  api("POST", "/api/validate", { config }).then((result) => {
    area.value = JSON.stringify(result.file ?? config, null, 2);
  }).catch((error) => toast(error.message, "error"));
  return [
    h("h1", { text: "Raw JSON" }),
    card("release-guard.config.json", "What Save writes: only the settings that differ from the defaults. Edit and apply to load it into the form.",
      area,
      h("div", { class: "row" }, h("button", {
        type: "button",
        text: "Apply to form",
        onclick: async () => {
          let parsed;
          try { parsed = JSON.parse(area.value); }
          catch (error) { return toast(`Not valid JSON: ${error.message}`, "error"); }
          const result = await api("POST", "/api/validate", { config: parsed });
          if (result.errors.length) { errors = result.errors; renderErrors(); updateChrome(); return toast("Fix the problems listed above first.", "error"); }
          const merged = clone(server.defaults);
          merged.baseBranch = parsed.baseBranch ?? merged.baseBranch;
          for (const key of Object.keys(server.defaults)) {
            if (parsed[key] && typeof parsed[key] === "object") Object.assign(merged[key], parsed[key]);
          }
          config = merged;
          changed();
          toast("Applied. Save to write the file.");
        },
      }))),
  ];
}

/* ---------- Shell ---------- */

function renderErrors() {
  const box = $("#errors");
  if (!box) return;
  box.replaceChildren();
  box.hidden = !errors.length;
  if (errors.length) box.append(h("strong", { text: "The policy has problems and cannot be saved:" }), h("ul", {}, ...errors.map((text) => h("li", { text }))));
}

function render() {
  $("#nav").replaceChildren(...Object.entries(SECTIONS).map(([key, value]) => h("button", {
    type: "button",
    "aria-current": key === section ? "page" : null,
    onclick: () => { section = key; history.replaceState(null, "", `#${key}`); render(); $("#main").focus(); },
  }, h("span", { text: value.label }), SECTIONS[key].badge?.() ?? null)));
  $("#main").replaceChildren(h("div", { id: "errors", class: "errors", hidden: true }), ...SECTIONS[section].render());
  renderErrors();
  updateChrome();
}

function adoptServer(state) {
  const keepEdits = dirty() ? config : null;
  server = state;
  if (keepEdits) config = keepEdits;
  else adopt(state);
  render();
}

async function save() {
  try {
    const result = await api("PUT", "/api/config", { config });
    adopt(result.state);
    render();
    toast(`Saved ${server.configFile}.`);
  } catch (error) {
    if (error.errors) { errors = error.errors; renderErrors(); updateChrome(); }
    toast(error.message, "error");
  }
}

function setupCommit() {
  const dialog = $("#commit-dialog");
  $("#commit-open").addEventListener("click", () => {
    if (dirty()) return toast("Save the policy before committing.", "error");
    $("#commit-files").textContent = server.changes.join("\n");
    dialog.showModal();
  });
  $("#commit-cancel").addEventListener("click", () => dialog.close());
  $("#commit-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const result = await api("POST", "/api/commit", { message: $("#commit-message").value });
      dialog.close();
      adopt(result.state);
      render();
      toast(`Committed ${result.commit}: ${result.files.join(", ")}. Push when you are ready.`);
    } catch (error) { toast(error.message, "error"); }
  });
}

async function start() {
  if (!TOKEN) {
    document.body.replaceChildren(h("main", {}, h("h1", { text: "Session token missing" }), h("p", { text: "Open the full link that release-guard dashboard printed in your terminal." })));
    return;
  }
  try {
    adopt(await api("GET", "/api/state"));
  } catch (error) {
    document.body.replaceChildren(h("main", {}, h("h1", { text: "Cannot reach the dashboard" }), h("p", { text: error.message })));
    return;
  }
  if (SECTIONS[linked]) section = linked;
  $("#save").addEventListener("click", save);
  setupCommit();
  window.addEventListener("beforeunload", (event) => { if (dirty()) event.preventDefault(); });
  window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "s") { event.preventDefault(); if (!$("#save").disabled) save(); }
  });
  render();
}

start();
