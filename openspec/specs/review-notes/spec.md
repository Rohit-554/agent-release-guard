# review-notes Specification

## Purpose
Advisory notes that point a reviewer at risky changes (auth, migrations, deployment config, destructive SQL and custom paths) without ever blocking a push or a merge.

## Requirements

### Requirement: Built-in review rules
`release-guard scan` SHALL report notes for changed auth files, migrations, deployment configuration and added destructive SQL in migrations. The built-in rules SHALL be removable with `review.defaults: false`.

#### Scenario: Migration changed
- **WHEN** the range changes `db/migrations/002.sql`
- **THEN** a migration note is reported

### Requirement: Custom review rules
The policy SHALL accept `review.rules` entries with `id`, `paths`, `message` and `severity` (`high`, `medium` or `low`), reported when any changed file matches.

#### Scenario: Custom rule
- **WHEN** a rule covers `billing/**` and the range changes `billing/invoice.js`
- **THEN** the rule's message is reported with its id

### Requirement: Notes never block
`release-guard scan` SHALL exit `0` whenever it completes, whatever notes it reports.

#### Scenario: High severity note
- **WHEN** the scan reports a high severity note
- **THEN** the exit code is `0`
