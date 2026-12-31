# PRD: Users and sign-in — NestJS + PostgreSQL rewrite

Status: draft. This records the decisions made so far; the proposed field details
and open questions still need discussion.

## Goal

Identify each user, support sign-in and personal account settings, and grant
business access through roles. People can register with Google or with email
and password. Yandex sign-in is outside the current scope. Passkeys are
postponed to a later version.

## User fields

| Field | Proposed type | Notes |
| --- | --- | --- |
| `id` | bigint identity | Internal key; never reused. Starts at `2` so ID `1` stays reserved for the future one-time `admin-tools` [first-administrator bootstrap](permissions-standard.md#initial-roles-and-first-administrator); gating ordinary registration on bootstrap completion waits until `admin-tools` is built. |
| `code` | text | Generated US code under the [entity code standard](entity-codes-standard.md). |
| `name` | text | Optional at email registration; person's displayed name when available. |
| `email` | text | Required; stored lowercase and unique regardless of capitalization. Contact address and possible login. |
| `email_verified_at` | timestamptz | Empty until the current email address is verified. |
| `phone` | text | Optional contact number. |
| `is_active` | boolean | Required. Defaults to true on registration. False means an administrator has blocked the account. Sign-in also requires a verified email. |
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
        int failed_attempts
        timestamptz locked_until "optional"
    }
    user_external_accounts {
        bigint user_id PK,FK
        text provider PK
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
        bigint      id PK
        bigint      user_id FK
        text        token_hash UK
        text        device_label
        timestamptz created_at
        timestamptz last_seen_at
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
  no password row. `password_hash` stores an Argon2id hash, including a unique
  salt for that password. The minimum settings are 19 MiB of memory, 2
  iterations, and 1 thread, following the
  [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
  The plain password is never stored, and the first version adds no separate
  pepper. If those settings are raised later, the application replaces the
  stored hash the next time that person signs in with the correct password.
  For Stage 3a backoff tracking, store consecutive wrong-password state in
  PostgreSQL on this table: `failed_attempts` (integer, default `0`) and
  `locked_until` (nullable `timestamptz`).
- `user_external_accounts` stores one row per link with composite primary key
  `(user_id, provider)` (no surrogate `id` column) and foreign key `user_id`
  referencing `users.id` (`ON DELETE CASCADE`). The pair
  `(provider, provider_user_id)` must be unique. After the provider confirms
  sign-in, Buy Modern looks up that pair and follows `user_id` to the account.
  The composite primary key also guarantees each user has at most one account
  per provider. Link only after the user proves control. An email match alone
  is insufficient.
- `provider_metadata` is an optional JSON object for the linked account. Use
  SQL `NULL` when there is nothing to display. The only approved key is
  `display_name` (text, capped at 100 characters), for example
  `{"display_name": "Lena K."}`. Account settings can show “Google · Lena K.”
  or simply “Google” when the name is absent. Keep the Buy Modern profile name
  in `users.name`. Use the provider and its account ID for sign-in. Exclude
  passwords, tokens and raw provider responses from metadata.
- Removing a sign-in method requires another usable method to remain. All
  methods share the user's account status and permissions.

**Example.** Lena is user 42. Her external link is `(42, google, G123)`.
If Buy Modern supports Yandex later, Lena can link `(42, yandex, Y456)` in
the same table. Both lookups return user 42. If she adds a password, its row
also uses `user_id = 42`. Google is the only external provider in the first release.

### Emailed action links

Use one `user_action_tokens` row per emailed link. Its `purpose` is
`verify_email`, `reset_password`, or `add_password`. The `email` field holds
the address the link was sent to. Store a unique one-way hash of the link
secret in `token_hash`. Record when the link was issued and when it expires.

Accept a link only for its stated purpose, before expiry and while `used_at`
is empty. Opening the link leaves it available. Completing the action and
setting `used_at` happen in one database operation, so a link can succeed
only once.

For example, when Lena requests an email change, the verification row holds
her proposed address. Her current address stays in `users.email` until she
confirms. On confirmation, update `users.email`, set `users.email_verified_at`
and mark the link used together.

The verification-link lifetime is an application-wide setting. See the
[settings PRD](settings-prd.md). A person cannot override it. The default is
1 hour (3,600 seconds). Sending another verification link for the same address
invalidates the previous unused link. Password reset (`reset_password`) and
add-password (`add_password`) links use the separate **Password reset link
lifetime** application-wide setting in the [settings PRD](settings-prd.md)
(default 15 minutes / 900 seconds, not user-overridable; isolated behind an
application-settings constant/config seam initially). Both the HTTP confirmation
response and the emailed message include the configured lifetime (for example,
`"It expires in 15 minutes."`). Sending another link of the same purpose for
the same user invalidates the previous unused link of that purpose.

### Browser sessions

Each completed sign-in creates one `user_sessions` row for that browser. The
first version has no second factor, so the row is created when password or
Google sign-in succeeds. Every sign-in method uses this table. One user can
have several sessions. The row ID identifies the database record. Issue a
fresh, unpredictable session secret to the browser — 32 cryptographically
random bytes encoded as base64url — and store only its unique SHA-256 hex
digest in `token_hash` (matching `ActionTokenService`).

`created_at` is the sign-in time. `expires_at` is the absolute end of the
session. It is set at sign-in, and later requests do not move it. `last_seen_at`
starts at sign-in. In the first version, an accepted request triggered by a user action counts as activity in that browser. Automatic refreshes and background jobs do not count. Review this rule and its tests when adding dashboard polling or other automation. Record the time of every accepted user action in that browser’s session. The idle
timeout is measured from `last_seen_at`. `revoked_at` stays empty until the
session ends. `device_label` is a short name derived on the server from the `User-Agent`
request header at sign-in, for example "Chrome on Windows", so a person can
tell their sessions apart. Fall back to `"Unknown device"` when the header is
absent or unrecognized, and cap the stored label at 100 characters. The client
IP and a status column are not stored.

The absolute lifetime, the idle timeout, and the session-row retention period
are application-wide settings. See the [settings PRD](settings-prd.md). A person
cannot override them. Use fixed lifetime and idle defaults initially. A later settings change will let administrators edit these two values independently for all users. The absolute lifetime defaults to 15 hours (54,000
seconds) and is written into `expires_at` at sign-in. The idle timeout defaults
to 8 hours (28,800 seconds). A person who returns within the idle timeout stays
signed in until the absolute end, so a work shift stays signed in and a terminal
left unused signs out the same day. A session row is kept for 30 days after it
becomes unusable, then deleted. It is unusable when `revoked_at` is set, when
`expires_at` has passed, or when `last_seen_at` is outside the idle timeout.
An idempotent `SessionRetentionService.purgeExpiredSessions(now)` executes one
set-based `DELETE` on `user_sessions` for rows where `revoked_at <= now - retention`,
`expires_at <= now - retention`, or `last_seen_at <= now - (idle_timeout + retention)`.
Run it daily via an in-process NestJS scheduled job (`@nestjs/schedule`, for
example at `03:00 UTC`, with no Redis or external worker required) and expose
an internal CLI/maintenance invocation for manual runs. Use the injected `CLOCK`
so Jest tests verify exact 30-day boundaries deterministically.

The browser sends the secret in a cookie named `session` (matching `cookieAuth`
in the [OpenAPI and Swagger guide](../openapi.md)) with these attributes:

- `HttpOnly` so page scripts cannot read the secret.
- `SameSite=Lax` so it stays compatible with the future Google OAuth redirect
  flow.
- `Path=/`.
- `Max-Age=54000` (15 hours), matching the default `expires_at` lifetime.
- `Secure=true` by default; set `SESSION_COOKIE_SECURE=false` only for
  plain-HTTP local development and testing (ignored or disallowed when
  `NODE_ENV === 'production'`).

Protect authenticated state-changing requests (`POST`, `PUT`, `PATCH`,
`DELETE`) against cross-site forgery starting with the first authenticated
mutating endpoint (Stage 6: `POST /api/auth/sign-out`) using `Origin` /
`Referer` and `Sec-Fetch-Site` validation alongside `SameSite=Lax`. Keep the
secret out of URLs and logs. On each authenticated
request the server accepts the session when the account is active, the current
time is before `expires_at`, the current time is within the idle timeout after
`last_seen_at`, and `revoked_at` is empty. This follows the
[OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Ordinary sign-out sets `revoked_at` for the current session and clears its
browser cookie. For example, signing out on a laptop leaves a separate phone
session usable.

The signed-in person can see their own usable sessions: the device label, when
the session started, and when it was last used. Mark the browser making the request as “This session”. They can end any of those
sessions. Ending one sets `revoked_at` on that row and leaves the others usable.
A separate “Sign out of all devices” action ends all of the caller’s browser sessions, including the current one.
An administrator can see and end the usable sessions of any account. Ending a
session signs that device out. It does not block the account.

A completed password reset revokes all of the user's existing sessions as part
of the same operation. Only an administrator can block or unblock an account.
Blocking sets `is_active` to false and revokes every existing session
immediately, so every device is signed out. A blocked account cannot sign in.
Unblocking sets the flag to true and requires a fresh sign-in.

### Agreed examples

- Lena confirms her email on her phone and signs in on her laptop. A new browser requires no additional check. Later she signs in on her phone. Her dashboard shows both browsers and marks the phone as the current session when viewed there.
- Two laptops can both appear as “Chrome on Windows”. The dashboard shows their start and last-use times and marks the current session. Each row carries a distinct session identifier, separate from the browser secret. For self-service sign-out, the server verifies the selected session belongs to the caller and ends only that row.
- Signing out on the laptop removes its entry. Lena can also end the laptop session from her phone. In either case the laptop’s next protected request requires sign-in and the phone still works. Choosing **Sign out of all devices** ends both if both are active.
- Lena signs in at 8 AM. If she opens orders at 10:00 AM and 10:02 AM and then walks away, automatic dashboard refreshes do not extend her session and the eight-hour idle limit is reached at 6:02 PM. If she stays active throughout, she must sign in again at 11 PM. Activity on her phone does not extend her laptop session.
- Blocking Lena ends both sessions immediately. Unblocking lets her sign in again. Neither old browser session regains access.

## Sign-in and security

- Count consecutive wrong passwords per account across browsers in PostgreSQL on `user_passwords` (`failed_attempts`, `locked_until`).
  - The attempt limit defaults to `6` consecutive wrong passwords and is treated as an application-wide restriction in the [settings PRD](settings-prd.md) (not overridable by users). Isolate it behind a dedicated application-settings constant/config seam in Stage 3a so the later settings release can back it from PostgreSQL application settings without rewriting sign-in logic.
  - Backoff schedule for `failed_attempts >= 6`: wait `min(30 * 2^(failed_attempts - 6), 900)` seconds before accepting another password attempt (`6` → 30 s, `7` → 60 s, `8` → 120 s, `9` → 240 s, `10` → 480 s, `11+` → 900 s / 15-minute cap).
  - During an active wait (`now < locked_until`): run a dummy Argon2id verification for timing parity, return the exact same `401 Unauthorized` and generic message — “Sign-in failed. Wait a moment before trying again, or use Forgot password.” — with **no** `Retry-After` header, and do **not** increment `failed_attempts` or extend `locked_until`.
  - At or after `locked_until`: evaluate the attempt normally. Successful password sign-in resets `failed_attempts` to `0` and clears `locked_until`. A failed attempt increments `failed_attempts` and sets the next doubled `locked_until`.
  - Track backoff state only on verified (`email_verified_at` is set), active (`is_active = true`) accounts that have a `user_passwords` row. Unverified, blocked, and unknown-email attempts return the same generic `401` message without mutating backoff state.
  - Update `user_passwords` backoff state atomically using row-level locking (`SELECT ... FOR UPDATE` or an atomic conditional transaction) while running Argon2id CPU work outside long-held database locks, so parallel wrong guesses across browsers cannot lose increments.
  - Existing sessions and password recovery stay available during the wait. A completed password reset also resets `failed_attempts` to `0` and clears `locked_until`. Send no email alert for failed attempts.
- Support email and password and Google as sign-in methods. A user can link
  Google to an existing email-and-password account and use either method to
  sign in to that same account. Provider identifiers and password credentials
  use the separate tables above. Never store a
  plain-text password.
- For email-and-password registration, the person enters email and password only. The form offers Show password and has no confirmation-password field. The application creates the account and sends a verification link.
  Completing verification sends Lena to the sign-in page with “Email confirmed. You can now sign in.” Both the registration browser and the browser used for confirmation remain signed out until an explicit sign-in. For Google registration,
  accept the address as verified only if Google confirms it is verified;
  otherwise require verification through this application before sign-in.
  When Google supplies a name, copy it into `users.name` once. The person can
  change `users.name` afterward. The Google account label stays in
  `provider_metadata`. When an email address is confirmed, or a Google
  registration arrives with an address Google has verified, write one audit
  notification that names the new account and includes no password.
  Registration does not wait for an administrator, and the first version sends
  no separate email. See the [audit log PRD](audit-log-prd.md).
- Verify a new email address before replacing the existing address. Verification
  is separate from the user's `is_active` flag.
- To link Google to an existing email-and-password account, the user first signs
  in to that account, chooses **Link Google account** in account settings, then
  signs in to Google and confirms the link. Afterward either method signs in to
  the same account. If an unlinked Google sign-in has an email matching an
  existing account, do not link automatically: ask the user to sign in to the
  existing account first and link Google from settings.
- A Google-only user can add email-and-password sign-in: sign in with Google,
  choose **Add a password** in account settings, verify control of the registered
  email address, and set a password. Either method can then be used to sign in.
  The user can unlink Google from account settings. The server rejects the
  request if the account lacks a usable email-and-password sign-in method.
- Second-factor authentication is outside the first version. A later version
  may require an extra proof after the password or Google sign-in and before
  creating the session row.
- Only an administrator can block or unblock an account. Blocking sets
  `is_active` to false and revokes every existing session immediately, so the
  person is signed out on every device. A blocked account cannot sign in.
  Unblocking sets the flag to true and requires a fresh sign-in. Ending one
  session from the device list signs out only that device and leaves the
  account active.

### Password sign-in and profile HTTP contract (Stage 3)

The API uses camelCase JSON fields matching `RegisteredUserSchema` in
[`src/auth/auth.dto.ts`](../../src/auth/auth.dto.ts) and documents both
operations in [`openapi/openapi.json`](../../openapi/openapi.json).

- **`POST /api/auth/sign-in`**
  - Request body: strict JSON object `{ email, password }`. Unexpected
    properties are rejected with `400 Bad Request`. Normalize `email` to
    lowercase in the service and preserve `password` whitespace verbatim.
  - Success (`200 OK`): verify the password for an active (`is_active = true`),
    email-verified (`email_verified_at` is set) user. If
    `PasswordService.needsRehash` indicates updated Argon2id parameters,
    replace the stored hash transparently. Create one `user_sessions` row
    storing only the one-way hash of a fresh, unpredictable session secret and
    the derived `device_label`, set the `session` cookie with the attributes
    above, and return:
    `{ "user": { "id", "code", "name", "email", "phone", "isActive", "emailVerifiedAt" } }`
    (`id` is a decimal string, `name` and `phone` are nullable strings, and
    `emailVerifiedAt` is a UTC ISO-8601 string). If the request already carries
    a valid `session` cookie, still issue a fresh `user_sessions` row and
    replace the cookie (preventing session fixation), and revoke the previous
    session row for that browser.
  - Failure (`401 Unauthorized`): return the exact same `401` status and generic
    message — `"Sign-in failed. Wait a moment before trying again, or use Forgot password."`
    — for a wrong password, unknown email, unverified email, or blocked account
    (`is_active = false`) to prevent account enumeration. Run a dummy Argon2id
    verification when the email is unknown or the account has no
    `user_passwords` row so response timing does not leak account existence.
    Set no `Set-Cookie` header and create no `user_sessions` row.
- **`GET /api/me`** (protected by `cookieAuth` session guard)
  - Success (`200 OK`): validate the `session` cookie against an active user
    and a `user_sessions` row that is not revoked (`revoked_at` is empty),
    before `expires_at`, and within the 8-hour idle timeout from
    `last_seen_at`. Update `last_seen_at` to the current time and return the
    caller's profile:
    `{ "id", "code", "name", "email", "phone", "isActive", "emailVerifiedAt" }`.
  - Failure (`401 Unauthorized`): return `401` when the `session` cookie is
    missing, unknown, revoked, past `expires_at`, past the idle timeout, or
    when the user account is blocked (`is_active = false`).

**Agreed example.** After Lena confirms her email, she calls
`POST /api/auth/sign-in` from Chrome on Windows with her email and password.
The server creates one `user_sessions` row with `device_label = "Chrome on Windows"`,
sets the `HttpOnly; SameSite=Lax; Path=/; Max-Age=54000; Secure` cookie named
`session`, and returns `200 OK` with `{ user: { ... } }`. Calling `GET /api/me`
with that cookie updates `last_seen_at` and returns Lena's profile. Attempting
to sign in with a wrong password, an unverified email, or a blocked account
returns `401 Unauthorized` with `"Sign-in failed. Wait a moment before trying again, or use Forgot password."`
and sets no cookie.

### Google OAuth sign-in, registration, and linking HTTP contract (Stages 4a–4b)

Use server-side OAuth 2.0 / OIDC Authorization Code + PKCE (`S256`) redirects
so `GOOGLE_CLIENT_SECRET` stays strictly on the server and the flow works with
the `SameSite=Lax` `session` cookie.

- **Configuration and test seam:**
  - Read `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and
    `OAUTH_STATE_SECRET` (HMAC-SHA256 signing key for short-lived cookies) from
    environment configuration / secret manager, documented in `.env.example`.
    They are deployment configuration, not editable application settings (see
    [settings PRD](settings-prd.md)).
  - Place Google OAuth URL building, code exchange, and ID-token verification
    behind an injectable `GoogleOAuthProvider` interface. Production uses
    [`google-auth-library`](https://github.com/googleapis/google-auth-library-nodejs)
    (`OAuth2Client`: `generateCodeVerifierAsync`, `generateAuthUrl`,
    `getToken`, and `verifyIdToken` with an explicit `payload.nonce` check
    matching the signed `oauth_state` cookie); Jest integration tests inject a
    deterministic fake provider without network calls.
  - Store transient flow state in an HMAC-signed cookie named `oauth_state`
    (`HttpOnly; SameSite=Lax; Path=/api/auth/google; Max-Age=600`, `Secure`
    controlled by the same `SESSION_COOKIE_SECURE` rule as `session`) carrying
    `{ state, nonce, codeVerifier, flow: 'sign_in' | 'link', userId? }`.
  - Resolve all post-callback frontend redirects (`/`, `/sign-in?...`,
    `/settings/account?...`) against `APP_BASE_URL` (trimmed of any trailing
    `/`) so cross-port local development returns cleanly to the frontend
    origin.
- **Stage 4a — Google sign-in and registration:**
  - **`GET /api/auth/google`** (`operationId: 'startGoogleSignIn'`)
    - Issues the signed `oauth_state` cookie (`flow: 'sign_in'`) and responds
      `302 Found` redirecting to Google's authorization URL with `state`,
      `nonce`, and PKCE `S256` `code_challenge`.
  - **`GET /api/auth/google/callback`** (`operationId: 'completeGoogleAuth'`)
    - Validates and clears `oauth_state`, exchanges `code`, and verifies the ID
      token (`sub`, `email`, `email_verified`, optional `name`) through
      `GoogleOAuthProvider`.
    - **Linked `(google, sub)` found:** if the account is blocked
      (`is_active = false`) or unverified (`email_verified_at` is null),
      redirect `302` to `/sign-in?error=google_sign_in_failed` with no
      `session` cookie. Otherwise create a `user_sessions` row (rotating and
      revoking any existing valid `session` cookie to prevent session
      fixation), set the `session` cookie, and redirect `302` to `/`.
    - **Unlinked `(google, sub)` matching an existing `users.email`
      (case-insensitive):** do **not** auto-link; redirect `302` to
      `/sign-in?error=google_account_not_linked` with no `session` cookie so
      the UI asks the user to sign in first and link Google from settings.
    - **Unlinked `(google, sub)` with a new email:** create `users` (lowercase
      `email`, generated `US` code, copying Google `name` into `users.name`
      once when present) and `user_external_accounts` (`provider = 'google'`,
      `provider_user_id = sub`, `provider_metadata = { display_name }` capped
      at 100 characters or SQL `NULL`) in one transaction:
      - If Google `email_verified === true`: set `email_verified_at = now`,
        create one `user_sessions` row, set the `session` cookie, and redirect
        `302` to `/`. *(Writing the audit notification waits until
        `audit_entries` is implemented, matching Stage 2 `verify-email`.)*
      - If Google `email_verified === false`: leave `email_verified_at = null`,
        send the standard `verify_email` link, set no `session` cookie, and
        redirect `302` to `/sign-in?notice=verify_email_required`.
    - **Invalid, expired, cancelled callback or state mismatch:** clear
      `oauth_state` and redirect `302` to `/sign-in?error=google_sign_in_failed`
      with no `session` cookie.
- **Stage 4b — Link, list, and unlink Google in account settings (requires Stage 4a + Stage 6 CSRF):**
  - **`GET /api/me/external-accounts`** (`operationId: 'listMyExternalAccounts'`, `cookieAuth`)
    - Protected by the Stage 3 session guard (updates `last_seen_at = now`).
    - Returns `200 OK` with
      `{ "hasPassword": boolean, "externalAccounts": [{ "provider": "google", "displayName": string | null, "linkedAt": string }] }`
      sorted by `linkedAt ASC, provider ASC` (`displayName` nullable, `linkedAt`
      UTC ISO-8601). Account settings uses this to render `"Google · Lena K."`
      or `"Google"` and to know whether unlinking is allowed
      (`hasPassword === true`).
  - **`POST /api/me/external-accounts/google/start`** (`operationId: 'startGoogleAccountLink'`, `cookieAuth` + CSRF)
    - Issues `oauth_state` (`flow: 'link'`, bound to the caller's `userId`) and
      returns `200 OK` with `{ "authorizationUrl": "..." }`.
  - **`GET /api/auth/google/callback` (`flow: 'link'` branch):**
    - Requires the caller to remain signed in as the exact same `userId` stored
      in `oauth_state`. Verifies neither `(google, sub)` nor
      `(userId, 'google')` is already linked. On failure, clears `oauth_state`
      and redirects `302` to `/settings/account?google_link_error=<code>` (under
      `APP_BASE_URL`) using one of these exact codes:
      - `google_link_session_mismatch` — caller is no longer signed in as the
        `userId` stored in `oauth_state`.
      - `google_account_already_linked` — `(google, sub)` is already linked to
        another user or `(userId, 'google')` already exists.
      - `google_link_failed` — invalid, expired, or cancelled callback, or
        provider error.
    - Otherwise sets a 5-minute HMAC-signed `google_link_pending` cookie
      (`HttpOnly; SameSite=Lax; Path=/api/me/external-accounts/google; Max-Age=300`,
      `Secure` matching `SESSION_COOKIE_SECURE`) holding
      `{ userId, providerUserId, displayName }`, clears `oauth_state`, and
      redirects `302` to `/settings/account?google_link=confirm`.
  - **`POST /api/me/external-accounts/google/confirm`** (`operationId: 'confirmGoogleAccountLink'`, `cookieAuth` + CSRF)
    - Validates `google_link_pending` matches the caller's `userId`, inserts
      the `user_external_accounts` row, clears the pending cookie, and returns
      `200 OK` with `{ "provider": "google", "displayName": string | null, "linkedAt": string }`
      (`displayName` nullable, `linkedAt` UTC ISO-8601). Returns
      `400 Bad Request` if the pending cookie is missing, expired, or invalid,
      and `409 Conflict` if the Google account or user link already exists.
  - **`DELETE /api/me/external-accounts/google`** (`operationId: 'unlinkGoogleAccount'`, `cookieAuth` + CSRF)
    - Rejects with `400 Bad Request` if the caller has no `user_passwords` row
      (no other usable sign-in method remains). Returns `404 Not Found` if no
      Google link exists. Otherwise deletes the `user_external_accounts` row
      and returns `200 OK` with `{ "message": "Google account unlinked." }`.
  - Adding a password for Google-only users remains deferred to a later stage.

**Agreed example.** Lena already has a verified email-and-password account. If
she starts `GET /api/auth/google` with an unlinked Google identity sharing her
email, the callback creates no session and redirects to
`/sign-in?error=google_account_not_linked`. She signs in with her password,
calls `POST /api/me/external-accounts/google/start`, completes the Google
callback (redirecting to `/settings/account?google_link=confirm`), and confirms
via `POST /api/me/external-accounts/google/confirm`. Afterward she can sign in
with either her password or Google to reach the same account, and can unlink
Google because her password row remains usable.

#### Local Google OAuth setup

For manual browser testing against real Google OAuth (outside Jest):

- Configure an OAuth 2.0 Web application client in Google Cloud Console with:
  - **Authorized JavaScript origin:** `http://127.0.0.1:3000` (or the local
    frontend origin when React runs on a different port).
  - **Authorized redirect URI:** `http://127.0.0.1:3000/api/auth/google/callback`
    (matching `GOOGLE_REDIRECT_URI`).
  - **Scopes:** `openid email profile`.
- Generate `OAUTH_STATE_SECRET` locally with `openssl rand -hex 32`.
- Keep `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and
  `OAUTH_STATE_SECRET` in an untracked `.env` file (never commit real values).
- Automated Jest integration tests inject a fake `GoogleOAuthProvider` and
  require no Google Cloud credentials or external network access.

### Session management HTTP contract (Stages 5–8)

All four routes require `cookieAuth`. Mutating routes (`POST`, `DELETE`) also
enforce the CSRF guard below. Responses use JSON bodies (`200 OK`) so
[`openapi/openapi.json`](../../openapi/openapi.json) carries concrete
`application/json` examples per [docs/openapi.md](../openapi.md).

- **`GET /api/me/sessions`** (Stage 5, `operationId: 'listMySessions'`, `cookieAuth`)
  - Updates `last_seen_at = now` on the calling session through the Stage 3
    session guard.
  - Returns `200 OK` with
    `{ "sessions": [{ "id", "deviceLabel", "createdAt", "lastSeenAt", "isCurrent" }] }`
    for the caller's usable sessions only (`revoked_at` empty, before
    `expires_at`, within the 8-hour idle window), sorted by
    `lastSeenAt DESC, id DESC`. Mark the calling browser as `isCurrent: true`
    and all others as `false`. `id` is a decimal string; timestamps are UTC
    ISO-8601 strings.
- **`POST /api/auth/sign-out`** (Stage 6, `operationId: 'signOut'`, `cookieAuth` + CSRF)
  - Sets `revoked_at = now` on the caller's current `user_sessions` row, clears
    the `session` cookie with matching attributes
    (`HttpOnly; SameSite=Lax; Path=/; Max-Age=0` and the same `Secure` rule as
    sign-in), and returns `200 OK` with `{ "message": "Signed out." }`. Leaves
    all other browser sessions usable.
- **`DELETE /api/me/sessions/:id`** (Stage 7, `operationId: 'revokeMySession'`, `cookieAuth` + CSRF)
  - Validates `:id` is a positive decimal integer (`400 Bad Request` if
    malformed).
  - Verifies the target session row belongs to the caller and is currently
    usable (`revoked_at` empty, before `expires_at`, within the 8-hour idle
    window). Returns `404 Not Found` without modifying anything if the session
    does not exist, is already unusable, or belongs to another user.
  - Sets `revoked_at = now` on that row only. If the target is the caller's own
    current session, also clears the `session` cookie with matching attributes.
    Returns `200 OK` with `{ "message": "Session ended." }`.
- **`POST /api/me/sessions/sign-out-all`** (Stage 8, `operationId: 'signOutAllSessions'`, `cookieAuth` + CSRF)
  - Revokes all non-revoked `user_sessions` rows for the caller (including the
    current one), clears the `session` cookie with matching attributes, and
    returns `200 OK` with `{ "message": "Signed out of all devices." }`. Leaves
    other users' sessions unaffected.

#### CSRF guard contract (introduced in Stage 6)

Apply a reusable CSRF guard to all authenticated state-changing routes (`POST`,
`PUT`, `PATCH`, `DELETE`), starting with `POST /api/auth/sign-out`. Pre-session
routes (`POST /api/auth/register`, `POST /api/auth/verify-email`,
`POST /api/auth/sign-in`) are excluded.

- Configure allowed origins via comma-separated `ALLOWED_ORIGINS` (defaulting
  to the origin of `APP_BASE_URL`), documented in `.env.example`.
- Fail closed with `403 Forbidden`
  (`{ "statusCode": 403, "message": "Cross-site request blocked.", "error": "Forbidden" }`)
  unless **both** checks pass:
  1. If `Sec-Fetch-Site` is present, its value is `same-origin` — or `Origin`
     explicitly matches a configured `ALLOWED_ORIGINS` entry (supporting
     cross-port local development).
  2. `Origin` (or `Referer`'s origin when `Origin` is absent) is present and
     matches an entry in `ALLOWED_ORIGINS`.
- Requests missing all three headers (`Sec-Fetch-Site`, `Origin`, `Referer`)
  are rejected with `403 Forbidden`.

### Password recovery and password management HTTP contract

1. The user selects **Forgot password?** and enters their email address.
2. The application shows the same confirmation — including the configured
   **Password reset link lifetime** (default 15 minutes) — whether or not that
   address has an account. It sends the reset link only when the address
   belongs to an eligible account, and the email states the same expiry window.
3. The user opens the link and sets a new password.
4. The application ends the user's existing sessions and clears any active
   wrong-password backoff; other devices must sign in again.

- **`POST /api/auth/forgot-password`** (`operationId: 'requestPasswordReset'`, public, strict `{ email }`)
  - Normalizes `email` to lowercase. Always returns `200 OK` with
    `{ "message": "If an account exists for that email, a password reset link has been sent. It expires in <N> minutes." }`
    (substituting the configured **Password reset link lifetime**, e.g.
    `15 minutes`, to prevent account enumeration).
  - Sends a single-use `reset_password` token (invalidating prior unused
    `reset_password` tokens for that user, with the configured expiry stated in
    the email body) only when the account is active (`is_active = true`),
    verified (`email_verified_at` is set), and has a `user_passwords` row.
- **`POST /api/auth/reset-password`** (`operationId: 'resetPassword'`, public, strict `{ token, newPassword }`)
  - Validates `newPassword` (`8–128` characters, whitespace preserved verbatim).
  - In one database transaction: consumes the single-use `reset_password`
    token, updates `password_hash` and `password_changed_at`, resets
    `failed_attempts = 0` and `locked_until = null`, and revokes all
    `user_sessions` rows for that user. Clears any `session` cookie on the
    response.
  - Returns `200 OK` with
    `{ "message": "Password updated. You can now sign in.", "redirectTo": "/sign-in" }`.
    Returns `400 Bad Request` on invalid, expired, used, or wrong-purpose token.
- **`POST /api/me/password/change`** (`operationId: 'changeMyPassword'`, `cookieAuth` + CSRF, strict `{ currentPassword, newPassword }`)
  - Requires an existing `user_passwords` row (`400 Bad Request` for Google-only
    accounts) and verifies `currentPassword` (`400 Bad Request` on mismatch).
  - Updates `password_hash` and `password_changed_at`, resets `failed_attempts = 0`
    and `locked_until = null`, and revokes all **other** `user_sessions` rows
    for the caller while keeping the current browser signed in.
  - Returns `200 OK` with `{ "message": "Password updated." }`.
- **`POST /api/me/password/add/start`** (`operationId: 'startAddPassword'`, `cookieAuth` + CSRF)
  - Rejects with `409 Conflict` if the caller already has a `user_passwords`
    row. Otherwise invalidates prior unused `add_password` tokens, issues a
    single-use `add_password` token using the configured **Password reset link
    lifetime** (default 15 minutes), and emails it to `users.email` (stating
    the configured expiry in the email body).
  - Returns `200 OK` with
    `{ "message": "Check your email to confirm adding a password. The link expires in <N> minutes." }`.
- **`POST /api/me/password/add/confirm`** (`operationId: 'confirmAddPassword'`, `cookieAuth` + CSRF, strict `{ token, newPassword }`)
  - Consumes the single-use `add_password` token matching the caller's `userId`
    and `users.email`, inserts `user_passwords`, and returns `200 OK` with
    `{ "message": "Password added." }`.
  - Returns `400 Bad Request` if the token is invalid, expired, used, or
    mismatched; `409 Conflict` if a password already exists.

### Profile and email-change HTTP contract

- **`PATCH /api/me`** (`operationId: 'updateMyProfile'`, `cookieAuth` + CSRF, strict `{ name?, phone? }`)
  - Accepts optional `name` (nullable string, max 120 characters) and optional
    `phone` (nullable string, max 32 characters). Requires at least one field
    (`400 Bad Request` for an empty object).
  - Updates `users.name` / `users.phone` and `users.updated_at`, returning
    `200 OK` with the standard `GET /api/me` profile shape.
- **`POST /api/me/email-change`** (`operationId: 'requestEmailChange'`, `cookieAuth` + CSRF, strict `{ email }`)
  - Normalizes `email` to lowercase. Returns `400 Bad Request` if identical to
    the caller's current `users.email`, and `409 Conflict` if already owned by
    another account.
  - Invalidates prior unused `verify_email` tokens for the caller, creates a
    `verify_email` token using **Verification link lifetime** (default 1 hour)
    with the proposed address in `user_action_tokens.email`, emails the
    confirmation link to the proposed address, and leaves `users.email`
    unchanged until confirmed.
  - Confirmation reuses Stage 2's `POST /api/auth/verify-email` (which updates
    `users.email`, `email_verified_at`, and `updated_at` in one transaction),
    keeping the caller's existing browser sessions active.

### Admin user and session management HTTP contract (Stage 11)

Prerequisite: `user_roles` table and permission guard per the
[permissions standard](permissions-standard.md). Every admin route requires
`cookieAuth`, the listed permission code (granted to `administrator` only
initially; `403 Forbidden` if missing), and the Stage 6 CSRF guard on `POST`
and `DELETE` routes. Non-numeric `:id` or `:sessionId` returns
`400 Bad Request`; unknown user or session returns `404 Not Found`. Audit log
entries wait until `audit_entries` is implemented.

- **`GET /api/admin/users`** (`operationId: 'listUsers'`, `cookieAuth`, `users.read`)
- **`GET /api/admin/users/:id`** (`operationId: 'getUserById'`, `cookieAuth`, `users.read`)
- **`POST /api/admin/users/:id/block`** (`operationId: 'blockUser'`, `cookieAuth` + CSRF, `users.update`)
  - Forbids blocking the caller's own account (`400 Bad Request`).
  - Sets `is_active = false` and revokes all active `user_sessions` rows for
    that user in **one database transaction**.
- **`POST /api/admin/users/:id/unblock`** (`operationId: 'unblockUser'`, `cookieAuth` + CSRF, `users.update`)
  - Sets `is_active = true` only; previously revoked sessions stay revoked.
- **`GET /api/admin/users/:id/sessions`** (`operationId: 'listUserSessions'`, `cookieAuth`, `user_sessions.read`)
  - Lists the target user's currently usable browser sessions.
- **`DELETE /api/admin/users/:id/sessions/:sessionId`** (`operationId: 'revokeUserSession'`, `cookieAuth` + CSRF, `user_sessions.revoke`)
  - Revokes one usable session belonging to `:id` (`404 Not Found` if missing,
    already unusable, or owned by a different user).
- **`POST /api/admin/users/:id/sessions/sign-out-all`** (`operationId: 'revokeAllUserSessions'`, `cookieAuth` + CSRF, `user_sessions.revoke`)
  - Revokes all active sessions belonging to `:id`.

**Agreed example.** An administrator with `users.update` calls
`POST /api/admin/users/42/block` while Lena has two active browser sessions.
In one transaction the server sets `is_active = false` and revokes both
sessions so neither cookie works. Calling `POST /api/admin/users/42/unblock`
restores `is_active = true`, but Lena must sign in again. If the administrator
calls `block` with their own user ID, the server rejects it with
`400 Bad Request`.

## Permissions

Follow the [permissions standard](permissions-standard.md). Every signed-in user
automatically has the `authenticated` base role, including users with business
roles. It grants only these actions on the user's own account:

- View and update their own name and email.
- Change their own password when they have a password sign-in method.
- View their own usable sessions and end any of them.
- Add a password and link or unlink Google for their own account, subject to
  the sign-in rules above.

Only an administrator can block or unblock an account, and can view or end
another user's sessions. Other roles cannot. The initial admin permission codes
(granted to `administrator` only) are:

- `users.read` — list and view user accounts (`GET /api/admin/users`,
  `GET /api/admin/users/:id`).
- `users.update` — block and unblock accounts
  (`POST /api/admin/users/:id/block`, `POST /api/admin/users/:id/unblock`;
  self-block forbidden).
- `user_sessions.read` — view another user's usable sessions
  (`GET /api/admin/users/:id/sessions`).
- `user_sessions.revoke` — end one or all of another user's sessions
  (`DELETE /api/admin/users/:id/sessions/:sessionId`,
  `POST /api/admin/users/:id/sessions/sign-out-all`).

The server enforces that own-account actions apply only to the signed-in user's
own account. The `authenticated` role grants no access to other users or
business data, including products, files, documents and financial information.
Registration does not automatically grant a business role. An administrator can
assign one or more additional roles; their permissions combine with the base
role. A user without a business role can sign in and manage their own account
only.

For example, a newly registered user cannot list products or access another
user's account. After receiving the manager role, they gain its business
permissions while retaining their own-account access. The mechanism for
granting the automatic `authenticated` base role remains to be designed.

## Proposed MCP session lookup

For the [first MCP exercise](../mcp-server.md#first-exercise-accounts-and-sessions), a signed-in user can ask “Where am I signed in?” The proposed read-only tool `list_my_sessions` accepts `{}`. The API identifies the caller from their authorization and applies the existing permission to view their own usable browser sessions. Reject unexpected arguments, including a user ID.

Return a `sessions` list with the device label and last-seen time of each usable browser session. An authorized caller with no usable browser sessions receives an empty list. Missing, expired or revoked MCP access requires authorization. An unavailable API returns an error. Omit credentials and session secrets from every result.

**Proposed API and tool fields.** The agreed HTTP route `GET /api/me/sessions`
takes no user ID and returns camelCase items (`id`, `deviceLabel`, `createdAt`,
`lastSeenAt`, `isCurrent`) with UTC ISO-8601 timestamps (see
[Session management HTTP contract](#session-management-http-contract-stages-58)).
The proposed MCP tool `list_my_sessions` projects each item down to the two
fields in this example:

```json
{"sessions":[{"device_label":"Chrome on Windows","last_seen_at":"2026-12-20T07:00:00Z"}]}
```

Return `{"sessions":[]}` only after successful authorization and lookup.
Report an authorization error for missing, expired or revoked access, and
a service error when the API cannot complete the lookup.

**Proposed sign-out behavior.** Signing out of one browser ends that browser session. The user's other browsers and separately authorized MCP client keep working. Revoking MCP access ends that client's access. For example, after Lena signs out of Firefox, her authorized assistant can still list her Chrome session. This proposal covers ordinary sign-out only.

## Postponed

Passkeys are a later sign-in method. The first version stays email and password,
and Google, with no second factor. A passkey stores a public key for the user.
The private key stays on that person's phone or computer and is unlocked there
with a fingerprint, face, or device PIN. Sign-in asks the device to sign a
challenge for this site's address, the server checks the signature, and success
creates the same `user_sessions` row. The person adds a passkey from account
settings while already signed in. The 15-minute email reset remains a way back
in when every device that holds a passkey is lost. A shared warehouse terminal
keeps using a password or Google. The table shape and the registration details
remain open until that later version.

## Account retention

Keep blocked accounts so past business actions still identify the person who
performed them. Account deletion is postponed. See the
[audit log PRD](audit-log-prd.md) for the account events recorded in the first version.

## Staged NestJS implementation plan

Stages 1–2 (`POST /api/auth/register`, `POST /api/auth/verify-email`) and the
bootable NestJS + PostgreSQL 17 + Prisma + Mailpit + injected `CLOCK` test
harness are merged on `main`. Stage 3 (#56) adds password sign-in and browser
sessions; Stages 3a, 4a–4b, and 5–8 (#60) build on #56. PRs #11 and #12 are
withdrawn and supply no approved contract.

Likely files (proposed): registration and session controllers, services and a session guard under `src/auth/`, user status service under `src/users/`, database migrations for accounts, credentials, verification links and sessions, and API tests under `test/`. Controllers handle requests and cookies. Services own the rules. The guard checks the account and session for each protected request.

| Stage and behavior | First test to write | Expected initial failure | Result that makes it pass |
| --- | --- | --- | --- |
| 1. Register with email and password | Register Lena through the API with those two fields. | Registration is missing or requires a name. | One unverified account, a stored password hash, a verification email and no session. |
| 2. Confirm email | Complete confirmation in a second browser and try an account request there. | Confirmation is missing or silently signs Lena in. | Email verified, link consumed once, sign-in page destination and confirmation message supplied, both browsers still signed out. |
| 3. Sign in with a password | Sign in as verified, active Lena and request her profile using the returned cookie. | No session is issued or recognized. | Profile access works and one server-side row stores only the hash of the browser secret. Follow with wrong-password, unverified and blocked cases: no session. |
| 3a. Slow repeated password guesses | Enter six wrong passwords across two browsers (tracked in PostgreSQL on `user_passwords`). Try the correct password before and at the 30-second deadline. | The service accepts the password during the wait or fails to reset the count on success. | No new session before the deadline. At the deadline Lena can sign in and the count resets. Follow with a seventh wrong password after the first wait and verify a one-minute wait, then doubling delays capped at 15 minutes. Verify existing sessions and recovery still work. Check the same failure message for a wrong password, an active wait and an unknown email. Check that the test inbox receives no failure alert. |
| 4a. Sign in and register with Google | Complete Google OAuth sign-in and registration via the test `GoogleOAuthProvider` (linked identity, unlinked email match, new verified email, and new unverified email). | Google callback routes or `user_external_accounts` are missing. | Linked identity creates/rotates the shared browser session; unlinked email match rejects without auto-linking; new verified Google email creates user + link + session (audit deferred until `audit_entries` exists); unverified Google email sends `verify_email` and stays signed out. |
| 4b. Link, list, and unlink Google in account settings | From a signed-in password account, list linked methods, start/complete/confirm Google linking (after Stage 6 CSRF), sign in with both methods, then test unlink with and without a password. | Linked-account listing, linking/unlinking routes, or the last-method guard are missing. | `GET /api/me/external-accounts` reports `hasPassword` and linked providers; confirmation persists `user_external_accounts` only for the same signed-in user; unlinking succeeds when a password exists and returns `400` for a Google-only account. |
| 5. List independent sessions | Sign in from two browsers and list sessions from the phone, with another user also signed in. | Listing is missing, mixes users or cannot identify the caller’s browser. | Both of Lena’s browsers work. Only her usable entries appear with label, start, last use and the correct current marker. |
| 6. Sign out here (and CSRF guard) | Sign out on the laptop with valid origin headers, then request the profile with its original cookie and with the phone cookie; also verify cross-site and headerless mutating requests fail with `403`. | Laptop access persists, both requests fail, or CSRF protection is missing. | Laptop cookie is cleared and rejected by the server. Phone still works. Invalid/missing CSRF headers return `403 Forbidden`. |
| 7. End a selected session | Give two browsers the same device label. From one, end the other by its session identifier, then list and try both sessions. | Targeted revocation is missing. | Only the calling browser remains usable and listed. Follow with an attempt against another user’s session and verify it stays usable. |
| 8. Sign out everywhere | From the phone sign out of all devices, then retry both cookies. | Only the caller’s current session ends. | Both cookies fail, the phone cookie is cleared and another user stays signed in. |
| 9. Expire idle sessions | Record laptop actions at 10:00 and 10:02 AM. Check expiry against 6:02 PM while the phone remains active. Simulate an automatic laptop refresh during the idle window. | The laptop expires early or survives the idle deadline. | Last use is 10:02 AM and the idle deadline is 6:02 PM. At that time the laptop requires sign-in, its entry disappears and the phone still works. Also check activity before the deadline extends only that browser’s idle window. |
| 10. Enforce the maximum lifetime | Keep using a session from 8 AM until 11 PM. | Activity extends it past the absolute limit. | It works just before 11 PM and requires sign-in at 11 PM. |
| 11. Block and unblock | Block Lena with two active sessions, retry both, then unblock and retry again. | Old sessions survive or become usable after unblocking. | Blocking revokes both in the same transaction and prevents new sign-ins. After unblocking only fresh sign-in works. |

For each stage, run the first test and confirm it fails for the stated reason, implement the smallest passing change, then run the affected suite. Verify migrations on PostgreSQL, including concurrent login and block, followed by lint, type checks and the full suite. Check cookie attributes and protection for requests that change data through the real HTTP entry point. Check the confirmation message, redirect, Show password control and current-session label when the browser interface is connected.

**Open questions before their affected stages**

- The Stage 3 (`POST /api/auth/sign-in`, `GET /api/me`), Stage 3a
  (wrong-password backoff on `user_passwords` with fixed default limit `6`),
  Stages 4a–4b (`GET /api/auth/google`, `GET /api/auth/google/callback`,
  `GET /api/me/external-accounts`,
  `POST /api/me/external-accounts/google/start`,
  `POST /api/me/external-accounts/google/confirm`,
  `DELETE /api/me/external-accounts/google`), Stages 5–8
  (`GET /api/me/sessions`, `POST /api/auth/sign-out`,
  `DELETE /api/me/sessions/:id`, `POST /api/me/sessions/sign-out-all`, plus
  the CSRF guard), password recovery and password management (with
  **Password reset link lifetime** in application settings, default 15 minutes),
  profile and email-change routes, session retention cleanup, and Stage 11
  admin contracts/permissions are agreed above. PR #10’s MCP tool field
  projection and ordinary sign-out proposal remain proposals. The all-devices
  decision covers browser sessions.
- Decide where a user can add a display name later. In the later global settings feature, decide how a changed idle limit affects existing sessions.

**Faethon comparison.** Its [login and logout routes](https://github.com/EgorArutiunean/faethon-system/blob/main/backend/app/api/routes/auth.py) issue an access token after a password check and invalidate all tokens on ordinary logout. Its [login tests](https://github.com/EgorArutiunean/faethon-system/blob/main/backend/tests/test_auth_permissions.py) cover successful login and temporary lockout. Modern adds email confirmation and tracks browsers separately so ordinary logout ends only one session.
