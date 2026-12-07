PRAGMA foreign_keys = ON;

-- Phase 6B-6D: approved vendor fulfilment core. Financial ledgers and payout
-- records are intentionally deferred to a separate migration.
CREATE TABLE vendor_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  business_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  whatsapp TEXT NOT NULL DEFAULT '',
  business_address TEXT NOT NULL,
  pickup_address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Active','Suspended')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_vendor_accounts_email_ci ON vendor_accounts(lower(email));
CREATE INDEX idx_vendor_accounts_status_created ON vendor_accounts(status, created_at DESC);

CREATE TABLE vendor_members (
  id TEXT PRIMARY KEY NOT NULL,
  vendor_id TEXT NOT NULL REFERENCES vendor_accounts(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL UNIQUE REFERENCES "user"(id) ON DELETE RESTRICT,
  member_role TEXT NOT NULL DEFAULT 'Representative' CHECK (member_role IN ('Owner','Representative')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_vendor_members_vendor_status ON vendor_members(vendor_id, status);

CREATE TABLE vendor_invitation_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  vendor_id TEXT NOT NULL REFERENCES vendor_accounts(id) ON DELETE RESTRICT,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_by_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_vendor_invites_vendor_expiry ON vendor_invitation_tokens(vendor_id, expires_at);

CREATE TABLE vendor_orders (
  id TEXT PRIMARY KEY NOT NULL,
  vendor_id TEXT NOT NULL REFERENCES vendor_accounts(id) ON DELETE RESTRICT,
  order_reference TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN (
    'Submitted','Awaiting customer confirmation','Confirmed','Ready for dispatch',
    'Assigned','Accepted by rider','Collected','In transit','Delivered',
    'Failed delivery','Rescheduled','Returning','Returned','Cancelled'
  )),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_whatsapp TEXT NOT NULL DEFAULT '',
  delivery_state TEXT NOT NULL,
  delivery_city TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  delivery_landmark TEXT NOT NULL DEFAULT '',
  delivery_instructions TEXT NOT NULL DEFAULT '',
  pickup_address TEXT NOT NULL,
  requested_delivery_date TEXT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Prepaid','Cash on delivery','Bank transfer on delivery')),
  product_amount_kobo INTEGER NOT NULL CHECK (product_amount_kobo >= 0),
  delivery_fee_kobo INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_kobo >= 0),
  additional_charges_kobo INTEGER NOT NULL DEFAULT 0 CHECK (additional_charges_kobo >= 0),
  prepaid_amount_kobo INTEGER NOT NULL DEFAULT 0 CHECK (prepaid_amount_kobo >= 0),
  total_payable_kobo INTEGER NOT NULL CHECK (total_payable_kobo >= 0),
  amount_outstanding_kobo INTEGER NOT NULL CHECK (amount_outstanding_kobo >= 0),
  charges_approved INTEGER NOT NULL DEFAULT 0 CHECK (charges_approved IN (0,1)),
  shipment_id TEXT UNIQUE REFERENCES shipments(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(vendor_id, idempotency_key)
);
CREATE INDEX idx_vendor_orders_vendor_created ON vendor_orders(vendor_id, created_at DESC);
CREATE INDEX idx_vendor_orders_status_created ON vendor_orders(status, created_at ASC);
CREATE INDEX idx_vendor_orders_shipment ON vendor_orders(shipment_id);

CREATE TABLE vendor_order_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES vendor_orders(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 9999),
  product_price_kobo INTEGER NOT NULL CHECK (product_price_kobo >= 0),
  line_total_kobo INTEGER NOT NULL CHECK (line_total_kobo >= 0)
);
CREATE INDEX idx_vendor_order_items_order ON vendor_order_items(order_id);

CREATE TABLE vendor_order_history (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES vendor_orders(id) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('vendor','staff','customer','system')),
  actor_user_id TEXT REFERENCES "user"(id) ON DELETE RESTRICT,
  actor_staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_vendor_order_history_order_time ON vendor_order_history(order_id, created_at ASC);

CREATE TABLE vendor_order_communications (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES vendor_orders(id) ON DELETE RESTRICT,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','call','note')),
  outcome TEXT NOT NULL,
  message_text TEXT NOT NULL DEFAULT '',
  actor_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_vendor_order_comms_order_time ON vendor_order_communications(order_id, created_at DESC);

CREATE TABLE vendor_confirmation_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES vendor_orders(id) ON DELETE RESTRICT,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_vendor_confirmation_order_expiry ON vendor_confirmation_tokens(order_id, expires_at);

CREATE TABLE vendor_import_batches (
  id TEXT PRIMARY KEY NOT NULL,
  vendor_id TEXT NOT NULL REFERENCES vendor_accounts(id) ON DELETE RESTRICT,
  import_key TEXT NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count > 0),
  created_at TEXT NOT NULL,
  UNIQUE(vendor_id, import_key)
);

CREATE TRIGGER vendor_order_history_prevent_update
BEFORE UPDATE ON vendor_order_history
BEGIN
  SELECT RAISE(ABORT, 'vendor order history is append-only');
END;
CREATE TRIGGER vendor_order_history_prevent_delete
BEFORE DELETE ON vendor_order_history
BEGIN
  SELECT RAISE(ABORT, 'vendor order history is append-only');
END;
CREATE TRIGGER vendor_order_communications_prevent_update
BEFORE UPDATE ON vendor_order_communications
BEGIN
  SELECT RAISE(ABORT, 'vendor communications are append-only');
END;
CREATE TRIGGER vendor_order_communications_prevent_delete
BEFORE DELETE ON vendor_order_communications
BEGIN
  SELECT RAISE(ABORT, 'vendor communications are append-only');
END;
CREATE TRIGGER vendor_confirmation_token_prevent_update
BEFORE UPDATE OF token_hash, order_id, created_at ON vendor_confirmation_tokens
WHEN NEW.token_hash <> OLD.token_hash OR NEW.order_id <> OLD.order_id OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'vendor confirmation token identity is immutable');
END;
