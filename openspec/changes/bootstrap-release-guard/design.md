# Design

## Context

Greenfield repository. The tool must run in three places from one code base: a developer's machine (CLI, Git hook, Claude Code hook, dashboard), and GitHub Actions. Requirements are in `specs/`.

## Goals / Non-Goals

**Goals:**
- Zero runtime dependencies: Node 20+ standard library and the `git` binary only, so the action and hooks start fast and add no supply-chain risk.
- One policy file per repository, editable by hand or from the dashboard, with the same validation in both.
- Fail closed: an error inside a check is `incomplete` (exit 2), never a pass.

**Non-Goals:**
- Hosted service, accounts or telemetry.
- Languages other than JavaScript for the audit and tests checks (the secret and forbidden-value scans are language-agnostic).
- Rewriting Git history or rotating leaked secrets.

## Decisions

- **Layout.** `src/config.js` (defaults, validation, glob matching), `src/git.js`, one module per check under `src/checks/`, `src/review.js`, `src/runner.js` (registry, base resolution, formatting), `src/workflow.js`, `src/hooks/` (Git and Claude), `src/dashboard/` (server and a single static `index.html`), `bin/release-guard.js` as the only entry point. Alternative: separate packages per surface; rejected as overhead for a small tool.
- **Policy defaults merged at load.** `loadConfig` returns a fully populated object so checks never test for missing keys; the dashboard reads the same merged object and writes back only what the user set (`stripDefaults`), keeping committed files short.
- **Forbidden values replace the original staging conventions** with configurable `safePatterns` (regular expressions; a matching line is accepted). This keeps the useful idea (production values must go through a guarded accessor) without hard-coding one framework's helper names.
- **Dashboard transport.** `node:http` with a JSON API and one HTML file using plain JavaScript, no build step. Security: bind `127.0.0.1`; 32-byte random token required in an `X-Release-Guard-Token` header (the page reads it from the URL once and keeps it in `sessionStorage`); `Host` must be `127.0.0.1:<port>` or `localhost:<port>` to block DNS rebinding; any `Origin` header must equal the server's own. Alternative: an Electron or Vite app; rejected because it adds dependencies and a build.
- **Repository updates from the dashboard** are a commit of an explicit file list (`git commit -- <files>`), so unrelated staged work is never swept in. Pushing stays with the user.
- **Workflow generator** writes a marker comment on line 1 and refuses to overwrite files without it, so hand-edited workflows are safe.
- **Finding ids** are stable strings (`RG-SECRET-001`, `RG-FORBIDDEN-001`, `RG-DEPS-001`, `RG-TESTS-001/002`, `RG-REVIEW-*`), so docs and allow lists can refer to them.

## Risks / Trade-offs

- [Regex secret detection misses novel formats] → Custom rules in the policy and a pattern tester in the dashboard.
- [Custom regex could be catastrophic (ReDoS) on long lines] → Lines over 4,000 characters are truncated before matching; files over 1 MiB are skipped.
- [Local hooks can be skipped with `--no-verify`] → The same checks run as required status checks in CI; README says so.
- [Dashboard exposes file writes over HTTP] → Loopback only, token, Host and Origin checks, and writes limited to the policy, the workflow and the hook.

## Migration Plan

None; first release is `0.1.0`, tagged `v0.1.0` for the action.
