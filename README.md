# BuySell Modern

BuySell Modern is a warehouse and accounting application being rewritten with NestJS, PostgreSQL 17, and React. This repository starts with the design documents for the rewrite.

- [Rewrite requirements and diagrams](docs/rewrite/)
- [Local database setup and verification](docs/local-database.md)
- [OpenAPI and Swagger guide](docs/openapi.md) (`openapi/openapi.json` and `/api/docs`)
- [MCP server design proposal](docs/mcp-server.md)
- [Shared permissions standard](docs/rewrite/permissions-standard.md)
- [Shared entity code standard](docs/rewrite/entity-codes-standard.md)
- [Working rules](AGENTS.md)
- [Existing FastAPI and React application](https://github.com/EgorArutiunean/faethon-system)
- [Local legacy database reader](tools/interbase/README.md)
- [Test-driven development and CI](docs/testing.md)
- [Issue and branch workflow](docs/issue-workflow.md)

For local development on Linux, PostgreSQL and Mailpit run in project-specific Docker containers. Start them with `sh tools/start-local-stack.sh`; see the local database guide for prerequisites and network security checks.

## NestJS app and tests

Use the Node.js version pinned in [`.nvmrc`](.nvmrc) (Node 26; run `nvm use` if you use nvm).

Copy `.env.example` to `.env` and fill in your local `DATABASE_URL` password from `supabase status`, then run:

```sh
npm install
npm run prisma:generate
npm run start:dev   # serves GET /health and Swagger UI at /api/docs on PORT (default 3000)
npm run openapi:generate  # refreshes openapi/openapi.json offline without PostgreSQL
npm test            # runs integration and harness tests against local PostgreSQL and Mailpit
```

## Business domain references

- [Target workflow and decision log](docs/domain-model/target-business-workflow.md) covers the flow of goods and cash and the decisions behind it.
- [Business workflow mind map](docs/domain-model/business-workflow-mindmap.html) shows the six workflow stages.
- [Bilingual wholesale and accounting glossary](docs/domain-model/glossary.md) maps English terms to Russian and 1C terms.
- [Product and UX implementation principles](docs/domain-model/implementation-principles.md) captures requirements agreed during workflow design.
- [Domain discovery notes and transcript, November 25, 2026](https://docs.google.com/document/d/1x8CQ_ZssT7Lwyd8HaBjf-H4yIh3UaV5h/edit) is the source linked from the workflow document and contains the recording link.
