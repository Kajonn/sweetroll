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

-- Assets: every uploaded image. A holder (a character portrait, an item, a
-- scene background) points at an asset through one named slot. An asset with
-- no references is released and removed by the sweep after a grace period.
CREATE TABLE assets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  media_type  text NOT NULL CHECK (media_type IN ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes  integer NOT NULL CHECK (size_bytes > 0),
  -- The WebP thumbnail is stored next to the image and counts towards the quota too.
  thumbnail_bytes integer NOT NULL CHECK (thumbnail_bytes > 0),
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

-- Systems: the rules a creator writes. An extension is a row of its own kind
-- that adds templates to exactly one base system. A starter template has no
-- owner; anyone may clone it.
CREATE TABLE systems (
  id             uuid PRIMARY KEY,
  kind           text NOT NULL CHECK (kind IN ('system', 'extension')),
  base_system_id uuid REFERENCES systems(id) ON DELETE RESTRICT,
  owner_id       uuid REFERENCES users(id) ON DELETE RESTRICT,
  name           text NOT NULL CHECK (char_length(name) >= 1),
  access         text NOT NULL DEFAULT 'private' CHECK (access IN ('private', 'link', 'public')),
  lifecycle      text NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active', 'archived')),
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL,
  CHECK ((kind = 'extension') = (base_system_id IS NOT NULL))
);
CREATE INDEX systems_owner_page_idx ON systems (owner_id, created_at DESC, id DESC) WHERE kind = 'system';
CREATE INDEX systems_extensions_page_idx ON systems (base_system_id, created_at DESC, id DESC)
  WHERE kind = 'extension';

-- A published version: an immutable package. Only its lifecycle changes; the
-- package leaves with its system and in no other way.
CREATE TABLE system_versions (
  id               uuid PRIMARY KEY,
  system_id        uuid NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  semantic_version text NOT NULL,
  checksum         text NOT NULL UNIQUE,
  package          jsonb NOT NULL CHECK (jsonb_typeof(package) = 'object'),
  release_notes    text NOT NULL DEFAULT '',
  -- What the comparison with the previous version found.
  compatibility    jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(compatibility) = 'array'),
  lifecycle        text NOT NULL DEFAULT 'published' CHECK (lifecycle IN ('published', 'deprecated')),
  -- For an extension: the version of its base system that it was compiled against.
  base_version_id  uuid REFERENCES system_versions(id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL,
  UNIQUE (system_id, semantic_version)
);
CREATE INDEX system_versions_page_idx ON system_versions (system_id, created_at DESC, id DESC);
CREATE INDEX system_versions_base_idx ON system_versions (base_version_id) WHERE base_version_id IS NOT NULL;

CREATE FUNCTION protect_system_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Deleting a system removes its row first and then its versions.
    IF EXISTS (SELECT 1 FROM systems WHERE id = OLD.system_id) THEN
      RAISE EXCEPTION 'a published version cannot be deleted' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF to_jsonb(NEW) - 'lifecycle' IS DISTINCT FROM to_jsonb(OLD) - 'lifecycle' THEN
    RAISE EXCEPTION 'a published version cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER system_versions_protected BEFORE UPDATE OR DELETE ON system_versions
  FOR EACH ROW EXECUTE FUNCTION protect_system_version();

-- The one draft of a system or extension. It may hold wrong formulas, but
-- never a document of the wrong shape.
CREATE TABLE system_drafts (
  system_id       uuid PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
  revision        integer NOT NULL CHECK (revision >= 1),
  document        jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  source_checksum text NOT NULL,
  -- For an extension: the version of its base system that it is checked against.
  base_version_id uuid REFERENCES system_versions(id) ON DELETE RESTRICT,
  updated_at      timestamptz NOT NULL
);
CREATE INDEX system_drafts_base_idx ON system_drafts (base_version_id) WHERE base_version_id IS NOT NULL;

-- Characters. `state` is the stored character document of the rules package.
-- The rules are a system version with extension versions; the ones before the
-- last change are kept, so that the change can be taken back. `art` names the
-- portrait and the pictures that entries have instead of their template's.
CREATE TABLE characters (
  id                   uuid PRIMARY KEY,
  owner_id             uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name                 text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  system_version_id    uuid NOT NULL REFERENCES system_versions(id) ON DELETE RESTRICT,
  extensions           jsonb NOT NULL CHECK (jsonb_typeof(extensions) = 'array'),
  previous_composition jsonb CHECK (jsonb_typeof(previous_composition) = 'object'),
  entity_id            text NOT NULL,
  state                jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  art                  jsonb NOT NULL CHECK (jsonb_typeof(art) = 'object'),
  revision             integer NOT NULL CHECK (revision >= 1),
  lifecycle            text NOT NULL CHECK (lifecycle IN ('active', 'archived')),
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL
);
CREATE INDEX characters_owner_page_idx ON characters (owner_id, updated_at DESC, id DESC);

-- Every version that a character's rules name, now or before the last change.
-- The rows keep those versions, and with them their systems, from deletion.
CREATE TABLE character_versions (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  version_id   uuid NOT NULL REFERENCES system_versions(id) ON DELETE RESTRICT,
  PRIMARY KEY (character_id, version_id)
);
CREATE INDEX character_versions_version_idx ON character_versions (version_id);

-- Rolls: the result of an action, a push or a card draw. A roll never changes.
-- A pushed roll is the parent of the next one, once.
CREATE TABLE rolls (
  id           uuid PRIMARY KEY,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  actor_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  audience     text NOT NULL CHECK (audience IN ('owner_only', 'gm_only', 'campaign')),
  parent_id    uuid UNIQUE REFERENCES rolls(id) ON DELETE CASCADE,
  total        double precision NOT NULL,
  result       jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  -- What a push needs of the rules the roll was made with; null when its action allows none.
  push_context jsonb CHECK (jsonb_typeof(push_context) = 'object'),
  created_at   timestamptz NOT NULL
);
CREATE INDEX rolls_character_idx ON rolls (character_id, created_at DESC, id DESC);

-- The cards left in a character's decks, in the order they are drawn. A deck
-- without a row is full and not yet shuffled.
CREATE TABLE deck_states (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  deck_id      text NOT NULL,
  shuffle_id   uuid NOT NULL,
  remaining    jsonb NOT NULL CHECK (jsonb_typeof(remaining) = 'array'),
  PRIMARY KEY (character_id, deck_id)
);

-- Activity: what people at the table see happen. A row belongs to a
-- campaign, a character, or both, and states its audience. The time is taken
-- when the row is written, which is under the lock of what changed.
CREATE TABLE activity (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id           uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  campaign_id        uuid,
  character_id       uuid,
  character_revision integer CHECK (character_revision >= 1),
  roll_id            uuid REFERENCES rolls(id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind ~ '^[a-z_.]{1,80}$'),
  audience           text NOT NULL CHECK (audience IN ('gm', 'players', 'selected', 'owner')),
  audience_user_ids  uuid[] NOT NULL DEFAULT '{}',
  payload            jsonb NOT NULL DEFAULT '{}',
  request_id         text NOT NULL,
  CHECK (campaign_id IS NOT NULL OR character_id IS NOT NULL),
  CHECK (character_id IS NOT NULL OR (character_revision IS NULL AND roll_id IS NULL)),
  CHECK ((audience = 'selected') = (cardinality(audience_user_ids) > 0))
);
CREATE INDEX activity_campaign_page_idx ON activity (campaign_id, occurred_at DESC, id DESC)
  WHERE campaign_id IS NOT NULL;
CREATE INDEX activity_character_page_idx ON activity (character_id, occurred_at DESC, id DESC)
  WHERE character_id IS NOT NULL;
CREATE INDEX activity_roll_idx ON activity (roll_id) WHERE roll_id IS NOT NULL;

-- Write budgets per user and minute, shared by every server process. Reads
-- are limited in each process instead and never write here.
CREATE TABLE rate_limits (
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket    text NOT NULL CHECK (bucket IN ('write', 'validate', 'publish', 'upload')),
  window_at timestamptz NOT NULL,
  hits      integer NOT NULL CHECK (hits > 0),
  PRIMARY KEY (user_id, bucket)
);
