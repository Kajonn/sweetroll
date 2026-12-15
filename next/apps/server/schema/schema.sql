-- Sweetroll schema baseline. Before the first release tag this file is
-- edited in place and databases are recreated; there are no migrations.

CREATE TABLE schema_info (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  baseline text NOT NULL,
  initialized_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO schema_info (baseline) VALUES ('next-v0');
