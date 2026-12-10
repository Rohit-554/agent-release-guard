<div align="center">

# Agent Release Guard

**Stop secrets, production values, vulnerable dependencies and failing security tests before they ship, whether a person or an AI agent wrote the code.**

[![CI](https://github.com/Rohit-554/agent-release-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/Rohit-554/agent-release-guard/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/tag/Rohit-554/agent-release-guard?label=release&sort=semver)](https://github.com/Rohit-554/agent-release-guard/tags)
[![Node](https://img.shields.io/badge/node-%3E%3D20-3c873a)](package.json)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-1f7a5a)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Quick start](#quick-start) · [Dashboard](#the-dashboard) · [Checks](#the-checks) · [Policy](#policy-reference) · [CI](#github-actions) · [Claude Code](#claude-code)

<img src="docs/images/dashboard-overview.png" alt="Agent Release Guard dashboard showing a failed secret scan, a forbidden production host, passing audit and tests, and advisory review notes" width="900">

</div>

## Why

Coding agents write and push more code, faster, than a reviewer can read line by line. The mistakes that hurt most are boring ones: an API key pasted into a config file, a production URL hard-coded into code that also runs on a preview deploy, a dependency with a known critical advisory, an access-control test someone quietly skipped.

Agent Release Guard catches those at three points with the same code and the same policy:

| Where | When | Effect |
|---|---|---|
| **Git pre-push hook** | `git push` on your machine | Stops the push and explains the fix. |
| **Claude Code hook** | An agent runs `git push` | Refuses the command and hands the findings back to the agent to fix. |
| **GitHub Actions** | Every pull request | One required status check per guard. Nothing merges until they pass. |

Local hooks give fast feedback; CI is the guarantee, because hooks can be skipped and required checks cannot.

## Highlights

- **Configure it visually.** A local dashboard edits the policy, tests secret patterns against sample text, runs checks, installs the hook, generates the workflow and commits the result to your repository.
- **One reviewable policy file.** `release-guard.config.json` holds every rule and exception, and every exception carries a reason.
- **Zero runtime dependencies.** Node 20+ and Git. Nothing extra to install, audit or trust.
- **Fails closed.** A check that cannot run (no lockfile, registry unreachable) is reported as *incomplete* and fails. It is never a silent pass.
- **Never prints a secret.** Findings name the rule, file, line and commit, not the value, so CI logs stay clean.
- **Catches history.** The secret scan reads every commit being pushed, so a key added and deleted before the push is still caught.

## Quick start

```sh
cd your-repo
npx github:Rohit-554/agent-release-guard init         # write a starter release-guard.config.json
npx github:Rohit-554/agent-release-guard dashboard    # open the dashboard in your browser
```

From the dashboard: choose your checks, add your production hosts, run the checks, click **Install hook** and **Write workflow**, then **Commit**. Push when you are ready.

To keep the hook working across machines, add the package to the project instead of running it from the npx cache:

```sh
npm install --save-dev github:Rohit-554/agent-release-guard
npx agent-release-guard install-hook
```

Both `agent-release-guard` and the shorter `release-guard` commands are installed.

## See it in action

A push that adds an internal API key and a production URL is stopped before it leaves the laptop:

<img src="docs/images/terminal-push.png" alt="git push stopped by the pre-push hook with a secret finding, a forbidden value finding and three review notes" width="900">

The same checks from the command line, with the exit code CI uses:

<img src="docs/images/terminal-check.png" alt="check all output: secret scan and forbidden values fail, dependency audit and required tests pass" width="900">

## The dashboard

```sh
npx agent-release-guard dashboard [--port 4545] [--no-open]
```

<table>
  <tr>
    <td width="50%"><img src="docs/images/dashboard-secrets.png" alt="Secret scan settings with built-in rules, a custom rule and the pattern tester"></td>
    <td width="50%"><img src="docs/images/dashboard-forbidden.png" alt="Forbidden values settings with production hosts, allowed staging hosts and forbidden values"></td>
  </tr>
  <tr>
    <td><b>Secret scan.</b> Turn built-in rules on and off, add your own formats, and test a pattern against sample text before saving. Matches are reported by line number only.</td>
    <td><b>Forbidden values.</b> Production hosts (with subdomains and wildcards), staging hosts that stay allowed, live key prefixes, safe patterns and reasoned exceptions.</td>
  </tr>
  <tr>
    <td><img src="docs/images/dashboard-ci.png" alt="Hooks and CI settings with the pre-push hook installed and a generated GitHub Actions workflow preview"></td>
    <td><img src="docs/images/dashboard-checks-light.png" alt="Checks page in light mode with the four blocking checks"></td>
  </tr>
  <tr>
    <td><b>Hooks and CI.</b> Pick which checks stop a push, install the Git hook, preview and write the GitHub Actions workflow.</td>
    <td><b>Light and dark.</b> Follows your system theme. Every section is keyboard accessible; <kbd>Ctrl</kbd>+<kbd>S</kbd> saves.</td>
  </tr>
</table>

**Security model.** The dashboard listens on `127.0.0.1` only and prints a link with a random session token in the URL fragment, which the browser never sends to a server or log. API calls without the token, from another origin, or with a foreign `Host` header (DNS rebinding) are refused, and a strict Content-Security-Policy blocks inline scripts. It writes three files only: the policy, `.github/workflows/release-guard.yml` and `.git/hooks/pre-push`. **Commit** includes just the policy and workflow and leaves anything else you have staged alone. Pushing stays with you.

## The checks

| Check | Status check | Blocks when |
|---|---|---|
| `secrets` | `secret-scan` | Any pushed commit adds a key, token, password, private key, JSON web token or database URL with a password, or a `.env` or key file is tracked. |
| `forbidden` | `forbidden-values` | Code that also runs outside production contains a production host or ID from your policy. |
| `audit` | `dependency-audit` | `npm audit` reports an advisory at or above your threshold without an unexpired exception. |
| `tests` | `required-tests` | The folders you name hold no tests, or one fails. For access-control and tenant-isolation tests that must never be skipped. |

Exit codes: `0` passed, `1` blocking finding, `2` a check could not complete.

<details>
<summary><b>Secret scan</b></summary>

With a base commit it reads the added lines of every commit in the range; without one, or with `--full`, every tracked and untracked file.

Built-in rules: AWS, GitHub, GitLab, Slack (tokens and webhooks), Stripe (keys and webhook secrets), Anthropic, OpenAI, Google, npm and SendGrid keys, private keys, JSON web tokens, database URLs with a password, and high-entropy values assigned to names like `API_TOKEN` or `password`. Placeholders such as `${DB_PASSWORD}`, `<token>` and `replace-me` are ignored.

- `secrets.rules`: your own formats (`id`, `name`, `pattern`, optional `flags`).
- `secrets.disabledRules`: built-in rule ids to turn off.
- `secrets.exclude`: globs to skip, such as `fixtures/**`.
- `release-guard:allow-secret` on a line skips that line. It is visible in review, so use it only for synthetic test values.

</details>

<details>
<summary><b>Forbidden values</b></summary>

- `hosts`: a host also matches its subdomains; `*` matches part of one label (`app-*.vercel.app`).
- `excludeHosts`: staging or preview hosts that would otherwise match.
- `values`: exact strings such as `pk_live_` or a production organisation ID.
- `safePatterns`: regular expressions for lines allowed to hold a production value because they are guarded, such as `\bisProduction\(\)`.
- `allow`: one-off exceptions with `path`, `value` and `reason`.
- `paths` / `exclude`: which files count as deployed code. Tests, docs, scripts, `.github/` and lockfiles are excluded by default, and the policy file is never scanned.

With no hosts or values configured, the check passes.

</details>

<details>
<summary><b>Dependency audit</b></summary>

Runs `npm audit --json`. `audit.severity` sets the threshold (`critical` by default), `audit.omitDev` limits it to production dependencies, and each `audit.exceptions` entry needs an advisory `id`, a `reason` and an `expires` date. An exception stops counting after its expiry date. `init` turns the audit off in repositories without a `package-lock.json`.

</details>

<details>
<summary><b>Required tests</b></summary>

Runs every `*.test.{js,mjs,cjs,ts}` under `tests.dirs` with `node --test` and any `tests.nodeArgs`. The files run directly rather than through an npm script, so a change to `package.json` cannot replace the suite with one that always passes. Off by default.

</details>

<details>
<summary><b>Review notes (advisory)</b></summary>

`agent-release-guard scan` points reviewers at risky changes and never blocks: authorization code, migrations, deployment and CI config, and destructive SQL in migrations. Add your own with `review.rules` (`id`, `paths`, `severity`, `message`) or turn the built-ins off with `review.defaults: false`.

</details>

## Policy reference

Everything except `schemaVersion` is optional, and the dashboard saves only what differs from these defaults. A complete example is in [`examples/release-guard.config.json`](examples/release-guard.config.json).

```jsonc
{
  "schemaVersion": 1,
  "baseBranch": "main",
  "checks": { "secrets": true, "forbidden": true, "audit": true, "tests": false },
  "secrets":   { "rules": [], "disabledRules": [], "exclude": [] },
  "forbidden": { "hosts": [], "excludeHosts": [], "values": [], "safePatterns": [], "allow": [],
                 "paths": ["**"], "exclude": ["tests, docs, scripts, .github, lockfiles"] },
  "audit":     { "severity": "critical", "omitDev": false, "exceptions": [] },
  "tests":     { "dirs": ["tests/required"], "nodeArgs": [] },
  "review":    { "defaults": true, "rules": [] },
  "hooks":     { "blockOn": ["secrets", "forbidden"] }
}
```

`hooks.blockOn` chooses which checks the local hooks run; keep it to fast checks, since CI runs every check that is on. An invalid policy stops every run with a message naming the field, rather than falling back to guesses.

## GitHub Actions

```sh
npx agent-release-guard workflow --ref <commit-sha>
```

This writes `.github/workflows/release-guard.yml` with one job per enabled check: `secret-scan`, `forbidden-values`, `dependency-audit` and `required-tests`. Require those names in your branch protection or ruleset. The workflow has no path filters on purpose, because a required check that never runs blocks the merge forever. The command never replaces a workflow it did not generate, and regenerates its own only with `--force`.

To use the action directly, pin it to a commit SHA:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: Rohit-554/agent-release-guard@<commit-sha> # v0.1.1
  with:
    check: secrets            # secrets | forbidden | audit | tests
    base: ${{ github.event.pull_request.base.sha || github.event.before }}
    head: ${{ github.event.pull_request.head.sha || github.sha }}
```

The checks are only as strong as the files that configure them, so protect the policy, `.github/` and your required test folders with [`examples/CODEOWNERS`](examples/CODEOWNERS).

## Claude Code

The repository is also a Claude Code plugin:

```sh
claude plugin marketplace add Rohit-554/agent-release-guard
claude plugin install release-guard@agent-release-guard
```

- **Push hook.** When Claude runs `git push` in a repository with a policy file, the `hooks.blockOn` checks run first. On a finding the command is refused and the findings go back to Claude, which fixes them instead of pushing. Repositories without a policy are left alone, and a hook error never blocks Claude.
- **`/release-guard:prepush`.** Runs every check and the review notes, reads the diff, and reports each finding with a concrete fix.

To offer the plugin to everyone who opens your repository, commit [`examples/claude-settings.json`](examples/claude-settings.json) as `.claude/settings.json`.

## Git hook

```sh
npx agent-release-guard install-hook
```

It writes `.git/hooks/pre-push` and never overwrites an existing hook. With a custom `core.hooksPath` (Husky, lefthook) it prints the one line to add to your existing setup instead. `git push --no-verify` skips it, which is exactly why CI runs the same checks.

## Command reference

```text
agent-release-guard check <all|secrets,forbidden,audit,tests> [--base <ref>] [--head <ref>] [--full] [--format text|json]
agent-release-guard scan [--base <ref>] [--head <ref>] [--scope commits|working|all] [--format text|json]
agent-release-guard init
agent-release-guard dashboard [--port <n>] [--no-open]
agent-release-guard install-hook
agent-release-guard workflow [--ref <tag|sha>] [--node <version>] [--force] [--print]
```

Every command accepts `--repo <path>` and `--config <path>`. `check all` runs the checks that are on; naming a check runs it even when it is off.

## FAQ

**Does it replace code review?** No. It catches known patterns. Passing is not a security certification; review still matters.

**A secret was already pushed. Will this fix it?** No. Rotate the secret. Rewriting history does not help once it has left your machine.

**Does it work outside JavaScript projects?** The secret scan, forbidden values and review notes work on any text. The audit and required-tests checks are for Node projects.

**Is anything sent over the network?** Only `npm audit`, which queries your npm registry. The dashboard is local-only and there is no telemetry.

## Contributing

Issues and pull requests are welcome. Plans live in [`openspec/`](openspec/) ([OpenSpec](https://github.com/Fission-AI/OpenSpec)); a behaviour change starts as a change proposal there.

```sh
npm run check   # syntax and manifest check
npm test        # Node's built-in test runner
```

A new secret rule needs a stable id, a matching example and a near miss in `tests/`. Build test credentials at runtime so this repository never contains one; CI runs the guard on itself.

## License

[MIT](LICENSE) © Jadu
