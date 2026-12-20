BEGIN;
SELECT pg_advisory_xact_lock(8301453);
SELECT NOT EXISTS (SELECT FROM schema_versions WHERE version = 2) AS apply \gset
\if :apply
ALTER TABLE auth_settings
  ADD session_seconds integer NOT NULL DEFAULT 43200 CHECK (session_seconds > 0),
  ADD idle_seconds integer NOT NULL DEFAULT 28800 CHECK (idle_seconds > 0),
  ADD retention_days integer NOT NULL DEFAULT 30 CHECK (retention_days > 0);
CREATE TABLE user_sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users,
  token_hash text NOT NULL UNIQUE,
  device_label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX ON user_sessions (user_id);
CREATE VIEW usable_sessions AS
  SELECT s.* FROM user_sessions s JOIN users u ON u.id=s.user_id CROSS JOIN auth_settings a
  WHERE u.is_active AND u.email_verified_at IS NOT NULL AND s.revoked_at IS NULL
    AND s.expires_at > now() AND s.last_seen_at + make_interval(secs=>a.idle_seconds) > now();
CREATE FUNCTION revoke_on_block() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE user_sessions SET revoked_at=now() WHERE user_id=NEW.id AND revoked_at IS NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER block_sessions AFTER UPDATE OF is_active ON users
  FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION revoke_on_block();
INSERT INTO schema_versions VALUES (2);
\endif
COMMIT;
