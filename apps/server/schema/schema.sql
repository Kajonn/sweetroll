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

-- Campaigns. A campaign is played with one set of rules, which all of its
-- characters share; the set before the last change is kept, so that the change
-- can be taken back. `access_revision` rises with every change of who may do
-- what, `revision` with every change.
CREATE TABLE campaigns (
  id                   uuid PRIMARY KEY,
  title                text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description          text NOT NULL CHECK (char_length(description) <= 10000),
  system_version_id    uuid NOT NULL REFERENCES system_versions(id) ON DELETE RESTRICT,
  extensions           jsonb NOT NULL CHECK (jsonb_typeof(extensions) = 'array'),
  previous_composition jsonb CHECK (jsonb_typeof(previous_composition) = 'object'),
  status               text NOT NULL CHECK (status IN ('active', 'archived')),
  revision             integer NOT NULL CHECK (revision >= 1),
  access_revision      integer NOT NULL CHECK (access_revision BETWEEN 1 AND revision),
  archived_at          timestamptz,
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL,
  CHECK ((status = 'archived') = (archived_at IS NOT NULL))
);

-- Every version that a campaign's rules name, now or before the last change.
-- The rows keep those versions, and with them their systems, from deletion.
CREATE TABLE campaign_versions (
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  version_id  uuid NOT NULL REFERENCES system_versions(id) ON DELETE RESTRICT,
  PRIMARY KEY (campaign_id, version_id)
);
CREATE INDEX campaign_versions_version_idx ON campaign_versions (version_id);

-- Who is and was in a campaign. The generation rises when a person leaves, so
-- that what belonged to one membership does not come back with the next.
CREATE TABLE campaign_members (
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role        text NOT NULL CHECK (role IN ('owner', 'co_gm', 'player')),
  status      text NOT NULL CHECK (status IN ('active', 'removed')),
  generation  integer NOT NULL CHECK (generation >= 1),
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (campaign_id, user_id),
  CHECK (role <> 'owner' OR status = 'active')
);
CREATE UNIQUE INDEX campaign_members_owner_idx ON campaign_members (campaign_id) WHERE role = 'owner';
CREATE INDEX campaign_members_user_idx ON campaign_members (user_id) WHERE status = 'active';

-- Invitations. Only a hash of the token is stored.
CREATE TABLE campaign_invitations (
  id            uuid PRIMARY KEY,
  campaign_id   uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  intended_role text NOT NULL CHECK (intended_role IN ('player', 'co_gm')),
  token_hash    text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  status        text NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  revision      integer NOT NULL CHECK (revision >= 1),
  issued_by     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL
);
CREATE INDEX campaign_invitations_page_idx ON campaign_invitations (campaign_id, created_at DESC, id DESC);

-- Characters. `state` is the stored character document of the rules package.
-- The rules are a system version with extension versions; the ones before the
-- last change are kept, so that the change can be taken back. `art` names the
-- portrait and the pictures that entries have instead of their template's.
-- A character belongs to a person or to a campaign. One that a person brought
-- into a campaign goes back to them when they leave.
CREATE TABLE characters (
  id                   uuid PRIMARY KEY,
  owner_id             uuid REFERENCES users(id) ON DELETE RESTRICT,
  campaign_id          uuid REFERENCES campaigns(id) ON DELETE RESTRICT,
  return_owner_id      uuid REFERENCES users(id) ON DELETE RESTRICT,
  -- Rises every time the character goes into a campaign or out of one.
  placement_generation integer NOT NULL CHECK (placement_generation >= 0),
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
  updated_at           timestamptz NOT NULL,
  CHECK ((owner_id IS NULL) <> (campaign_id IS NULL)),
  CHECK (return_owner_id IS NULL OR campaign_id IS NOT NULL)
);
CREATE INDEX characters_owner_page_idx ON characters (owner_id, updated_at DESC, id DESC)
  WHERE owner_id IS NOT NULL;
CREATE INDEX characters_campaign_idx ON characters (campaign_id, updated_at DESC, id DESC)
  WHERE campaign_id IS NOT NULL;

-- Every version that a character's rules name, now or before the last change.
-- The rows keep those versions, and with them their systems, from deletion.
CREATE TABLE character_versions (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  version_id   uuid NOT NULL REFERENCES system_versions(id) ON DELETE RESTRICT,
  PRIMARY KEY (character_id, version_id)
);
CREATE INDEX character_versions_version_idx ON character_versions (version_id);

