-- Phase 6X.2: additive executive identity mapping.
-- The access_subject is supplied only after the business C.E.O. completes
-- authenticated Cloudflare Access enrollment. No identity is provisioned here.
PRAGMA foreign_keys = ON;

CREATE TABLE executive_identities (
  id TEXT PRIMARY KEY NOT NULL,
  access_subject TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'CEO' CHECK (role = 'CEO'),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  deactivated_at TEXT,
  deactivated_by_subject TEXT
);

CREATE UNIQUE INDEX idx_executive_identities_email_unique
  ON executive_identities(lower(email));
CREATE INDEX idx_executive_identities_active
  ON executive_identities(active, updated_at DESC);

-- Executive approval references are separate from technical staff identities.
-- They remain nullable until a verified C.E.O. subject is provisioned.
ALTER TABLE vendor_settlements
  ADD COLUMN approved_by_executive_id TEXT REFERENCES executive_identities(id) ON DELETE RESTRICT;
ALTER TABLE financial_adjustments
  ADD COLUMN approved_by_executive_id TEXT REFERENCES executive_identities(id) ON DELETE RESTRICT;

CREATE TRIGGER executive_access_subject_prevent_update
BEFORE UPDATE OF access_subject ON executive_identities
BEGIN
  SELECT RAISE(ABORT, 'executive access subject is immutable');
END;

CREATE TRIGGER executive_identity_prevent_delete
BEFORE DELETE ON executive_identities
BEGIN
  SELECT RAISE(ABORT, 'executive identities are not deletable');
END;
