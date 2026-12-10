---
name: prepush
description: Review local changes before git push with Release Guard. Use when the user asks to push, prepare a push or a pull request, check for secrets or production values, or when the Release Guard hook stopped a push.
---

# Release Guard pre-push review

Release Guard has two kinds of output. Checks (`secrets`, `forbidden`, `audit`, `tests`) block: CI runs the same checks as required status checks, so a failure here fails the pull request. Review notes from `scan` are warnings for judgement. Never claim the code is safe because nothing matched, and do not push just because this review finished.

1. Work at the repository root. If `release-guard.config.json` is missing, say Release Guard is not configured here and offer `release-guard init` or the dashboard; do not invent a policy.
2. Find the comparison base: the branch's upstream, otherwise `origin/<baseBranch>` from the policy. If unclear, ask which branch the work targets.
3. Run the checks: `node "${CLAUDE_PLUGIN_ROOT}/bin/release-guard.js" check all --base <base>`. Exit 1 is a blocking finding; exit 2 means a check could not complete, which is not a pass. `audit` needs network access; `tests` runs the repository's required tests.
4. Run the notes: `node "${CLAUDE_PLUGIN_ROOT}/bin/release-guard.js" scan --base <base> --scope working`.
5. Read the actual diff and the code paths it touches, especially for auth, migration and deployment notes.
6. Report blocking findings first, then notes by severity, each with the file, the concrete risk and one fix:
   - `RG-SECRET-001/002`: move the value to an environment variable or secret store; remove tracked env and key files from Git and add them to `.gitignore`. If the commit was ever pushed, the value must be rotated; rewriting history is not enough. Never print the value.
   - `RG-FORBIDDEN-001`: read the value from configuration or an environment variable, or use one of the policy's `forbidden.safePatterns`. Propose a `forbidden.allow` entry only when the value is genuinely safe outside production, with a reason.
   - `RG-DEPS-001`: upgrade the package. Propose an `audit.exceptions` entry only with a reason and an expiry date.
   - `RG-TESTS-001/002`: add or fix the required tests; never weaken a test to make it pass.
7. Edit files only when the user asks for fixes. Policy changes (allow entries, exceptions, disabled rules) are the user's decision; suggest them, and mention `release-guard dashboard` for editing.
