-- Additive staff-account correction controls. Existing registration numbers and
-- direct Access subjects remain immutable; verified corrections use aliases.
ALTER TABLE staff_accounts ADD COLUMN archived_at TEXT;
ALTER TABLE staff_accounts ADD COLUMN archived_by_subject TEXT;
ALTER TABLE staff_accounts ADD COLUMN archive_reason TEXT;
ALTER TABLE staff_accounts ADD COLUMN archived_original_email TEXT;

CREATE TABLE staff_identity_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  access_subject TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by_subject TEXT
);

CREATE UNIQUE INDEX idx_staff_identity_aliases_active_staff
  ON staff_identity_aliases(staff_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_staff_identity_aliases_email
  ON staff_identity_aliases(lower(email));

CREATE TRIGGER staff_identity_alias_access_subject_prevent_update
BEFORE UPDATE OF access_subject ON staff_identity_aliases
BEGIN
  SELECT RAISE(ABORT, 'staff identity alias subject is immutable');
END;

CREATE TRIGGER staff_identity_alias_prevent_delete
BEFORE DELETE ON staff_identity_aliases
BEGIN
  SELECT RAISE(ABORT, 'staff identity aliases are not deletable');
END;
