-- Phase 6X.1: introduce a distinct operational Admin role.
-- Owner remains the only executive and staff-management authority. Admin is
-- an operational role with the same shipment/dispatch permissions as the
-- existing Receptionist role. This migration is additive and must be reviewed
-- before any remote application.
PRAGMA foreign_keys = OFF;

CREATE TABLE staff_accounts_v8 (
  id TEXT PRIMARY KEY NOT NULL,
  access_subject TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Owner', 'Admin', 'Receptionist', 'Field Staff')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  deactivated_at TEXT,
  deactivated_by_subject TEXT,
  registration_number TEXT
);

INSERT INTO staff_accounts_v8 (
  id, access_subject, email, display_name, role, active, version,
  created_at, updated_at, created_by_subject, deactivated_at,
  deactivated_by_subject, registration_number
)
SELECT id, access_subject, email, display_name, role, active, version,
  created_at, updated_at, created_by_subject, deactivated_at,
  deactivated_by_subject, registration_number
FROM staff_accounts;

DROP TABLE staff_accounts;
ALTER TABLE staff_accounts_v8 RENAME TO staff_accounts;

CREATE INDEX idx_staff_accounts_role_active ON staff_accounts(role, active);
CREATE UNIQUE INDEX idx_staff_accounts_email_unique ON staff_accounts(lower(email));
CREATE UNIQUE INDEX idx_staff_accounts_registration_number
  ON staff_accounts(registration_number) WHERE registration_number IS NOT NULL;

CREATE TRIGGER staff_access_subject_prevent_update
BEFORE UPDATE OF access_subject ON staff_accounts
BEGIN
  SELECT RAISE(ABORT, 'staff access subject is immutable');
END;

CREATE TRIGGER staff_registration_number_prevent_update
BEFORE UPDATE OF registration_number ON staff_accounts
WHEN COALESCE(NEW.registration_number, '') <> COALESCE(OLD.registration_number, '')
BEGIN
  SELECT RAISE(ABORT, 'staff registration number is immutable');
END;

PRAGMA foreign_keys = ON;