-- The members who play a character of a campaign, and those it is offered to.
-- Both go with the membership and when the character leaves.
CREATE TABLE character_controllers (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (character_id, user_id)
);
CREATE INDEX character_controllers_user_idx ON character_controllers (user_id);

CREATE TABLE character_designations (
  character_id  uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  designated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (character_id, user_id)
);
CREATE INDEX character_designations_user_idx ON character_designations (user_id);

-- Notes of a campaign. A selected reader is named in `campaign_note_readers`,
-- and no longer once they leave.
CREATE TABLE campaign_notes (
  id              uuid PRIMARY KEY,
  campaign_id     uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  creator_id      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  audience        text NOT NULL CHECK (audience IN ('gm_only', 'all_players', 'selected_players', 'owner_only')),
  title           text NOT NULL CHECK (char_length(title) <= 200),
  body            text NOT NULL CHECK (char_length(body) <= 100000),
  tags            text[] NOT NULL CHECK (cardinality(tags) <= 20),
  revision        integer NOT NULL CHECK (revision >= 1),
  access_revision integer NOT NULL CHECK (access_revision BETWEEN 1 AND revision),
  deleted_at      timestamptz,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL
);
CREATE INDEX campaign_notes_page_idx ON campaign_notes (campaign_id, created_at DESC, id DESC);

CREATE TABLE campaign_note_readers (
  note_id uuid NOT NULL REFERENCES campaign_notes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (note_id, user_id)
);
CREATE INDEX campaign_note_readers_user_idx ON campaign_note_readers (user_id);

-- Templates that GMs add to a campaign. Only the content as it is now is kept;
-- a placed copy carries its own.
CREATE TABLE campaign_templates (
  id               uuid PRIMARY KEY,
  campaign_id      uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  creator_id       uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind             text NOT NULL CHECK (kind IN ('item', 'spell', 'talent', 'effect')),
  audience         text NOT NULL CHECK (audience IN ('all_players', 'gm_only', 'selected_players')),
  content          jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  image            jsonb CHECK (jsonb_typeof(image) = 'object'),
  status           text NOT NULL CHECK (status IN ('active', 'archived')),
  revision         integer NOT NULL CHECK (revision >= 1),
  content_revision integer NOT NULL CHECK (content_revision BETWEEN 1 AND revision),
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL
);
CREATE INDEX campaign_templates_page_idx ON campaign_templates (campaign_id, id);

CREATE TABLE campaign_template_readers (
  template_id uuid NOT NULL REFERENCES campaign_templates(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (template_id, user_id)
);
CREATE INDEX campaign_template_readers_user_idx ON campaign_template_readers (user_id);

-- What players suggest as a template. It belongs to the membership it was made in.
CREATE TABLE campaign_proposals (
  id                    uuid PRIMARY KEY,
  campaign_id           uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  submitter_id          uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  membership_generation integer NOT NULL CHECK (membership_generation >= 1),
  kind                  text NOT NULL CHECK (kind IN ('item', 'spell', 'talent', 'effect')),
  content               jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  image                 jsonb CHECK (jsonb_typeof(image) = 'object'),
  image_revision        integer NOT NULL CHECK (image_revision >= 0),
  status                text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  revision              integer NOT NULL CHECK (revision >= 1),
  decided_by            uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at            timestamptz,
  reason                text CHECK (char_length(reason) <= 2000),
  approved_template_id  uuid REFERENCES campaign_templates(id) ON DELETE RESTRICT,
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL,
  CHECK ((status = 'pending') = (decided_by IS NULL)),
  CHECK ((decided_by IS NULL) = (decided_at IS NULL)),
  CHECK ((status = 'approved') = (approved_template_id IS NOT NULL))
);
CREATE INDEX campaign_proposals_page_idx ON campaign_proposals (campaign_id, created_at DESC, id DESC);

-- The pictures of a campaign's scenes. The file is the asset that `asset_refs`
-- names for this row.
CREATE TABLE campaign_images (
  id          uuid PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 256),
  revision    integer NOT NULL CHECK (revision >= 1),
  created_at  timestamptz NOT NULL
);
CREATE INDEX campaign_images_page_idx ON campaign_images (campaign_id, id);

