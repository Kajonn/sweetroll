-- Sweetroll schema baseline. Before the first release tag this file is
-- edited in place and databases are recreated; there are no migrations.

CREATE TABLE schema_info (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  baseline text NOT NULL,
  initialized_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO schema_info (baseline) VALUES ('next-v0');

-- Command receipts: the stored result of every successful command, so a retry
-- with the same idempotency key returns the same answer instead of running
-- again. Keys are per user; the input hash includes the command kind.
-- Foreign keys to users are added with the users table.
CREATE TABLE command_receipts (
  user_id         uuid NOT NULL,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 200),
  command_kind    text NOT NULL,
  input_hash      text NOT NULL CHECK (input_hash ~ '^[0-9a-f]{64}$'),
  result          jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  PRIMARY KEY (user_id, idempotency_key)
);
CREATE INDEX command_receipts_expiry_idx ON command_receipts (expires_at);

-- Audit log: who changed what. The scope is kept as plain values, not
-- cascading keys, so deleting a character or system keeps its history.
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
  actor_id          uuid NOT NULL,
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
  owner_id    uuid NOT NULL,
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
