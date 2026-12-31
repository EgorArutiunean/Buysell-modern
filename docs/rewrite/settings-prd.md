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
| Session lifetime | Absolute session length. Defaults to 15 hours (54,000 seconds) and is written to `expires_at` at sign-in. |
| Session idle timeout | How long a session may go unused, measured from `last_seen_at`. Defaults to 8 hours (28,800 seconds). `last_seen_at` records each accepted user action in that browser. |
| Session retention | How long a session row is kept after it becomes unusable. Defaults to 30 days. The row is unusable when it is revoked, past `expires_at`, or past the idle timeout. |
| Verification link lifetime | How long an emailed address-verification link stays valid. Defaults to 1 hour (3,600 seconds). |
| Password reset link lifetime | How long an emailed password reset or add-password confirmation link stays valid. Defaults to 15 minutes (900 seconds); isolated behind an application-settings constant/config seam initially and made administrator-editable in a later settings release. Included in the user-facing confirmation notice and emailed message. |
| Failed password attempt limit | Consecutive wrong passwords allowed per account before the 30-second backoff begins (doubling up to 15 minutes on `user_passwords`). Defaults to `6`; isolated behind a dedicated application-settings constant/config seam in Stage 3a so the later settings release can back it from PostgreSQL without rewriting sign-in logic. |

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
even though they have different storage. Passwords and linked Google accounts
use dedicated protected structures, not ordinary settings columns. Second-factor
material is outside the first version. Deployment configuration and secrets, such as database connection details,
Google OAuth credentials (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`GOOGLE_REDIRECT_URI`), `OAUTH_STATE_SECRET`, and `ALLOWED_ORIGINS`, stay
outside ordinary editable settings and use environment configuration or a
secret manager.

Session lifetime, idle timeout, session retention, verification-link
lifetime, password reset link lifetime, and the failed password attempt limit
are application restrictions. A
personal preference cannot override them. The first browser-session release uses
fixed lifetime and idle defaults. A later release will let administrators edit
them independently for all users. Session limits are in the
[users PRD](users-prd.md#browser-sessions). The verification and password reset
link lifetimes are under
[emailed action links](users-prd.md#emailed-action-links). The failed password
attempt limit (default `6`) is under
[sign-in and security](users-prd.md#sign-in-and-security). The password reset
link lifetime defaults to 15 minutes (900 seconds) as a separate
application-wide setting from verification-link lifetime, is isolated behind a
settings seam initially, and is rendered into both confirmation notices and
emailed messages.

## Permissions

Follow the [permissions standard](permissions-standard.md). Administrators can
manage application-wide settings and can edit any user's personal settings.
Each user can view and edit their own personal settings; the server checks the
owner on each request. Other access, exact permission codes, and whether all
application settings are readable by non-administrators remain open.

Administrator access to another user's settings does not itself grant access to
passwords or authority to bypass the sign-in and recovery rules in the
[users PRD](users-prd.md). Define any administrative security actions separately.

The server validates settings changes. A settings change history is outside the
initial scope.

## Open questions

- Define column names, types, supported values, validation rules and ownership,
  including the megabyte-to-byte conversion factor.
- Define application settings tables and how personal settings rows are created.
- Define exact permission codes and read access.
- Decide which personal settings, if any, can override application defaults.
