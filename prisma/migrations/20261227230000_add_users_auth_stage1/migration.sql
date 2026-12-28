-- Stage 1 of Users PRD: accounts, password credentials, emailed action tokens,
-- and the dedicated sequence for US000001+ entity codes.

CREATE SEQUENCE entity_code_us_seq
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

CREATE TABLE users (
  id                BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code              TEXT        NOT NULL UNIQUE,
  name              TEXT,
  email             TEXT        NOT NULL UNIQUE CHECK (email = lower(email)),
  email_verified_at TIMESTAMPTZ,
  phone             TEXT,
  is_active         BOOLEAN     NOT NULL DEFAULT true,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_passwords (
  user_id             BIGINT      PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash       TEXT        NOT NULL,
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_action_tokens (
  id         BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT        NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  email      TEXT        NOT NULL CHECK (email = lower(email)),
  token_hash TEXT        NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ
);

-- Index the foreign key for fast joins/cascades and optimize active-token lookup
-- when invalidating previous unused links for the same email and purpose.
CREATE INDEX user_action_tokens_user_id_idx
  ON user_action_tokens (user_id);

CREATE INDEX user_action_tokens_active_email_purpose_idx
  ON user_action_tokens (email, purpose)
  WHERE used_at IS NULL;
