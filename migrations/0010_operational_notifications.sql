-- Operational notification read state. This migration is additive and must be
-- coordinated with the pending financial migration before remote execution.
CREATE TABLE operational_notification_reads (
  notification_id TEXT NOT NULL,
  recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('admin', 'staff', 'vendor', 'ceo')),
  recipient_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (notification_id, recipient_kind, recipient_id)
);

CREATE INDEX idx_operational_notification_reads_recipient
  ON operational_notification_reads(recipient_kind, recipient_id, read_at DESC);

CREATE TRIGGER operational_notification_reads_prevent_update
BEFORE UPDATE ON operational_notification_reads
BEGIN
  SELECT RAISE(ABORT, 'notification read receipts are append-only');
END;

CREATE TRIGGER operational_notification_reads_prevent_delete
BEFORE DELETE ON operational_notification_reads
BEGIN
  SELECT RAISE(ABORT, 'notification read receipts are append-only');
END;
