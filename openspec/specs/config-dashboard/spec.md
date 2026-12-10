# config-dashboard Specification

## Purpose
A local web dashboard where a user edits the repository's Release Guard policy, tries rules, runs checks and commits the result back to the repository, without hand-editing JSON.

## Requirements

### Requirement: Local only
`release-guard dashboard` SHALL listen only on `127.0.0.1`, print a URL with a random session token, and refuse API requests without the token, with a `Host` other than the local address, or with a foreign `Origin`.

#### Scenario: Request from another site
- **WHEN** a page on another origin posts to the dashboard API
- **THEN** the request is refused with 403 and nothing is written

### Requirement: Edit and save the policy
The dashboard SHALL show every policy section (checks, secret rules, forbidden values, audit, tests, review rules, hooks) and a raw JSON view. Saving SHALL validate the policy and write `release-guard.config.json` only when it is valid.

#### Scenario: Invalid save
- **WHEN** the user saves a custom rule with an invalid pattern
- **THEN** the file is not written and the error names the rule

### Requirement: Try a secret pattern
The dashboard SHALL test a pattern against sample text before it is saved, reporting whether it matches without echoing the matched value back into logs.

#### Scenario: Pattern test
- **WHEN** the user tests `acme_[a-z0-9]{32}` against a sample line containing a match
- **THEN** the dashboard reports a match

### Requirement: Run checks
The dashboard SHALL run selected checks against the working tree and show their status and findings.

#### Scenario: Run secrets
- **WHEN** the user runs the secret scan with "every file" selected
- **THEN** the results show pass, fail or incomplete with findings

### Requirement: Update the repository
The dashboard SHALL install the pre-push hook, write the CI workflow, and commit the policy and workflow files with a user-supplied message. The commit SHALL include only those files, and SHALL be refused when nothing changed.

#### Scenario: Commit policy
- **WHEN** the user saves the policy and clicks commit with message "Tighten secret rules"
- **THEN** a commit containing only `release-guard.config.json` (and the workflow, if changed) is created on the current branch
