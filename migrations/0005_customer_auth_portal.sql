PRAGMA foreign_keys = ON;

-- Better Auth 1.7.29 core schema. These identities belong only to customers;
-- administrative and field identities remain in staff_accounts/Cloudflare Access.
CREATE TABLE user (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0 CHECK (emailVerified IN (0, 1)),
  image TEXT,
  customerType TEXT NOT NULL DEFAULT 'individual' CHECK (customerType IN ('individual', 'business')),
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_customer_user_email_ci ON user(lower(email));

CREATE TABLE session (
  id TEXT PRIMARY KEY NOT NULL,
  expiresAt INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,
  ipAddress TEXT,
  userAgent TEXT,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE
);
CREATE INDEX idx_customer_session_user ON session(userId);

CREATE TABLE account (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accessToken TEXT,
  refreshToken TEXT,
  idToken TEXT,
  accessTokenExpiresAt INTEGER,
  refreshTokenExpiresAt INTEGER,
  scope TEXT,
  password TEXT,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX idx_customer_account_user ON account(userId);
CREATE UNIQUE INDEX idx_customer_account_provider_account ON account(providerId, accountId);

CREATE TABLE verification (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expiresAt INTEGER NOT NULL,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX idx_customer_verification_identifier ON verification(identifier);

-- Better Auth's email-verification JWT is intentionally gated by a one-time
-- database digest so mail scanners and repeated visits cannot consume or replay it.
CREATE TABLE customer_email_verification_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);
CREATE INDEX idx_customer_email_verification_user_expiry
  ON customer_email_verification_tokens(user_id, expires_at);

-- Store keyed recipient hashes instead of email addresses. This bounded
-- event ledger prevents per-address email bursts and caps customer-auth
-- email usage so account flows cannot consume the shared Resend quota.
CREATE TABLE customer_auth_email_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  recipient_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_customer_auth_email_recipient_time
  ON customer_auth_email_events(recipient_hash, created_at DESC);
CREATE INDEX idx_customer_auth_email_global_time
  ON customer_auth_email_events(created_at DESC);

CREATE TABLE rateLimit (
  id TEXT PRIMARY KEY NOT NULL,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  lastRequest INTEGER NOT NULL
);

CREATE TABLE customer_profiles (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  account_type TEXT NOT NULL DEFAULT 'individual' CHECK (account_type IN ('individual', 'business')),
  business_name TEXT,
  phone TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE customer_addresses (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address_line TEXT NOT NULL,
  city TEXT NOT NULL,
  region TEXT NOT NULL,
  postal_code TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'Nigeria',
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  last_mutation_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_customer_addresses_user_updated ON customer_addresses(user_id, updated_at DESC);
CREATE UNIQUE INDEX idx_customer_address_default_per_user ON customer_addresses(user_id) WHERE is_default = 1;

CREATE TABLE customer_delivery_requests (
  id TEXT PRIMARY KEY NOT NULL,
  request_reference TEXT NOT NULL UNIQUE,
  enquiry_reference TEXT UNIQUE,
  idempotency_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('Notification pending', 'Submitted', 'Notification failed', 'Accepted', 'Declined', 'Converted')),
  sender_name TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  sender_phone TEXT NOT NULL,
  receiver_name TEXT NOT NULL,
  receiver_email TEXT NOT NULL DEFAULT '',
  receiver_phone TEXT NOT NULL,
  pickup_address TEXT NOT NULL,
  destination_address TEXT NOT NULL,
  service TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  shipment_id TEXT UNIQUE REFERENCES shipments(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, idempotency_key)
);
CREATE INDEX idx_customer_requests_user_created ON customer_delivery_requests(user_id, created_at DESC);
CREATE INDEX idx_customer_requests_status_created ON customer_delivery_requests(status, created_at DESC);

CREATE TABLE customer_delivery_request_history (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES customer_delivery_requests(id) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer', 'staff', 'system')),
  customer_user_id TEXT REFERENCES user(id) ON DELETE RESTRICT,
  staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_customer_request_history_request_time ON customer_delivery_request_history(request_id, created_at);

CREATE TABLE customer_request_shipments (
  request_id TEXT PRIMARY KEY NOT NULL REFERENCES customer_delivery_requests(id) ON DELETE RESTRICT,
  shipment_id TEXT NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE RESTRICT,
  created_by_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);

CREATE TABLE customer_shipment_links (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  relationship TEXT NOT NULL CHECK (relationship IN ('sender', 'receiver', 'requester')),
  linked_by TEXT NOT NULL CHECK (linked_by IN ('verified_email', 'customer_request', 'staff')),
  verified_at TEXT NOT NULL,
  UNIQUE(user_id, shipment_id, relationship)
);
CREATE INDEX idx_customer_shipments_user_time ON customer_shipment_links(user_id, verified_at DESC);
CREATE INDEX idx_customer_shipments_shipment ON customer_shipment_links(shipment_id);

CREATE TABLE customer_notifications (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('shipment_status', 'delivery_request')),
  shipment_id TEXT REFERENCES shipments(id) ON DELETE RESTRICT,
  request_id TEXT REFERENCES customer_delivery_requests(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  public_message TEXT NOT NULL,
  event_key TEXT UNIQUE,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX idx_customer_notifications_user_time ON customer_notifications(user_id, created_at DESC);

CREATE TABLE customer_audit_records (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_customer_audit_user_time ON customer_audit_records(user_id, created_at DESC);
CREATE UNIQUE INDEX idx_customer_shipment_link_audit_once
  ON customer_audit_records(user_id, action, resource_type, resource_id)
  WHERE action = 'customer.shipment_linked';

-- Match only verified, explicit contact emails. Tracking numbers alone never
-- create an authenticated account link or permit private shipment access.
ALTER TABLE shipments ADD COLUMN sender_email TEXT NOT NULL DEFAULT '';
ALTER TABLE shipments ADD COLUMN receiver_email TEXT NOT NULL DEFAULT '';
CREATE INDEX idx_shipments_sender_email ON shipments(lower(sender_email));
CREATE INDEX idx_shipments_receiver_email ON shipments(lower(receiver_email));

CREATE TRIGGER customer_shipment_verified_email_link
AFTER INSERT ON shipments
BEGIN
  INSERT OR IGNORE INTO customer_shipment_links (id, user_id, shipment_id, relationship, linked_by, verified_at)
  SELECT lower(hex(randomblob(16))), user.id, NEW.id, 'sender', 'verified_email', NEW.created_at
  FROM user WHERE user.emailVerified = 1 AND lower(user.email) = lower(NEW.sender_email) AND NEW.sender_email <> '';
  INSERT OR IGNORE INTO customer_shipment_links (id, user_id, shipment_id, relationship, linked_by, verified_at)
  SELECT lower(hex(randomblob(16))), user.id, NEW.id, 'receiver', 'verified_email', NEW.created_at
  FROM user WHERE user.emailVerified = 1 AND lower(user.email) = lower(NEW.receiver_email) AND NEW.receiver_email <> '';
END;

CREATE TRIGGER customer_shipment_status_notification
AFTER UPDATE OF current_status ON shipments
WHEN OLD.current_status <> NEW.current_status
BEGIN
  INSERT INTO customer_notifications (id, user_id, notification_type, shipment_id, title, public_message, event_key, created_at)
  SELECT lower(hex(randomblob(16))), links.user_id, 'shipment_status', NEW.id,
    'Shipment status updated', 'Your shipment ' || NEW.tracking_number || ' is now ' || NEW.current_status || '.',
    'shipment-status:' || NEW.id || ':' || links.user_id || ':' || NEW.version, NEW.updated_at
  FROM customer_shipment_links AS links WHERE links.shipment_id = NEW.id;
END;

CREATE TRIGGER customer_request_history_prevent_update
BEFORE UPDATE ON customer_delivery_request_history
BEGIN
  SELECT RAISE(ABORT, 'customer request history is append-only');
END;
CREATE TRIGGER customer_request_history_prevent_delete
BEFORE DELETE ON customer_delivery_request_history
BEGIN
  SELECT RAISE(ABORT, 'customer request history is append-only');
END;
CREATE TRIGGER customer_request_shipments_prevent_update
BEFORE UPDATE ON customer_request_shipments
BEGIN
  SELECT RAISE(ABORT, 'customer request shipment links are append-only');
END;
CREATE TRIGGER customer_request_shipments_prevent_delete
BEFORE DELETE ON customer_request_shipments
BEGIN
  SELECT RAISE(ABORT, 'customer request shipment links are append-only');
END;
CREATE TRIGGER customer_shipment_links_prevent_update
BEFORE UPDATE ON customer_shipment_links
BEGIN
  SELECT RAISE(ABORT, 'verified customer shipment links are append-only');
END;
CREATE TRIGGER customer_shipment_links_prevent_delete
BEFORE DELETE ON customer_shipment_links
BEGIN
  SELECT RAISE(ABORT, 'verified customer shipment links are append-only');
END;
CREATE TRIGGER customer_audit_prevent_update
BEFORE UPDATE ON customer_audit_records
BEGIN
  SELECT RAISE(ABORT, 'customer audit records are append-only');
END;
CREATE TRIGGER customer_audit_prevent_delete
BEFORE DELETE ON customer_audit_records
BEGIN
  SELECT RAISE(ABORT, 'customer audit records are append-only');
END;
