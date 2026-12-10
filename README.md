# Release Guard

Stop secrets, production values, vulnerable dependencies and failing security tests before they ship: on your laptop before `git push`, inside Claude Code before an agent pushes, and in CI as required status checks. Configure it from a local dashboard that writes the policy back into your repository.

- **Zero dependencies.** Node 20+ and Git. Nothing to install from npm at runtime.
- **One policy file.** `release-guard.config.json` holds every rule and exception, each with a reason, so changes are reviewable.
- **Fails closed.** A check that cannot run (no lockfile, registry down) is *incomplete*, never a pass.
- **Never prints a secret.** Findings name the rule, file, line and commit, not the value.

![Release Guard dashboard](docs/dashboard.png)

## Quick start

```sh
cd your-repo
npx github:Rohit-554/agent-release-guard init          # writes release-guard.config.json
npx github:Rohit-554/agent-release-guard dashboard     # opens the local dashboard
```

In the dashboard you can turn checks on and off, add your own secret patterns and try them against sample text, list production hosts and IDs, record audit exceptions, run every check, install the Git hook, generate the GitHub Actions workflow, and commit the result.

For a hook that keeps working, install the package rather than running it from the npx cache:

```sh
npm install --save-dev github:Rohit-554/agent-release-guard
npx release-guard install-hook
```

## The checks

| Check | Status check | Blocks when |
|---|---|---|
| `secrets` | `secret-scan` | Any commit in the range adds a key, token, password, private key, JSON web token or database URL with a password, or a `.env` or key file is tracked. |
| `forbidden` | `forbidden-values` | Code that also runs outside production contains a production host or ID from your policy. |
| `audit` | `dependency-audit` | `npm audit` reports an advisory at or above your severity without an unexpired exception. |
| `tests` | `required-tests` | The folders you name hold no tests, or one fails. Use it for access-control or tenant-isolation tests that must never be skipped. |

Exit codes: `0` passed, `1` blocking finding, `2` a check could not complete.

### Secret scan

With a base commit it reads the added lines of **every commit** in the range, so a key added and then deleted before the push is still caught (it is in the history). Without a base, or with `--full`, it reads every tracked and untracked file.

Built-in rules cover AWS, GitHub, GitLab, Slack, Stripe, Anthropic, OpenAI, Google, npm and SendGrid keys, private keys, JSON web tokens, database URLs with a password, and high-entropy values assigned to names like `API_TOKEN` or `password`. Placeholders such as `${DB_PASSWORD}`, `<token>` or `replace-me` are ignored.

- Add your own formats under `secrets.rules` (`id`, `name`, `pattern`, optional `flags`).
- Turn off a built-in rule by id in `secrets.disabledRules`.
- Skip paths with `secrets.exclude` (globs).
- Mark one synthetic test value with `release-guard:allow-secret` on the same line. The marker shows up in review, so use it sparingly.

### Forbidden values

Lists of things that must not appear in code that also runs on staging, previews or a laptop:

- `hosts`: a host also matches its subdomains; `*` matches part of one label (`app-*.vercel.app`).
- `excludeHosts`: staging or preview hosts that would otherwise match.
- `values`: exact strings such as `pk_live_` or a production organisation ID.
- `safePatterns`: regular expressions for lines that are allowed to hold a production value because they are guarded, for example `\bisProduction\(\)`.
- `allow`: one-off exceptions with `path`, `value` and a `reason`.

`paths` and `exclude` decide which files count as deployed code. Tests, docs, scripts, `.github/` and lockfiles are excluded by default, and the policy file is never scanned. With no hosts or values configured, the check passes.

### Dependency audit

Runs `npm audit --json`. `audit.severity` sets the threshold (`critical` by default), `audit.omitDev` limits it to production dependencies, and `audit.exceptions` needs an advisory `id`, a `reason` and an `expires` date. An exception stops counting after it expires.

### Required tests

Runs every `*.test.{js,mjs,cjs,ts}` under `tests.dirs` with `node --test`, plus any `tests.nodeArgs`. It runs the files directly rather than an npm script, so a change to `package.json` cannot swap the suite for one that always passes. Off by default.

### Review notes

`release-guard scan` prints advisory notes that never block: authorization files, migrations, deployment and CI config, and destructive SQL in migrations. Add your own under `review.rules`, or set `review.defaults` to `false`.

## Policy reference

