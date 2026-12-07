PRAGMA foreign_keys = ON;

-- Phase 6A: immutable staff registration numbers. The sequence is keyed by
-- the Africa/Lagos calendar year and is advanced before account creation so a
-- failed registration never reuses an issued number.
ALTER TABLE staff_accounts ADD COLUMN registration_number TEXT;
CREATE UNIQUE INDEX idx_staff_accounts_registration_number
  ON staff_accounts(registration_number) WHERE registration_number IS NOT NULL;

CREATE TRIGGER staff_registration_number_prevent_update
BEFORE UPDATE OF registration_number ON staff_accounts
WHEN COALESCE(NEW.registration_number, '') <> COALESCE(OLD.registration_number, '')
BEGIN
  SELECT RAISE(ABORT, 'staff registration number is immutable');
END;

CREATE TABLE staff_registration_sequences (
  year INTEGER PRIMARY KEY NOT NULL,
  next_number INTEGER NOT NULL CHECK (next_number BETWEEN 1 AND 999)
);

-- Guest enquiries are durable operational requests. They intentionally do
-- not require a customer account; the existing customer request tables remain
-- reserved for authenticated customers.
CREATE TABLE guest_delivery_requests (
  id TEXT PRIMARY KEY NOT NULL,
  request_reference TEXT NOT NULL UNIQUE,
  enquiry_reference TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  form_source TEXT NOT NULL CHECK (form_source IN ('quote', 'contact')),
  status TEXT NOT NULL CHECK (status IN (
    'Notification pending', 'Submitted', 'Notification failed',
    'Accepted', 'Declined', 'Converted'
  )),
  sender_name TEXT NOT NULL,
  sender_email TEXT NOT NULL DEFAULT '',
  sender_phone TEXT NOT NULL,
  receiver_name TEXT NOT NULL,
  receiver_email TEXT NOT NULL DEFAULT '',
  receiver_phone TEXT NOT NULL,
  pickup_address TEXT NOT NULL,
  destination_address TEXT NOT NULL,
  service TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  notification_email_status TEXT NOT NULL DEFAULT 'pending',
  notification_whatsapp_status TEXT NOT NULL DEFAULT 'pending',
  shipment_id TEXT UNIQUE REFERENCES shipments(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_guest_requests_status_created
  ON guest_delivery_requests(status, created_at ASC);
CREATE INDEX idx_guest_requests_updated
  ON guest_delivery_requests(updated_at DESC);

CREATE TABLE guest_delivery_request_history (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES guest_delivery_requests(id) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('guest', 'system', 'staff')),
  staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_guest_request_history_request_time
  ON guest_delivery_request_history(request_id, created_at ASC);

CREATE TRIGGER guest_request_history_prevent_update
BEFORE UPDATE ON guest_delivery_request_history
BEGIN
  SELECT RAISE(ABORT, 'guest request history is append-only');
END;
CREATE TRIGGER guest_request_history_prevent_delete
BEFORE DELETE ON guest_delivery_request_history
BEGIN
  SELECT RAISE(ABORT, 'guest request history is append-only');
END;
