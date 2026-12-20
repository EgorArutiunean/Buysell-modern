# MCP server design

**Direction agreed for planning:** Design each useful assistant tool alongside its BuySell API operation. Use Streamable HTTP over HTTPS for the first release. Other implementation choices below are proposals. Reviewed December 20, 2026.

## What belongs here

Model Context Protocol (MCP) lets an assistant discover and call named tools. Keep shared behavior and development guidance here. Record each approved tool’s user task, inputs, result, errors and required permission in the relevant feature draft beside the API behavior. The published tool schema describes the fields a client can send and receive. [MCP server concepts](https://modelcontextprotocol.io/docs/learn/server-concepts)

## First exercise: accounts and sessions

Use account creation, sign-in, session lookup and sign-out for the first end-to-end exercise over Streamable HTTP. Follow the existing [users and sign-in draft](rewrite/users-prd.md) for registration, verification, permissions and session lifetime.

Proposed test with two synthetic accounts:

1. Ana registers through BuySell, verifies her email and signs in. The MCP client uses the hosted authorization flow. Ana enters her credentials on the sign-in page.
2. Ana asks “Where am I signed in?” The proposed read-only tool, `list_my_sessions`, takes an empty object. The API derives the user from the authorized request. The result lists Ana’s usable BuySell browser sessions with their device labels and last-seen times. Ben’s sessions and session secrets stay private.
3. Ana signs out of one BuySell browser. Verify that browser requires sign-in again and that her other browser still works. From an authorized client, repeat the lookup and check that the signed-out browser has disappeared.
4. Separately revoke the MCP client’s authorization and verify that its next protected call requires authorization again. Whether browser sign-out should also end MCP access is an open design question.

This exercises the existing account flow with one new MCP tool. Registration and sign-out happen in BuySell for this proposed pilot. Before implementation, agree on the tool result with the team working on the users API and test it with the chosen client.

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
