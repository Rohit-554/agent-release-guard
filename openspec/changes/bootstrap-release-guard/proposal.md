# Proposal

## Why

Teams that use AI coding agents push more code, faster, and the usual safety nets (a reviewer noticing a pasted key, or a production URL in preview code) do not keep up. Most secret scanners are hosted services or need per-language setup, and none of them let a small team tune the rules for its own repository without hand-editing YAML. Release Guard gives any Node-capable repository the same blocking checks locally (before `git push`, in Git and in Claude Code) and in CI, configured from a local dashboard that writes the policy back into the repository.

## What Changes

- A zero-dependency Node CLI, `release-guard`, with four blocking checks: secret scan, forbidden values (production hosts, IDs and live keys in code that also runs on staging), dependency audit, and required tests.
- One repository policy file, `release-guard.config.json`, that turns checks on and off and holds every rule, exception and allow entry, each exception with a reason.
- Advisory review notes for risky paths (auth, migrations, deployment config, destructive SQL) plus custom path rules from the policy. Notes never block.
- A Git `pre-push` hook installer and a Claude Code plugin (PreToolUse hook and a pre-push review skill) that run the blocking checks before code leaves the machine.
- A composite GitHub Action and a workflow generator, so each check is a required status check on pull requests.
- `release-guard dashboard`: a local web dashboard that edits the policy, tests custom secret patterns, runs checks, installs the hook, writes the CI workflow, and commits those files to the repository.

## Capabilities

### New Capabilities
- `repo-config`: the policy file, its schema, validation and defaults.
- `blocking-checks`: the four checks, their findings, exit codes and the rule that an incomplete check is never a pass.
- `review-notes`: advisory notes from built-in and custom path rules.
- `local-guards`: the Git pre-push hook, its installer and the Claude Code hook.
- `ci-action`: the composite GitHub Action and the generated workflow.
- `config-dashboard`: the local dashboard, its API and how it updates the repository.

### Modified Capabilities

## Impact

New repository; no existing code or users. Runtime is Node 20 or later with Git on PATH; `npm` only for the audit check. No runtime dependencies.
