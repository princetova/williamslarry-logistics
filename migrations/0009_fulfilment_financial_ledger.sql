PRAGMA foreign_keys = ON;

-- Phase 6E-6F: additive fulfilment financial ledger. All amounts are integer
-- kobo; this migration intentionally performs no changes to earlier tables.
CREATE TABLE financial_transactions (
  id TEXT PRIMARY KEY NOT NULL,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('Collection','Remittance','Settlement','Refund','Adjustment','Reversal')),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Posted','Reversed')),
  currency TEXT NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  created_by_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  reversed_by_transaction_id TEXT REFERENCES financial_transactions(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_financial_transactions_source ON financial_transactions(source_type, source_id);
CREATE INDEX idx_financial_transactions_status ON financial_transactions(status, created_at DESC);

CREATE TABLE financial_ledger_entries (
  id TEXT PRIMARY KEY NOT NULL,
  transaction_id TEXT NOT NULL REFERENCES financial_transactions(id) ON DELETE RESTRICT,
  account_code TEXT NOT NULL,
  debit_kobo INTEGER NOT NULL DEFAULT 0 CHECK (debit_kobo >= 0),
  credit_kobo INTEGER NOT NULL DEFAULT 0 CHECK (credit_kobo >= 0),
  memo TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK ((debit_kobo > 0 AND credit_kobo = 0) OR (credit_kobo > 0 AND debit_kobo = 0))
);
CREATE INDEX idx_financial_ledger_transaction ON financial_ledger_entries(transaction_id);

CREATE TABLE payment_collections (
  id TEXT PRIMARY KEY NOT NULL,
  vendor_order_id TEXT NOT NULL REFERENCES vendor_orders(id) ON DELETE RESTRICT,
  shipment_id TEXT REFERENCES shipments(id) ON DELETE RESTRICT,
  rider_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_collected_kobo INTEGER NOT NULL CHECK (amount_collected_kobo >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Prepaid','Cash on delivery','Bank transfer on delivery')),
  payment_reference TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'Declared' CHECK (outcome IN ('Declared','Verified','Failed','Partial')),
  collected_at TEXT NOT NULL,
  declared_by_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  verified_by_staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  verified_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_payment_collections_order ON payment_collections(vendor_order_id, created_at DESC);
CREATE INDEX idx_payment_collections_rider ON payment_collections(rider_staff_id, created_at DESC);
CREATE INDEX idx_payment_collections_outcome ON payment_collections(outcome, created_at DESC);

CREATE TABLE rider_remittances (
  id TEXT PRIMARY KEY NOT NULL,
  rider_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted','Verified','Disputed','Rejected','Settled')),
  remittance_reference TEXT NOT NULL DEFAULT '',
  recorded_by_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  verified_by_staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  verified_at TEXT,
  dispute_note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_rider_remittances_rider ON rider_remittances(rider_staff_id, created_at DESC);
CREATE INDEX idx_rider_remittances_status ON rider_remittances(status, created_at DESC);

CREATE TABLE vendor_entitlements (
  id TEXT PRIMARY KEY NOT NULL,
  vendor_id TEXT NOT NULL REFERENCES vendor_accounts(id) ON DELETE RESTRICT,
  vendor_order_id TEXT NOT NULL UNIQUE REFERENCES vendor_orders(id) ON DELETE RESTRICT,
  verified_collection_kobo INTEGER NOT NULL DEFAULT 0 CHECK (verified_collection_kobo >= 0),
  product_amount_kobo INTEGER NOT NULL DEFAULT 0 CHECK (product_amount_kobo >= 0),
  approved_deductions_kobo INTEGER NOT NULL DEFAULT 0 CHECK (approved_deductions_kobo >= 0),
  entitlement_kobo INTEGER NOT NULL DEFAULT 0 CHECK (entitlement_kobo >= 0),
  company_revenue_kobo INTEGER NOT NULL DEFAULT 0 CHECK (company_revenue_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Available','In settlement','Settled','Adjusted','Refunded')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_vendor_entitlements_vendor_status ON vendor_entitlements(vendor_id, status, created_at DESC);

CREATE TABLE vendor_financial_balances (
  vendor_id TEXT PRIMARY KEY NOT NULL REFERENCES vendor_accounts(id) ON DELETE RESTRICT,
  available_kobo INTEGER NOT NULL DEFAULT 0 CHECK (available_kobo >= 0),
  reserved_kobo INTEGER NOT NULL DEFAULT 0 CHECK (reserved_kobo >= 0),
  settled_kobo INTEGER NOT NULL DEFAULT 0 CHECK (settled_kobo >= 0),
  reservation_token TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE vendor_settlements (
  id TEXT PRIMARY KEY NOT NULL,
  vendor_id TEXT NOT NULL REFERENCES vendor_accounts(id) ON DELETE RESTRICT,
  amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'Prepared' CHECK (status IN ('Prepared','Awaiting approval','Approved','Processing','Settled','Rejected','Reversed')),
  prepared_by_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  approved_by_staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  transferred_by_staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  approved_at TEXT,
  transfer_reference TEXT NOT NULL DEFAULT '',
  transfer_evidence TEXT NOT NULL DEFAULT '',
  rejection_reason TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_vendor_settlements_vendor_status ON vendor_settlements(vendor_id, status, created_at DESC);
CREATE UNIQUE INDEX idx_vendor_settlements_transfer_reference
  ON vendor_settlements(transfer_reference) WHERE transfer_reference <> '';

CREATE TABLE financial_adjustments (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('Refund','Adjustment','Reversal')),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Requested' CHECK (status IN ('Requested','Approved','Applied','Rejected')),
  requested_by_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  approved_by_staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  applied_by_staff_id TEXT REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_financial_adjustments_source ON financial_adjustments(source_type, source_id);
CREATE INDEX idx_financial_adjustments_status ON financial_adjustments(status, created_at DESC);

CREATE TABLE financial_reconciliation_events (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('Collection','Remittance','Settlement','Adjustment')),
  entity_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('Matched','Short','Over','Disputed','Resolved')),
  expected_kobo INTEGER NOT NULL CHECK (expected_kobo >= 0),
  actual_kobo INTEGER NOT NULL CHECK (actual_kobo >= 0),
  note TEXT NOT NULL DEFAULT '',
  actor_staff_id TEXT NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_financial_reconciliation_entity ON financial_reconciliation_events(entity_type, entity_id, created_at DESC);

CREATE TRIGGER financial_ledger_entries_prevent_update BEFORE UPDATE ON financial_ledger_entries BEGIN SELECT RAISE(ABORT, 'financial ledger entries are append-only'); END;
CREATE TRIGGER financial_ledger_entries_prevent_delete BEFORE DELETE ON financial_ledger_entries BEGIN SELECT RAISE(ABORT, 'financial ledger entries are append-only'); END;
CREATE TRIGGER financial_reconciliation_events_prevent_update BEFORE UPDATE ON financial_reconciliation_events BEGIN SELECT RAISE(ABORT, 'financial reconciliation events are append-only'); END;
CREATE TRIGGER financial_reconciliation_events_prevent_delete BEFORE DELETE ON financial_reconciliation_events BEGIN SELECT RAISE(ABORT, 'financial reconciliation events are append-only'); END;
CREATE TRIGGER financial_transactions_prevent_delete BEFORE DELETE ON financial_transactions BEGIN SELECT RAISE(ABORT, 'financial transactions are append-only'); END;
CREATE TRIGGER financial_transactions_posted_must_balance BEFORE UPDATE OF status ON financial_transactions
WHEN NEW.status = 'Posted' AND ((SELECT COALESCE(SUM(debit_kobo),0) FROM financial_ledger_entries WHERE transaction_id = NEW.id) = 0 OR (SELECT COALESCE(SUM(debit_kobo),0) FROM financial_ledger_entries WHERE transaction_id = NEW.id) <> (SELECT COALESCE(SUM(credit_kobo),0) FROM financial_ledger_entries WHERE transaction_id = NEW.id))
BEGIN SELECT RAISE(ABORT, 'financial transaction must balance before posting'); END;
CREATE TRIGGER payment_collections_identity_prevent_update BEFORE UPDATE OF vendor_order_id, shipment_id, rider_staff_id, idempotency_key, amount_collected_kobo, payment_method, collected_at, declared_by_staff_id, created_at ON payment_collections WHEN NEW.vendor_order_id <> OLD.vendor_order_id OR COALESCE(NEW.shipment_id,'') <> COALESCE(OLD.shipment_id,'') OR NEW.rider_staff_id <> OLD.rider_staff_id OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.amount_collected_kobo <> OLD.amount_collected_kobo OR NEW.payment_method <> OLD.payment_method OR NEW.collected_at <> OLD.collected_at OR NEW.declared_by_staff_id <> OLD.declared_by_staff_id OR NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT, 'payment collection identity is immutable'); END;
CREATE TRIGGER payment_collections_prevent_delete BEFORE DELETE ON payment_collections BEGIN SELECT RAISE(ABORT, 'payment collections are append-only'); END;
CREATE TRIGGER rider_remittances_prevent_delete BEFORE DELETE ON rider_remittances BEGIN SELECT RAISE(ABORT, 'rider remittances are append-only'); END;
CREATE TRIGGER vendor_entitlements_prevent_delete BEFORE DELETE ON vendor_entitlements BEGIN SELECT RAISE(ABORT, 'vendor entitlements are append-only'); END;
CREATE TRIGGER vendor_financial_balances_prevent_delete BEFORE DELETE ON vendor_financial_balances BEGIN SELECT RAISE(ABORT, 'vendor financial balances are append-only'); END;
CREATE TRIGGER vendor_settlements_prevent_delete BEFORE DELETE ON vendor_settlements BEGIN SELECT RAISE(ABORT, 'vendor settlements are append-only'); END;
CREATE TRIGGER financial_adjustments_prevent_delete BEFORE DELETE ON financial_adjustments BEGIN SELECT RAISE(ABORT, 'financial adjustments are append-only'); END;
