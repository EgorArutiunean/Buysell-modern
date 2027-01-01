# PRD: Organization (Организация)

Status: agreed for the NestJS + PostgreSQL rewrite.

## Agreed scope

Buy Modern serves one organization. It is automatically the default for all
staff. A single profile is sufficient without a default flag or a selector.
Use `name` inside the application and `print_name` wherever a printed form
identifies our organization.

On incoming purchases (поступления), the supplier is the selected business
partner. A supplier product also references its supplier in the
[partner directory](partners-prd.md#agreed-for-the-first-version).

## Current application

The outgoing invoice uses the source warehouse name for the supplier in both
the [HTML and PDF print service](https://github.com/EgorArutiunean/faethon-system/blob/a49c882cd4773ac9fddd71a5cd4758419db44454/backend/app/services/documents_print_service.py).

## Database design and initialization

Keep one `organization` profile table in PostgreSQL, available from
application settings. The application always opens the same profile,
identified by a fixed internal key (`id = 1`). A searchable entity code
([entity code standard](entity-codes-standard.md)), an `is_active` flag, and an
organization selector add no value with one profile. Documents and warehouses
need no organization field. Additional fields (such as tax ID, phone, or bank
details) are intentionally omitted from the first version and will be added
later only if a real printed form requires them.

```mermaid
erDiagram
    organization {
        smallint id PK "fixed at 1"
        text name "required, non-blank"
        text print_name "required, non-blank"
        text address "optional, nullable"
        timestamptz created_at "required"
        timestamptz updated_at "required"
    }
```

PK means primary key. The two names can match.

### Database constraints

| Column | Type | Constraint / rule |
| --- | --- | --- |
| `id` | `SMALLINT` | `PRIMARY KEY CHECK (id = 1)` |
| `name` | `TEXT` | `NOT NULL CHECK (btrim(name) <> '')` |
| `print_name` | `TEXT` | `NOT NULL CHECK (btrim(print_name) <> '')` |
| `address` | `TEXT` | `NULL`, `CHECK (address IS NULL OR btrim(address) <> '')` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` |

### Initialization (same approach as User 1)

Follow the same bootstrap pattern as the first administrator account in the
[permissions standard](permissions-standard.md#initial-roles-and-first-administrator):

- The migration creates the empty `organization` table with `CHECK (id = 1)`
  and seeds no placeholder or demo row.
- The future one-time `admin-tools` server-side setup command inserts row
  `id = 1` from operator-supplied `name`, `print_name`, and optional `address`,
  failing safely if row `id = 1` already exists.
- The profile stays active for the life of the installation. There are no
  user-facing create, deactivate, or delete operations.

## Permissions

Follow the [permissions standard](permissions-standard.md).

- **Resource boundary:** `organizations` (single profile row, `id = 1`).
- **Supported permissions:** `organizations.read` and `organizations.update`.
  No create or delete permission is defined.
- **Role grants:** only `administrator` receives `organizations.read` and
  `organizations.update`. The `authenticated` base role and all other business
  roles (`director`, `manager`, `accountant`, `warehouse`, `driver`) receive no
  `organizations.*` grants.
- **Related-resource access:** existing document permissions govern the
  organization details printed on documents, which the server reads internally.
- **Business restrictions:** row `id = 1` cannot be created, deactivated, or
  deleted through the HTTP API, even by administrators.

## HTTP contract (OpenAPI 3.1.0)

OpenAPI tag: `Organization`.

Prerequisites: `cookieAuth` session guard, Stage 6 CSRF guard on `PATCH`, and
the `user_roles` / permission guard from the
[permissions standard](permissions-standard.md). Audit logging for successful
updates (`module: 'organization'`, `record_type: 'organization'`,
`record_id: 1`, `action: 'update'`, before/after changed fields) waits until
`audit_entries` is implemented per the [audit log PRD](audit-log-prd.md).

- **`GET /api/organization`** (`operationId: 'getOrganization'`, `cookieAuth`, `organizations.read`)
  - Returns `200 OK` with
    `{ id: 1, name, printName, address, createdAt, updatedAt }` (`address` is
    `string | null`; timestamps are UTC ISO-8601 strings).
  - Errors: `401 Unauthorized`, `403 Forbidden` (missing permission),
    `404 Not Found` (`"Organization profile is not initialized."` when row `1`
    does not exist yet).
- **`PATCH /api/organization`** (`operationId: 'updateOrganization'`, `cookieAuth` + CSRF, `organizations.update`)
  - Strict JSON body (`z.strictObject`): optional `name` (string, max 200
    characters), optional `printName` (string, max 255 characters), optional
    `address` (nullable string, max 500 characters). Requires at least one field
    (`400 Bad Request` for `{}`).
  - The service trims provided strings, rejects whitespace-only `name` or
    `printName` with `400 Bad Request`, normalizes whitespace-only `address`
    (or `null`) to `null`, updates `updated_at`, and returns `200 OK` with the
    full profile shape.
  - Errors: `400 Bad Request`, `401 Unauthorized`, `403 Forbidden` (missing
    permission or CSRF check failed), `404 Not Found` (uninitialized).

## Printing and history

- On an outgoing invoice, show the organization's `print_name` as supplier and
  the dispatch warehouse separately.
- Preserve the organization details used on a posted document so later edits do
  not change its reprint (owned by the future documents module).

## Agreed example

1. Calling `GET /api/organization` or `PATCH /api/organization` before row `1`
   is created returns `404 Not Found` (`"Organization profile is not initialized."`).
2. `admin-tools` initializes row `1` with `name: "Faethon"`,
   `printName: "SRL Faethon"`, and `address: null`.
3. An administrator calls `PATCH /api/organization` with
   `{ "address": "  10 Stefan cel Mare St  " }`. The server trims `address` to
   `"10 Stefan cel Mare St"`, updates `updatedAt`, and returns `200 OK`.
4. A manager calling `GET /api/organization` receives `403 Forbidden`.
5. A posted outgoing invoice created before a later `printName` edit still
   reprints `"SRL Faethon"`.
