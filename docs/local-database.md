# Local database

This repository uses Supabase only for the local PostgreSQL 17 database, SQL
migrations, and local Mailpit for catching test emails. Supabase Auth,
Storage, Realtime, Edge Functions, Studio, Analytics, and the PostgREST
Data API are not used: the rewrite keeps its custom NestJS authentication
([users PRD](rewrite/users-prd.md)) and Google Drive file storage
([files PRD](rewrite/files-prd.md)).

## Scope

- Local PostgreSQL 17 (major version 17 in [supabase/config.toml](../supabase/config.toml)) with SQL migrations enabled in `supabase/migrations/`.
- Local Mailpit for test emails, configured in `[local_smtp]` (web UI on `127.0.0.1:54324`, SMTP on `127.0.0.1:54325`). `[local_smtp]` is supported by Supabase CLI v2.108.0+ and v3.x; `[inbucket]` was removed in CLI v3.
- Unused local services stay disabled in [supabase/config.toml](../supabase/config.toml): `[api]`, `[auth]`, `[storage]`, `[realtime]`, `[edge_runtime]`, `[studio]`, and `[analytics]` are `enabled = false`.

## Local and hosted environments

- The local Docker stack (PostgreSQL on `127.0.0.1:54322`) is used for day-to-day development and tests.
- The hosted `buysell-modern-dev` project (environment `dev`, not production) is metadata for version parity only. Production will use a separate Supabase project later. Copy the exact pooler URI from the Supabase Dashboard **Connect** modal into an untracked `.env` file.

## Prerequisites

- Docker with a running daemon.
- Supabase CLI v2.108.0+ or v3.x.
- `psql` for direct connections, or the `docker exec` fallback.

## Setup and workflow

- Start the local stack: `supabase start`.
- Show the local services: `supabase status`.
- Connect to PostgreSQL: `psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -c 'SELECT version();'` (password from `supabase status`; the result must report PostgreSQL 17.x).
- Check Mailpit at `http://127.0.0.1:54324/`.
- Reset the database to current migrations: `supabase db reset`. Warning: this discards all local data in the database.
- Stop the local stack: `supabase stop`.
- If `psql` is not installed, use the database container instead: `docker exec -it supabase_db_buysell-modern psql -U postgres -d postgres -c "SELECT version();"`

## Local service state on Supabase CLI 3.8.0

On Supabase CLI 3.8.0, Kong starts on `127.0.0.1:54321` so `supabase status` advertises an API URL even though PostgREST and other disabled services aren't running; Mailpit works with Auth off.

## Security

- Never commit real credentials, `.env` files, or Supabase API keys. `.env` and `supabase/.env` are gitignored; copy `.env.example` to `.env` for local settings.