-- Scenes: a picture with fog and tokens on it. Places are parts of the
-- picture's width and height. The image revision changes with what a display
-- shows of the map, and not when only tokens move.
CREATE TABLE scenes (
  id             uuid PRIMARY KEY,
  campaign_id    uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  background_id  uuid NOT NULL REFERENCES campaign_images(id),
  revision       integer NOT NULL CHECK (revision >= 1),
  image_revision integer NOT NULL CHECK (image_revision >= 1),
  -- How many dabs its strokes have together.
  dabs           integer NOT NULL CHECK (dabs BETWEEN 0 AND 50000),
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL
);
CREATE INDEX scenes_page_idx ON scenes (campaign_id, created_at DESC, id DESC);
CREATE INDEX scenes_background_idx ON scenes (background_id);

-- `revealed` says whether the middle of the token stands in the open. Every
-- command that moves a token or changes the fog keeps it right, so what a
-- display shows is read without the fog.
CREATE TABLE scene_tokens (
  id         uuid PRIMARY KEY,
  scene_id   uuid NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  -- The revision that placed it, which gives the order of a scene's tokens.
  placed     integer NOT NULL,
  label      text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 256),
  x          double precision NOT NULL CHECK (x BETWEEN 0 AND 1),
  y          double precision NOT NULL CHECK (y BETWEEN 0 AND 1),
  size       double precision NOT NULL CHECK (size > 0 AND size <= 1),
  visible    boolean NOT NULL,
  revealed   boolean NOT NULL,
  image_id   uuid REFERENCES campaign_images(id),
  UNIQUE (scene_id, placed)
);
CREATE INDEX scene_tokens_image_idx ON scene_tokens (image_id) WHERE image_id IS NOT NULL;

-- One row for each stroke of the brush, as three lists of the same length: the
-- middle of each dab and its radius. Everything starts in the fog; the last dab
-- that covers a point decides.
CREATE TABLE scene_fog (
  scene_id uuid NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  -- The revision that the stroke made.
  revision integer NOT NULL,
  mode     text NOT NULL CHECK (mode IN ('reveal', 'conceal')),
  xs       double precision[] NOT NULL,
  ys       double precision[] NOT NULL,
  rs       double precision[] NOT NULL,
  PRIMARY KEY (scene_id, revision),
  CHECK (cardinality(xs) > 0 AND cardinality(xs) = cardinality(ys) AND cardinality(xs) = cardinality(rs))
);

-- The scene that the displays of a campaign show. Without a row they show none.
CREATE TABLE shown_scenes (
  campaign_id uuid PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
  scene_id    uuid NOT NULL REFERENCES scenes(id) ON DELETE CASCADE
);

