# repo-config Specification

## Purpose
Defines the single policy file a repository commits to configure Release Guard: which checks run, every rule and exception, and how invalid policies are refused.

## Requirements

### Requirement: Policy file
The tool SHALL read its policy from `release-guard.config.json` at the repository root, or from a path given with `--config`. A repository without the file SHALL run with built-in defaults.

#### Scenario: No policy file
- **WHEN** a check runs in a repository without `release-guard.config.json`
- **THEN** the secret scan and forbidden-values check run with defaults and the run does not fail because the file is missing

#### Scenario: Custom path
- **WHEN** the user passes `--config ci/guard.json`
- **THEN** the policy is read from that file

### Requirement: Schema validation
The tool SHALL validate the policy before running and SHALL refuse an invalid policy with a message naming the field. `schemaVersion` MUST be `1`.

#### Scenario: Invalid regular expression
- **WHEN** a custom secret rule has a pattern that is not a valid regular expression
- **THEN** validation fails and names the rule id

#### Scenario: Unknown check
- **WHEN** `checks` contains a key that is not `secrets`, `forbidden`, `audit` or `tests`
- **THEN** validation fails and lists the valid keys

### Requirement: Exceptions carry a reason
Every allow entry and audit exception SHALL include a nonempty `reason`. Audit exceptions SHALL include an `expires` date (`YYYY-MM-DD`).

#### Scenario: Allow entry without reason
- **WHEN** a `forbidden.allow` entry has no reason
- **THEN** validation fails

### Requirement: Check toggles
The policy SHALL let each check be turned on or off with `checks.<name>`. Defaults: `secrets`, `forbidden` and `audit` on; `tests` off.

#### Scenario: Disabled check
- **WHEN** `checks.audit` is `false` and the user runs `check all`
- **THEN** the audit check is reported as skipped and does not affect the exit code
