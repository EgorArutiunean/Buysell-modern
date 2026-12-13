# PRD: Users and sign-in — NestJS + PostgreSQL rewrite

Status: draft. This records the decisions made so far; the proposed field details
and open questions still need discussion.

## Goal

Identify each user, support sign-in and personal account settings, and grant
business access through roles. People can register with Google or with email
and password. Yandex sign-in is outside the current scope.

## User fields

| Field | Proposed type | Notes |
| --- | --- | --- |
| `id` | bigint identity | Internal key; never reused. |
| `code` | text | Generated US code under the [entity code standard](entity-codes-standard.md). |
| `name` | text | Required; person's displayed name. |
| `email` | text | Required; stored lowercase and unique regardless of capitalization. Contact address and possible login. |
| `email_verified_at` | timestamptz | Empty until the current email address is verified. |
| `phone` | text | Optional contact number. |
| `is_active` | boolean | Required. True means active. False means blocked. The registration default remains open. |
| `created_at` | timestamptz | Set on creation. |
| `updated_at` | timestamptz | Set on creation and refreshed on update. |

The field names follow the existing rewrite drafts: lowercase `snake_case`,
`id`, `name`, `created_at` and `updated_at`. The `is_active` field follows the shared
[activation convention](permissions-standard.md#activation-convention).

Warehouse staff receive the shared `warehouse` role through the usual user
role assignment. It applies across all [warehouses](warehouses-prd.md). Personal and
application-wide settings are stored separately in the database, with one
column per setting. Users may edit their own settings; administrators may edit
any user's settings and manage application-wide settings. See the
[settings PRD](settings-prd.md) for the agreed approach and open details.

## Sign-in data model

One row in `users` represents one Buy Modern account. Its ID owns the profile,
role assignments and personal settings. Each sign-in method points to that same ID.

![User account, optional password, external accounts emailed action links and sessions](images/user-sign-in-data-model.svg)

<details>
<summary>Editable relationship diagram and field types</summary>

```mermaid
erDiagram
    users ||--o| user_passwords : "has a password"
    users ||--o{ user_external_accounts : "links provider accounts"
    users ||--o{ user_action_tokens : "receives emailed links"
    users ||--o{ user_sessions : "has browser sessions"
    users {
        bigint id PK
        text code
        text name
        text email UK
        timestamptz email_verified_at
        text phone
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    user_passwords {
        bigint user_id PK,FK
        text password_hash
        timestamptz password_changed_at
    }
    user_external_accounts {
        bigint user_id FK
        text provider
        text provider_user_id
        timestamptz linked_at
        jsonb provider_metadata "optional"
    }
    user_action_tokens {
        bigint id PK
        bigint user_id FK
        text purpose
        text email
        text token_hash UK
        timestamptz created_at
        timestamptz expires_at
        timestamptz used_at "optional"
    }
    user_sessions {
        bigint id PK
        bigint user_id FK
        text token_hash UK
        timestamptz created_at
        timestamptz expires_at
        timestamptz revoked_at "optional"
    }
```

</details>

**How to read the diagram.** Each password or external link belongs to exactly
one user. A user has zero or one password row and zero or more external links.
Each emailed action link belongs to one user. A user can receive many links over time.
PK means primary key (identifies a row), FK means foreign key (points to a row
in another table), and UK means a unique value.

- `user_passwords.user_id` identifies the password row and references
  `users.id`. Email sign-in finds the user by verified email and checks the
  entered password against that user's stored hash. A Google-only account has
  no password row.
- `user_external_accounts` stores one row per link. The pair
  `(provider, provider_user_id)` must be unique. After the provider confirms
  sign-in, Buy Modern looks up that pair and follows `user_id` to the account.
  The pair `(user_id, provider)` must also be unique, allowing each user one
  account per provider. Link only after the user proves control. An email match
  alone is insufficient.
- `provider_metadata` is an optional JSON object for the linked account. Use
  SQL `NULL` when there is nothing to display. The only approved key is
  `display_name` (text), for example `{"display_name": "Ana K."}`. Account
  settings can show “Google · Ana K.” or simply “Google” when the name is
  absent. Keep the Buy Modern profile name in `users.name`. Use the provider
  and its account ID for sign-in. Exclude passwords, tokens and raw provider
  responses from metadata.
- Removing a sign-in method requires another usable method to remain. All
  methods share the user's account status, permissions and second-factor check.

**Example.** Ana is user 42. Her external link is `(42, google, G123)`.
If Buy Modern supports Yandex later, Ana can link `(42, yandex, Y456)` in
the same table. Both lookups return user 42. If she adds a password, its row
also uses `user_id = 42`. Google is the only external provider in the first release.

### Emailed action links

Use one `user_action_tokens` row per emailed link. Its `purpose` is either
`verify_email` or `reset_password`. The `email` field holds the address the
link was sent to. Store a unique one-way hash of the link secret in
`token_hash`. Record when the link was issued and when it expires.

Accept a link only for its stated purpose, before expiry and while `used_at`
is empty. Opening the link leaves it available. Completing the action and
setting `used_at` happen in one database operation, so a link can succeed
only once.

For example, when Ana requests an email change, the verification row holds
her proposed address. Her current address stays in `users.email` until she
confirms. On confirmation, update `users.email`, set `users.email_verified_at`
and mark the link used together.

### Browser sessions

Each completed sign-in creates one `user_sessions` row for that browser, after
any required second-factor check. Every sign-in method uses this table. One
user can have several sessions. The row ID identifies the database record.
Issue a fresh, unpredictable session secret to the browser and store only its
unique one-way hash in `token_hash`.

The browser sends the secret in an HTTPS-only cookie (`Secure`) that page
scripts cannot read (`HttpOnly`). Set an explicit `SameSite` policy compatible
with the external sign-in flow and protect requests that change data against
cross-site forgery. Keep the secret out of URLs and logs. On each authenticated
request the server checks that the account is active, the session has not
expired and `revoked_at` is empty.
[OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

Ordinary sign-out sets `revoked_at` for the current session and clears its
browser cookie. For example, signing out on a laptop leaves a separate phone
session usable. A completed password reset or account block revokes all of
the user's existing sessions as part of the same operation. Unblocking
requires a fresh sign-in.

## Sign-in and security

- Support email and password and Google as sign-in methods. A user can link
  Google to an existing email-and-password account and use either method to
  sign in to that same account. Provider identifiers and password credentials
  use the separate tables above. Never store a
  plain-text password.
- For email-and-password registration, send a verification link and require the
  person to confirm the address before signing in. For Google registration,
  accept the address as verified only if Google confirms it is verified;
  otherwise require verification through this application before sign-in.
- Verify a new email address before replacing the existing address. Verification
  is separate from the user's `is_active` flag.
- Linking an external account must verify control of the accounts. Do not merge
  accounts based only on matching email addresses. Define verification, linking,
  recovery and duplicate-account behavior before implementation.
- To link Google to an existing email-and-password account, the user first signs
  in to that account, chooses **Link Google account** in account settings, then
  signs in to Google and confirms the link. Afterward either method signs in to
  the same account. If an unlinked Google sign-in has an email matching an
  existing account, do not link automatically: ask the user to sign in to the
  existing account first and link Google from settings.
- A Google-only user can add email-and-password sign-in: sign in with Google,
  choose **Add a password** in account settings, verify control of the registered
  email address, and set a password. Either method can then be used to sign in.
  Keep at least one usable sign-in method: for example, Google can be unlinked
  after adding a password, but not while it is the only usable method.
- Two-factor authentication is optional for every user, including
  administrators. A user can enable it for their own account. Apply it after
  any linked sign-in method when enabled. Store protected verification material
  separately from ordinary settings. The second-factor method and recovery flow
  remain open.
- Blocking an account sets `is_active` to false and ends all existing sessions.
  A blocked account cannot sign in. Unblocking sets the flag to true and
  requires a fresh sign-in.

### Password recovery

1. The user selects **Forgot password?** and enters their email address.
2. The application sends a time-limited password reset link to that address.
3. The user opens the link and sets a new password.
4. The application ends the user's existing sessions; other devices must sign
   in again.
5. Two-factor authentication remains enabled if the user had enabled it.

Reset-link expiry and the detailed recovery flow remain to be specified.

## Permissions

Follow the [permissions standard](permissions-standard.md). Every signed-in user
automatically has the `authenticated` base role, including users with business
roles. It grants only these actions on the user's own account:

- View and update their own name and email.
- Change their own password when they have a password sign-in method.
- Enable or disable their own two-factor authentication.
- Manage their own linked sign-in methods, subject to safe linking and recovery
  rules that remain to be defined.

The server enforces that these actions apply only to the signed-in user's own
account. The role grants no access to other users or business data, including
products, files, documents and financial information. Registration does not
automatically grant a business role. An administrator can assign one or more
additional roles; their permissions combine with the base role. A user without
a business role can sign in and manage their own account only.

For example, a newly registered user cannot list products or access another
user's account. After receiving the manager role, they gain its business
permissions while retaining their own-account access. Permission codes and the
mechanism for granting the automatic base role remain to be designed.

## Open questions

- Choose the maximum session lifetime, inactivity timeout and session-row retention period.

- Define verification-link expiry and renewal, and whether a name supplied by
  Google can be changed independently.
- Define reset-link expiry and the detailed email-and-password registration and
  recovery flows.
- Choose the second-factor method and recovery process.
- Define password hashing details, safe link changes, and how to enforce the last
  usable sign-in method rule. Settings details are tracked in the settings PRD.
- Define account administration permissions, the registration default for `is_active` and the block/unblock workflow,
  audit events, and retention or deletion rules.
- Decide whether and how administrators are notified about new registrations.
