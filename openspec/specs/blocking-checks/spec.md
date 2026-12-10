# blocking-checks Specification

## Purpose
The four checks that block a push or a pull request: secret scan, forbidden values, dependency audit and required tests. Their findings must be precise, never leak a secret, and never turn an error into a pass.

## Requirements

### Requirement: Exit codes
`release-guard check` SHALL exit `0` when every enabled check passes, `1` when any check has a blocking finding, and `2` when any check could not complete.

#### Scenario: Check cannot complete
- **WHEN** `npm audit` cannot reach the registry
- **THEN** the audit check is reported as incomplete and the command exits `2`

### Requirement: Secret scan
The secret scan SHALL detect well-known credential formats (cloud, payment, source-control, chat and AI provider keys, private keys, JSON web tokens, database URLs with a password) and high-entropy values assigned to credential-like names. With a base commit it SHALL scan the added lines of every commit in the range; without one it SHALL scan every tracked and untracked file. It SHALL flag tracked `.env` and key files, except templates such as `.env.example`.

#### Scenario: Secret added and removed in the same range
- **WHEN** one commit adds a key and a later commit in the range removes it
- **THEN** the scan reports the first commit

#### Scenario: Placeholder
- **WHEN** a line assigns `${DB_PASSWORD}` or `replace-me` to a password
- **THEN** no finding is reported

#### Scenario: Value is never printed
- **WHEN** a secret is found
- **THEN** the finding names the rule, file and line but not the value

### Requirement: Custom and disabled secret rules
The policy SHALL let a repository add secret rules (`id`, `name`, `pattern`) and disable built-in rules by id. A line containing `release-guard:allow-secret` SHALL be skipped.

#### Scenario: Custom rule
- **WHEN** the policy adds rule `acme-key` with pattern `acme_[a-z0-9]{32}` and a file adds a matching value
- **THEN** the scan reports a finding naming `Acme API key`

### Requirement: Forbidden values
The forbidden-values check SHALL report lines in deployed paths that contain a configured host (subdomains included, `*` matching part of one label, `excludeHosts` subtracted) or a configured value. Lines matching a configured safe pattern, comment lines and `allow` entries SHALL be accepted. With no hosts or values configured the check SHALL pass.

#### Scenario: Production host in app code
- **WHEN** `hosts` contains `example.com` and `src/api.js` contains `https://api.example.com`
- **THEN** a finding is reported for that line

#### Scenario: Staging host excluded
- **WHEN** `excludeHosts` contains `staging.example.com`
- **THEN** a line with `https://staging.example.com` passes

### Requirement: Dependency audit
The audit check SHALL run `npm audit --json` and block on advisories at or above the configured severity (default `critical`) unless an unexpired exception with the advisory id exists. A missing lockfile or failed audit SHALL be incomplete, not a pass.

#### Scenario: Expired exception
- **WHEN** an exception for an advisory expired yesterday
- **THEN** the advisory blocks and the finding says the exception expired

### Requirement: Required tests
The tests check SHALL run every `*.test.{js,mjs,cjs,ts}` file under the configured directories with `node --test` and fail when the directories hold no test files or any test fails.

#### Scenario: Empty test directory
- **WHEN** `tests.dirs` is `["tests/security"]` and that folder has no test files
- **THEN** the check fails and says no tests were found