Everything is optional except `schemaVersion`. Saving from the dashboard writes only what differs from the defaults. A full example is in [`examples/release-guard.config.json`](examples/release-guard.config.json).

```json
{
  "schemaVersion": 1,
  "baseBranch": "main",
  "checks": { "secrets": true, "forbidden": true, "audit": true, "tests": false },
  "secrets": { "rules": [], "disabledRules": [], "exclude": [] },
  "forbidden": { "hosts": [], "excludeHosts": [], "values": [], "safePatterns": [], "allow": [], "paths": ["**"], "exclude": ["…tests, docs, scripts, lockfiles"] },
  "audit": { "severity": "critical", "omitDev": false, "exceptions": [] },
  "tests": { "dirs": ["tests/required"], "nodeArgs": [] },
  "review": { "defaults": true, "rules": [] },
  "hooks": { "blockOn": ["secrets", "forbidden"] }
}
```

`hooks.blockOn` chooses which checks the local hooks run. Keep it to fast checks; CI runs everything that is on.

## The dashboard

```sh
npx release-guard dashboard [--port 4545] [--no-open]
```

It listens on `127.0.0.1` only and prints a link with a random session token in the URL fragment. API calls without the token, from another origin, or with a foreign `Host` header (DNS rebinding) are refused. It writes three things only: the policy file, `.github/workflows/release-guard.yml` and `.git/hooks/pre-push`. **Commit** commits just the policy and workflow on the current branch and leaves other staged work alone. Pushing stays with you.

![Secret rules and the pattern tester](docs/dashboard-secrets.png)

## Local hooks

**Git.** `release-guard install-hook` writes `.git/hooks/pre-push`. It never overwrites an existing hook, and with a custom `core.hooksPath` (Husky, lefthook) it prints the line to add to your setup instead. `git push --no-verify` skips it, which is why CI runs the same checks.

**Claude Code.** The repository is also a Claude Code plugin. Its PreToolUse hook runs the `hooks.blockOn` checks whenever Claude runs `git push` in a repository with a policy file, and refuses the push with the findings so Claude fixes them first. The `/release-guard:prepush` skill runs every check and the review notes and walks through fixes.

```sh
claude plugin marketplace add Rohit-554/agent-release-guard
claude plugin install release-guard@agent-release-guard
```

To offer it to everyone who opens your repository, commit [`examples/claude-settings.json`](examples/claude-settings.json) as `.claude/settings.json`.

## CI

```sh
npx release-guard workflow --ref <commit-sha>
```

writes `.github/workflows/release-guard.yml` with one job per check that is on, named `secret-scan`, `forbidden-values`, `dependency-audit` and `required-tests`. Then require those names in your branch protection or ruleset. The workflow has no path filters on purpose: a required check that does not run blocks the merge forever. It refuses to replace a workflow it did not generate, and regenerates its own only with `--force`.

Pin the action to a commit SHA, as you would any third-party action. To use the action directly:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: Rohit-554/agent-release-guard@<sha> # v0.1.0
  with:
    check: secrets
    base: ${{ github.event.pull_request.base.sha || github.event.before }}
    head: ${{ github.event.pull_request.head.sha || github.sha }}
```

Protect the configuration with [`examples/CODEOWNERS`](examples/CODEOWNERS): the checks are only as strong as the files that configure them.

## Command reference

```text
release-guard check <all|secrets,forbidden,audit,tests> [--base <ref>] [--head <ref>] [--full] [--format text|json]
release-guard scan [--base <ref>] [--head <ref>] [--scope commits|working|all] [--format text|json]
release-guard init
release-guard dashboard [--port <n>] [--no-open]
release-guard install-hook
release-guard workflow [--ref <tag|sha>] [--node <version>] [--force] [--print]
```

Every command takes `--repo <path>` and `--config <path>`. `check all` runs the checks that are on; naming a check runs it even when it is off.

## What it does not do

It finds known patterns; it does not prove code is safe. It does not rotate a leaked secret or rewrite history: if a secret was ever pushed, rotate it. The audit and required tests checks are for JavaScript projects; the secret and forbidden-value scans work on any text.

## Contributing

Plans live in `openspec/` ([OpenSpec](https://github.com/Fission-AI/OpenSpec)). Run `npm run check` and `npm test` before opening a pull request. A new secret rule needs a stable id, a matching example and a near miss in `tests/`, with test values built at runtime so this repository never holds one.

## Licence

[MIT](LICENSE)
