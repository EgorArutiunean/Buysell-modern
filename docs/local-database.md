# Local database

This repository uses Supabase only for the local PostgreSQL 17 database
and local Mailpit for catching test emails. Prisma owns application schema
migrations in `prisma/migrations/`; `supabase/migrations/` stays unused.
Supabase Auth, Storage, Realtime, Edge Functions, Studio, Analytics, and the
PostgREST Data API are not used: the rewrite keeps its custom NestJS
authentication ([users PRD](rewrite/users-prd.md)) and Google Drive file
storage ([files PRD](rewrite/files-prd.md)).

## Scope

- Local PostgreSQL 17 (major version 17 in [supabase/config.toml](../supabase/config.toml)). Application schema migrations live in `prisma/migrations/` and are managed by Prisma (`npm run prisma:migrate:deploy`); `supabase/migrations/` stays unused.
- Local Mailpit for test emails, configured in `[local_smtp]` (web UI on `127.0.0.1:54324`, SMTP on `127.0.0.1:54325`). `[local_smtp]` is supported by Supabase CLI v2.108.0+ and v3.x; `[inbucket]` was removed in CLI v3.
- Unused local services stay disabled in [supabase/config.toml](../supabase/config.toml): `[api]`, `[auth]`, `[storage]`, `[realtime]`, `[edge_runtime]`, `[studio]`, and `[analytics]` are `enabled = false`.

## Local and hosted environments

- The project-specific Docker stack (PostgreSQL accessed at `127.0.0.1:54322`) is used for day-to-day development and tests. The Supabase CLI creates separate containers for its services.
- The hosted `buysell-modern-dev` project (environment `dev`, not production) is metadata for version parity only. Production will use a separate Supabase project later. Copy the exact pooler URI from the Supabase Dashboard **Connect** modal into an untracked `.env` file.

## Prerequisites

- Docker with a running daemon.
- Supabase CLI v2.108.0+ or v3.x.
- `psql` for direct connections, or the `docker exec` fallback.

## Setup and workflow

- On native Linux Docker Engine, start the project stack with `sh tools/start-local-stack.sh`. This creates a project-specific bridge network with localhost as the default port binding and passes it to Supabase CLI. If an older stack is running on another network, stop it first with `supabase stop` (this keeps the database volume), then use the script.
- Show the local services: `supabase status`.
- Copy `.env.example` to `.env` and replace `***` in the local `DATABASE_URL` with the database password in the `DB_URL` from `supabase status` (or copy that whole URL as `DATABASE_URL`).
- Connect to PostgreSQL: `psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -c 'SELECT version();'` (password from `supabase status`; the result must report PostgreSQL 17.x).
- Check Mailpit at `http://127.0.0.1:54324/`.
- Apply committed Prisma migrations to the local database: `npm run prisma:migrate:deploy`.
- Reset the database to current migrations: `supabase db reset --network-id supabase_local_buysell-modern` clears local data; apply Prisma migrations afterward with `npm run prisma:migrate:deploy`. Warning: this discards all local data in the database.
- When running `supabase db diff`, also pass `--network-id supabase_local_buysell-modern` so any temporary shadow database uses the project network.
- Stop the local stack: `supabase stop`.
- If `psql` is not installed, use the database container instead: `docker exec -it supabase_db_buysell-modern psql -U postgres -d postgres -c "SELECT version();"`
- For manual browser testing of Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `OAUTH_STATE_SECRET`), follow [Local Google OAuth setup](rewrite/users-prd.md#local-google-oauth-setup). Automated Jest tests inject a fake provider and need no Google credentials.

## Local service state on Supabase CLI 3.8.0

On Supabase CLI 3.8.0, Kong starts on port `54321` so `supabase status` advertises an API URL even though PostgREST and other disabled services aren't running; Mailpit works with Auth off.

Without the startup script, Supabase CLI can publish ports on all host interfaces. After starting, check `docker ps` and confirm ports `54321`, `54322`, `54324`, and `54325` are bound to `127.0.0.1`, with no `0.0.0.0` or `[::]` bindings. The bridge setting is verified with native Linux Docker Engine; Docker Desktop and other runtimes may behave differently, so do not assume they are protected. If the project network is removed, use the script to recreate it rather than running `supabase start` directly.

## Security

- Never commit real credentials, `.env` files, or Supabase API keys. `.env` and `supabase/.env` are gitignored; copy `.env.example` to `.env` for local settings.
