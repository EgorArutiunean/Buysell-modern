# PRD: Application and user settings — NestJS + PostgreSQL rewrite

Status: draft. This records the agreed storage and access approach. The first
settings, their defaults, and the detailed schemas remain to be decided.

## Scope and storage

- Store application-wide settings and personal settings in PostgreSQL.
- Store each setting in its own named column, with an appropriate database type
  and validation. The application defines the allowed values and defaults.
- Group application settings by the area of the program that owns them. The
  files PRD proposes configurable allowed file types and a maximum upload size;
  their values and exact columns remain open.
- Store personal settings separately from the user profile, linked to the user
  by `user_id`. The exact table structure remains open.
- A personal preference overrides an application default only when that
  particular setting explicitly allows it. Users cannot override application
  restrictions such as an upload size limit.

## First application settings

For now, include only these application-wide settings:

| Setting | Purpose |
| --- | --- |
| Default language | Russian (`ru`), used when a user has not selected a language. |
| Default time zone | Moldova (`Europe/Chisinau`), used when a user has not selected a time zone. |
| Allowed file types | Initially JPEG, PNG, PDF and Word documents (`.doc` and `.docx`). |
| Maximum file size | Initially 2 MB per file, displayed and managed in megabytes. |

The application converts the configured megabyte limit to bytes internally for
validation. The precise conversion factor, column names, types and validation
rules remain open. See the [files PRD](files-prd.md) for the file upload policy.

## First personal settings

| Setting | Purpose | Proposed default |
| --- | --- | --- |
| `language` | Interface language for the user. | Application default. |
| `time_zone` | Time zone used to display dates and times. | Application default. |

The supported values, column types and how an unset
personal value inherits the default remain to be decided. Timestamps remain
distinct from their display time zone.

Account settings can present profile, sign-in and preference controls together
even though they have different storage. Passwords, linked Google accounts and
two-factor verification material use dedicated protected structures, not ordinary
settings columns. Deployment configuration and secrets, such as database
connection details and Google credentials, stay outside ordinary editable
settings and use environment configuration or a secret manager.

## Permissions

Follow the [permissions standard](permissions-standard.md). Administrators can
manage application-wide settings and can edit any user's personal settings.
Each user can view and edit their own personal settings; the server checks the
owner on each request. Other access, exact permission codes, and whether all
application settings are readable by non-administrators remain open.

Administrator access to another user's settings does not itself grant access to
passwords, two-factor secrets, or authority to bypass the sign-in and recovery
rules in the [users PRD](users-prd.md). Define any administrative security
actions separately.

The server validates settings changes. A settings change history is outside the
initial scope.

## Open questions

- Define column names, types, supported values, validation rules and ownership,
  including the megabyte-to-byte conversion factor.
- Define application settings tables and how personal settings rows are created.
- Define exact permission codes and read access.
- Decide which personal settings, if any, can override application defaults.
