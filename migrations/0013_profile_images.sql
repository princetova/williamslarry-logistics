-- Phase 7 additive profile-image metadata. Binary objects remain private in
-- the PROFILE_IMAGES R2 bucket; D1 stores only bounded metadata and ownership.
PRAGMA foreign_keys = ON;

CREATE TABLE profile_image_records (
  id TEXT PRIMARY KEY NOT NULL,
  principal_kind TEXT NOT NULL CHECK (principal_kind IN ('executive','staff','vendor','customer')),
  principal_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 2000000),
  width INTEGER NOT NULL CHECK (width >= 128 AND width <= 6000),
  height INTEGER NOT NULL CHECK (height >= 128 AND height <= 6000),
  focal_x INTEGER NOT NULL DEFAULT 50 CHECK (focal_x BETWEEN 0 AND 100),
  focal_y INTEGER NOT NULL DEFAULT 50 CHECK (focal_y BETWEEN 0 AND 100),
  checksum_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (principal_kind, principal_id)
);

CREATE INDEX idx_profile_image_records_principal
  ON profile_image_records(principal_kind, principal_id);

CREATE TABLE profile_image_audit (
  id TEXT PRIMARY KEY NOT NULL,
  principal_kind TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('profile_image.uploaded','profile_image.replaced','profile_image.removed')),
  object_key TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_profile_image_audit_principal_time
  ON profile_image_audit(principal_kind, principal_id, created_at DESC);

CREATE TRIGGER profile_image_audit_prevent_update
BEFORE UPDATE ON profile_image_audit
BEGIN
  SELECT RAISE(ABORT, 'profile image audit is append-only');
END;

CREATE TRIGGER profile_image_audit_prevent_delete
BEFORE DELETE ON profile_image_audit
BEGIN
  SELECT RAISE(ABORT, 'profile image audit is append-only');
END;