-- Displays: screens that show the scenes of one campaign as its players may see
-- them. A code pairs one, once, and is gone then. Codes and secrets are told
-- once; only their hashes are kept.
CREATE TABLE display_codes (
  code_hash   text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX display_codes_campaign_idx ON display_codes (campaign_id);

CREATE TABLE displays (
  id          uuid PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  secret_hash text NOT NULL CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL
);
CREATE INDEX displays_campaign_idx ON displays (campaign_id, created_at DESC, id DESC);

-- Rolls: the result of an action, a push or a card draw. A roll never changes.
-- A pushed roll is the parent of the next one, once, and a person responds to
-- a roll once.
CREATE TABLE rolls (
  id                  uuid PRIMARY KEY,
  character_id        uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  -- The campaign it was made in; null when the character was at home.
  campaign_id         uuid REFERENCES campaigns(id) ON DELETE CASCADE,
  actor_id            uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  audience            text NOT NULL CHECK (audience IN ('owner_only', 'gm_only', 'campaign')),
  -- Who sees it whatever its audience: who made it, or made the roll that it pushes.
  private_to          uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  parent_id           uuid UNIQUE REFERENCES rolls(id) ON DELETE CASCADE,
  target_character_id uuid REFERENCES characters(id) ON DELETE CASCADE,
  responds_to         uuid REFERENCES rolls(id) ON DELETE CASCADE,
  total               double precision NOT NULL,
  result              jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  -- What a push needs of the rules the roll was made with; null when its action allows none.
  push_context        jsonb CHECK (jsonb_typeof(push_context) = 'object'),
  created_at          timestamptz NOT NULL,
  CHECK (campaign_id IS NOT NULL
         OR (audience = 'owner_only' AND target_character_id IS NULL AND responds_to IS NULL))
);
CREATE INDEX rolls_character_idx ON rolls (character_id, created_at DESC, id DESC);
CREATE INDEX rolls_campaign_idx ON rolls (campaign_id, created_at DESC, id DESC) WHERE campaign_id IS NOT NULL;
CREATE UNIQUE INDEX rolls_response_idx ON rolls (responds_to, actor_id)
  WHERE responds_to IS NOT NULL AND parent_id IS NULL;

-- Throws: simulated dice on their way. How they are thrown is told to everyone
-- who may see the roll. When they lie still, the throw becomes the roll with
-- the same ID. The key is that of the command it stands for.
CREATE TABLE throws (
  id                uuid PRIMARY KEY,
  character_id      uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  -- The campaign it was made in; null when the character was at home.
  campaign_id       uuid REFERENCES campaigns(id) ON DELETE CASCADE,
  actor_id          uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key   text NOT NULL,
  input_hash        text NOT NULL,
  -- The action or the push, as it was asked for, at this revision of the character.
  wanted            jsonb NOT NULL CHECK (jsonb_typeof(wanted) = 'object'),
  expected_revision integer NOT NULL,
  dice              jsonb NOT NULL CHECK (jsonb_typeof(dice) = 'array'),
  launch            jsonb NOT NULL CHECK (jsonb_typeof(launch) = 'object'),
  color             text NOT NULL,
  audience          text NOT NULL CHECK (audience IN ('owner_only', 'gm_only', 'campaign')),
  private_to        uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  -- How the dice lie, once they do.
  settled           jsonb CHECK (jsonb_typeof(settled) = 'object'),
  expires_at        timestamptz NOT NULL,
  UNIQUE (actor_id, idempotency_key)
);
CREATE INDEX throws_campaign_idx ON throws (campaign_id, expires_at DESC) WHERE campaign_id IS NOT NULL;

-- The cards left in a deck, in the order they are drawn. The characters of a
-- campaign share its decks; at home each character has its own. A deck
-- without a row is full and not yet shuffled.
CREATE TABLE deck_states (
  character_id uuid REFERENCES characters(id) ON DELETE CASCADE,
  campaign_id  uuid REFERENCES campaigns(id) ON DELETE CASCADE,
  deck_id      text NOT NULL,
  shuffle_id   uuid NOT NULL,
  remaining    jsonb NOT NULL CHECK (jsonb_typeof(remaining) = 'array'),
  UNIQUE NULLS NOT DISTINCT (campaign_id, character_id, deck_id),
  CHECK ((character_id IS NULL) <> (campaign_id IS NULL))
);

-- Activity: what people at the table see happen. A row belongs to a campaign,
-- a character, or both. Who may see it follows from its roll or its note, and
-- is asked when it is read. The time is taken when the row is written, which
-- is under the lock of what changed.
CREATE TABLE activity (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id           uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  campaign_id        uuid REFERENCES campaigns(id) ON DELETE CASCADE,
  character_id       uuid REFERENCES characters(id) ON DELETE CASCADE,
  character_revision integer CHECK (character_revision >= 1),
  roll_id            uuid REFERENCES rolls(id) ON DELETE CASCADE,
  note_id            uuid REFERENCES campaign_notes(id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind ~ '^[a-z_.]{1,80}$'),
  payload            jsonb NOT NULL DEFAULT '{}',
  request_id         text NOT NULL,
  CHECK (campaign_id IS NOT NULL OR character_id IS NOT NULL),
  CHECK ((character_id IS NULL) = (character_revision IS NULL)),
  CHECK (character_id IS NOT NULL OR roll_id IS NULL),
  CHECK (note_id IS NULL OR (campaign_id IS NOT NULL AND character_id IS NULL))
);
CREATE INDEX activity_campaign_page_idx ON activity (campaign_id, occurred_at DESC, id DESC)
  WHERE campaign_id IS NOT NULL AND (character_id IS NULL OR roll_id IS NOT NULL);
CREATE INDEX activity_character_page_idx ON activity (character_id, occurred_at DESC, id DESC)
  WHERE character_id IS NOT NULL;
CREATE INDEX activity_roll_idx ON activity (roll_id) WHERE roll_id IS NOT NULL;
CREATE INDEX activity_note_idx ON activity (note_id) WHERE note_id IS NOT NULL;

-- Write budgets per user and minute, shared by every server process. Reads
-- are limited in each process instead and never write here.
CREATE TABLE rate_limits (
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket    text NOT NULL CHECK (bucket IN ('write', 'validate', 'publish', 'upload')),
  window_at timestamptz NOT NULL,
  hits      integer NOT NULL CHECK (hits > 0),
  PRIMARY KEY (user_id, bucket)
);
