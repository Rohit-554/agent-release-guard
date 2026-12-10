# local-guards Specification

## Purpose
Stops a push that adds a secret or a forbidden value before it leaves the machine, through a Git pre-push hook and a Claude Code PreToolUse hook.

## Requirements

### Requirement: Git pre-push hook
The hook SHALL run the checks listed in `hooks.blockOn` (default `secrets` and `forbidden`) on the commits being pushed and stop the push on a finding.

#### Scenario: Push with a secret
- **WHEN** a pushed commit adds a private key
- **THEN** the push is stopped and the finding is printed without the value

### Requirement: Hook installer never overwrites
`release-guard install-hook` SHALL refuse to overwrite an existing `pre-push` hook and SHALL refuse when `core.hooksPath` is set, explaining how to call the guard from the existing setup.

#### Scenario: Existing hook
- **WHEN** `.git/hooks/pre-push` already exists
- **THEN** the installer exits non-zero and leaves the file unchanged

### Requirement: Claude Code hook
The plugin's PreToolUse hook SHALL, when Claude runs `git push` in a repository with a policy file, run the same checks and refuse the command with the findings on a failure. Repositories without a policy file SHALL be left alone. A hook error SHALL never block the command.

#### Scenario: Repository without policy
- **WHEN** Claude runs `git push` in a repository without `release-guard.config.json`
- **THEN** the hook allows the command
