# MCP server design

**Direction agreed for planning:** Design each useful assistant tool alongside its BuySell API operation. Use Streamable HTTP over HTTPS for the first release. Other implementation choices below are proposals. Reviewed December 20, 2026.

## What belongs here

Model Context Protocol (MCP) lets an assistant discover and call named tools. Keep shared behavior and development guidance here. Record each approved tool’s user task, inputs, result, errors and required permission in the relevant feature draft beside the API behavior. The published tool schema describes the fields a client can send and receive. [MCP server concepts](https://modelcontextprotocol.io/docs/learn/server-concepts)

## First tool proposal

Start with “Show me the warehouse directory.” The proposed tool, `list_warehouses`, takes an empty object and returns structured data. Each entry contains the warehouse code, name and active status. Include inactive entries so the answer describes the whole directory. Revisit paging before committing to an unbounded list. [Warehouse requirements and permissions](rewrite/warehouses-prd.md)

Example result using invented data:

```json
{"warehouses":[{"code":"WH000001","name":"Main warehouse","is_active":true}]}
```

The MCP server calls the BuySell API on behalf of the signed-in user. The API checks `warehouses.read` and applies the same rules as it does for the web application. An empty directory returns an empty array. A denied request or an unavailable API returns an error with no warehouse data. These cases must be distinguishable from an empty directory.

Agree on one example request and response first. The API and MCP work can then proceed in parallel. Before release, discover and call the tool from the intended client against the real development API. Check a populated directory, an empty directory, a denied user, invalid arguments and an unavailable API.

## Development setup proposal

Use the official TypeScript server SDK in the same repository as the NestJS application. A hosted client connects to the MCP server by URL. If a desktop client needs standard input/output (stdio), it can launch a local process from the same codebase. Each connection uses one transport. Both entry points can share tool definitions, results and API calls under the user’s permissions. [MCP transports](https://modelcontextprotocol.io/specification/latest/basic/transports)

When the first tool enters development, install the server package in its Node workspace and commit the lockfile. Use MCP Inspector to discover tools, inspect their schemas and call them with test data. The commands below use the stable package versions found in npm during this review. Recheck them and the supported Node versions when implementation starts. [Server package](https://www.npmjs.com/package/@modelcontextprotocol/server) · [Inspector guide](https://modelcontextprotocol.io/docs/tools/inspector)

```sh
npm install --save-exact @modelcontextprotocol/server@2.6.0
npx @modelcontextprotocol/inspector@2.20.0
```

The current protocol revision is `2026-07-28`. Protocol dates and package versions are separate. Verify that the selected client and SDK support a common revision. [MCP versioning](https://modelcontextprotocol.io/specification/versioning) · [Official SDK support](https://modelcontextprotocol.io/docs/sdk)

## Decisions before a hosted release

Choose the first client and how users sign in. For hosted access, validate credentials issued for the MCP server. Obtain a separate credential intended for the BuySell API that represents the same user. The identity provider and delegation method remain open. [MCP security guidance](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices)

Keep the pilot read-only. Before proposing a tool that changes stock or money, agree on how the user confirms the action, how the API records who performed it, and what happens if the client retries after a timeout.
