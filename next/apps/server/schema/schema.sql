-- Sweetroll schema baseline. Before the first release tag this file is
-- edited in place and databases are recreated; there are no migrations.

CREATE TABLE schema_info (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  baseline text NOT NULL,
  initialized_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO schema_info (baseline) VALUES ('next-v0');

-- Identity. A user signs in through an external identity; a browser holds a
-- session cookie, and scripts use personal access tokens. Only token hashes
-- are stored. Users are never deleted, only marked, so history keeps its actor.
CREATE TABLE users (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text CHECK (char_length(display_name) BETWEEN 1 AND 80),
  locale       text NOT NULL DEFAULT 'en',
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  -- Validated by the application; missing keys take their defaults on read.
  preferences  jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(preferences) = 'object'),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE external_identities (
  provider   text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 40),
  subject    text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 255),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX external_identities_user_idx ON external_identities (user_id);

CREATE TABLE sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE personal_access_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  label      text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  scopes     text[] NOT NULL CHECK (
    cardinality(scopes) BETWEEN 1 AND 6
    AND scopes <@ ARRAY['systems:read', 'systems:write', 'characters:read', 'characters:write',
                        'campaigns:read', 'campaigns:write']
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX personal_access_tokens_user_idx ON personal_access_tokens (user_id, created_at DESC);

-- Command receipts: the stored result of every successful command, so a retry
-- with the same idempotency key returns the same answer instead of running
-- again. Keys are per user; the input hash includes the command kind.
CREATE TABLE command_receipts (
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 200),
  command_kind    text NOT NULL,
  input_hash      text NOT NULL CHECK (input_hash ~ '^[0-9a-f]{64}$'),
  result          jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  PRIMARY KEY (user_id, idempotency_key)
);
CREATE INDEX command_receipts_expiry_idx ON command_receipts (expires_at);

-- Audit log: who changed what. The user and scope are kept as plain values,
-- not keys, so deleting a character or system keeps its history.
CREATE TABLE audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  user_id     uuid NOT NULL,
  via         text NOT NULL CHECK (via IN ('session', 'token')),
  scope_type  text NOT NULL CHECK (scope_type ~ '^[a-z_]{1,40}$'),
  scope_id    uuid NOT NULL,
  kind        text NOT NULL CHECK (kind ~ '^[a-z_.]{1,80}$'),
  details     jsonb NOT NULL DEFAULT '{}',
  request_id  text NOT NULL
);
CREATE INDEX audit_log_scope_idx ON audit_log (scope_type, scope_id, occurred_at DESC, id DESC);

-- Activity: what people at the table see happen. A row belongs to a
-- campaign, a character, or both, and states its audience.
CREATE TABLE activity (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at       timestamptz NOT NULL DEFAULT now(),
  actor_id          uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  campaign_id       uuid,
  character_id      uuid,
  kind              text NOT NULL CHECK (kind ~ '^[a-z_.]{1,80}$'),
  audience          text NOT NULL CHECK (audience IN ('gm', 'players', 'selected', 'owner')),
  audience_user_ids uuid[] NOT NULL DEFAULT '{}',
  payload           jsonb NOT NULL DEFAULT '{}',
  request_id        text NOT NULL,
  CHECK (campaign_id IS NOT NULL OR character_id IS NOT NULL),
  CHECK ((audience = 'selected') = (cardinality(audience_user_ids) > 0))
);
CREATE INDEX activity_campaign_page_idx ON activity (campaign_id, occurred_at DESC, id DESC)
  WHERE campaign_id IS NOT NULL;
CREATE INDEX activity_character_page_idx ON activity (character_id, occurred_at DESC, id DESC)
  WHERE character_id IS NOT NULL;

-- Assets: every uploaded image. A holder (a character portrait, an item, a
-- scene background) points at an asset through one named slot. An asset with
-- no references is released and removed by the sweep after a grace period.
CREATE TABLE assets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  media_type  text NOT NULL CHECK (media_type IN ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes  integer NOT NULL CHECK (size_bytes > 0),
  width       integer NOT NULL CHECK (width > 0),
  height      integer NOT NULL CHECK (height > 0),
  sha256      text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assets_owner_idx ON assets (owner_id);

CREATE TABLE asset_refs (
  holder_type text NOT NULL CHECK (holder_type ~ '^[a-z_]{1,40}$'),
  holder_id   uuid NOT NULL,
  slot        text NOT NULL CHECK (char_length(slot) BETWEEN 1 AND 100),
  asset_id    uuid NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (holder_type, holder_id, slot)
);
CREATE INDEX asset_refs_asset_idx ON asset_refs (asset_id);

-- Write budgets per user and minute, shared by every server process. Reads
-- are limited in each process instead and never write here.
CREATE TABLE rate_limits (
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket    text NOT NULL CHECK (bucket IN ('write', 'validate', 'publish', 'upload')),
  window_at timestamptz NOT NULL,
  hits      integer NOT NULL CHECK (hits > 0),
  PRIMARY KEY (user_id, bucket)
);
