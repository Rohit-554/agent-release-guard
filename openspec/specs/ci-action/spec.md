# ci-action Specification

## Purpose
Runs each blocking check as its own required GitHub status check on pull requests, using a composite action and a generated workflow.

## Requirements

### Requirement: Composite action
The repository SHALL provide `action.yml` that runs one named check against the workspace, writes the report to the job summary and fails the job on a finding or an incomplete check.

#### Scenario: New branch push
- **WHEN** the action's `base` input is empty or all zeros
- **THEN** the secret scan runs over every file

### Requirement: Workflow generator
`release-guard workflow` SHALL write `.github/workflows/release-guard.yml` with one job per enabled check, named `secret-scan`, `forbidden-values`, `dependency-audit` and `required-tests`, without path filters, pinned to a given action ref. It SHALL refuse to overwrite a file it did not generate unless `--force` is passed.

#### Scenario: Only secrets enabled
- **WHEN** only `checks.secrets` is on
- **THEN** the workflow contains only the `secret-scan` job

#### Scenario: Hand-written workflow present
- **WHEN** the workflow file exists without the generator's marker
- **THEN** the command refuses and leaves it unchanged
