# BuySell Modern

BuySell Modern is a warehouse and accounting application being rewritten with NestJS, PostgreSQL 16, and React. This repository starts with the design documents for the rewrite.

- [Rewrite requirements and diagrams](docs/rewrite/)
- [MCP server design proposal](docs/mcp-server.md)
- [Shared permissions standard](docs/rewrite/permissions-standard.md)
- [Shared entity code standard](docs/rewrite/entity-codes-standard.md)
- [Working rules](AGENTS.md)
- [Existing FastAPI and React application](https://github.com/EgorArutiunean/faethon-system)
- [Local legacy database reader](tools/interbase/README.md)

## Business domain references

- [Target workflow and decision log](docs/domain-model/target-business-workflow.md) covers the flow of goods and cash and the decisions behind it.
- [Business workflow mind map](docs/domain-model/business-workflow-mindmap.html) shows the six workflow stages.
- [Bilingual wholesale and accounting glossary](docs/domain-model/glossary.md) maps English terms to Russian and 1C terms.
- [Product and UX implementation principles](docs/domain-model/implementation-principles.md) captures requirements agreed during workflow design.
- [Domain discovery notes and transcript, November 25, 2026](https://docs.google.com/document/d/1x8CQ_ZssT7Lwyd8HaBjf-H4yIh3UaV5h/edit) is the source linked from the workflow document and contains the recording link.

[Run local account registration and email verification](docs/local-registration.md).
