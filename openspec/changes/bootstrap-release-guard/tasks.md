# Tasks

## 1. Scaffold

- [x] 1.1 Add `package.json` (bin `release-guard`, Node 20+, no dependencies), MIT licence, `.gitignore`, `.gitattributes` and `scripts/check-syntax.mjs`; verify `npm run check` passes

## 2. Policy

- [x] 2.1 Implement `src/config.js` (defaults, merge, validation, glob matching, `stripDefaults`) and verify `tests/config.test.js` covers invalid regex, unknown check, missing reason and defaults
- [x] 2.2 Implement `src/git.js` (run git, added lines per commit, file listing, safe text read) and verify the diff parser test passes

## 3. Blocking checks

- [ ] 3.1 Implement the secret scan with built-in, custom and disabled rules; verify `tests/secrets.test.js` (formats, placeholders, allow marker, add-then-remove, value never printed)
- [ ] 3.2 Implement forbidden values (hosts, wildcard, excludes, values, safe patterns, allow); verify `tests/forbidden.test.js`
- [ ] 3.3 Implement the dependency audit with severity threshold and dated exceptions; verify `tests/audit.test.js` with a stubbed `npm`
- [ ] 3.4 Implement required tests; verify `tests/required-tests.test.js` for empty folder, passing and failing suites
- [ ] 3.5 Implement the runner (registry, toggles, base resolution, text and JSON output) and verify exit codes in `tests/runner.test.js`

## 4. Review notes

- [ ] 4.1 Implement `src/review.js` with built-in and custom rules; verify `tests/review.test.js`

## 5. CLI and local guards

- [ ] 5.1 Implement `bin/release-guard.js` (`check`, `scan`, `init`, `install-hook`, `workflow`, `dashboard`, `--help`); verify `tests/cli.test.js` against a temporary repository
- [ ] 5.2 Implement the Git pre-push hook and installer (never overwrite, refuse `core.hooksPath`); verify in `tests/hooks.test.js`
- [ ] 5.3 Add the Claude Code plugin (`.claude-plugin/`, `hooks/hooks.json`, Claude hook, `skills/prepush`); verify the hook test allows repositories without a policy and blocks a secret

## 6. CI

- [ ] 6.1 Add `action.yml` and `src/workflow.js` (generator with marker and `--force`); verify `tests/workflow.test.js`
- [ ] 6.2 Add this repository's own CI (`npm run check`, `npm test` on Node 20 and 22, plus dogfooding the secret scan)

## 7. Dashboard

- [ ] 7.1 Implement the dashboard server and API (state, config save, pattern test, run checks, install hook, workflow, commit) with token, Host and Origin checks; verify `tests/dashboard.test.js`
- [ ] 7.2 Build the dashboard UI (`src/dashboard/index.html`) with sections for every policy area, raw JSON, run results and commit; verify by launching it against a sample repository

## 8. Release

- [ ] 8.1 Write the README (quick start, policy reference, dashboard, hooks, CI, Claude Code) and `examples/`; verify every documented command runs
- [ ] 8.2 Run `openspec validate --strict`, archive the change, tag `v0.1.0`
