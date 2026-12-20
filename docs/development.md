# Development rules

- Keep NestJS controllers focused on HTTP requests and responses. Enforce permissions on the server and put business rules in services. React handles input and display.
- Use exact decimals for money. Keep related stock, payment, and audit writes in one database transaction when they must succeed together.
- Commit a migration for each database schema change. Use synthetic data for development and tests. Keep credentials, production backups, and legacy database files out of Git.

Run the relevant lint, type, and test checks before merging. Test migrations, stock and accounting behavior, and concurrent updates against PostgreSQL where applicable.

## File, function and pull request sizes

| Scope | Aim for | Maximum |
| --- | ---: | ---: |
| Source file | 300 lines or fewer | 500 lines |
| Function or method | 30 lines or fewer | 80 lines |
| Pull request | 200 changed lines or fewer | 400 changed lines |

Count additions and deletions together across the final pull request diff. Replacing one line counts as two changes. Keep each pull request focused on one change.

Exclude the following from all three limits.

- README files, all Markdown (`.md`) and plain text (`.txt`) files, and other prose documentation.
- Generated code, including generated TypeScript API clients and database migrations.
- Generated OpenAPI specifications and dependency lock files.
- Large test fixtures and static datasets.

Handwritten tests and migrations count. Source code, scripts and configuration still count even though they are stored as text.

For example, a pull request that adds 250 lines of code, deletes 150 lines of code and updates 600 lines of Markdown counts as 400 changed lines. It meets the limit.
