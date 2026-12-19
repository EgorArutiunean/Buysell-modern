# Working on BuySell Modern

BuySell Modern is a warehouse and accounting rewrite planned for NestJS, PostgreSQL 16, and React. The repository currently contains the [rewrite requirements](docs/rewrite/) and a standalone Python tool for reading the legacy database. Keep changes small and work through one feature or decision at a time.

## Requirements

- Use the [target workflow and decision log](docs/domain-model/target-business-workflow.md) for shared business rules. Follow the [implementation principles](docs/domain-model/implementation-principles.md) for workflow and interface changes. Use the [bilingual glossary](docs/domain-model/glossary.md) for business terms.
- Read the relevant [rewrite draft](docs/rewrite/) before changing a feature. Mark proposals and open questions clearly. Record agreed decisions in the relevant draft.
- Use the [existing application](https://github.com/EgorArutiunean/faethon-system) and its tests to check current behavior. If a draft and the current behavior disagree, verify whether the difference was agreed for the rewrite. Resolve unclear rules before implementing them, especially for stock, payments, cash, and debt.
- Follow the shared [permissions](docs/rewrite/permissions-standard.md) and [entity code](docs/rewrite/entity-codes-standard.md) rules.

## Legacy database

- Use the [local legacy reader](tools/interbase/README.md) to check how the InterBase database stores data when planning a migration. Use the rewrite requirements to decide how the new application should behave.
- Run the reader on localhost with a private, read-only copy. Keep real-data exports out of Git.

## Implementation

- Keep NestJS controllers focused on HTTP requests and responses. Enforce permissions on the server and put business rules in services. React handles input and display.
- Use exact decimals for money. Keep related stock, payment, and audit writes in one database transaction when they must succeed together.
- Commit a migration for each database schema change. Use synthetic data for development and tests. Keep credentials, production backups, and legacy database files out of Git.

## Changes and checks

- Use a branch and pull request for each focused change. Explain the behavior and how it was verified.
- Run the relevant lint, type, and test checks before merging. Test migrations, stock and accounting behavior, and concurrent updates against PostgreSQL where applicable.
