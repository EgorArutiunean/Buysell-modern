# Development rules

- Keep NestJS controllers focused on HTTP requests and responses. Enforce permissions on the server and put business rules in services. React handles input and display.
- Use exact decimals for money. Keep related stock, payment, and audit writes in one database transaction when they must succeed together.
- Commit a migration for each database schema change. Use synthetic data for development and tests. Keep credentials, production backups, and legacy database files out of Git.

Run the relevant lint, type, and test checks before merging. Test migrations, stock and accounting behavior, and concurrent updates against PostgreSQL where applicable.
