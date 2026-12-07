# Phase 6E–6F Financial Command Centre

## Scope

This milestone adds an additive, integer-kobo fulfilment ledger for verified
collections, rider remittances, vendor entitlements, settlements, refunds and
adjustments. It does not initiate bank transfers, change shipment prices, or
claim net profit. Migration `0009_fulfilment_financial_ledger.sql` is local-only
until separately reviewed and authorized. Current local SHA-256:
`717DBF9786ADD94172B3BE86076C1E423E46BFFCB777CBD69429115351A03EC4`.

The release order remains `0007_vendor_fulfilment_core.sql`,
`0008_add_operational_admin_role.sql`, then `0009_fulfilment_financial_ledger.sql`.
Previous migrations are immutable and no remote migration is authorized by this
checkpoint.

## Authority

* **Owner / CEO:** full financial visibility, reconciliation, preparation and
  settlement approval. The CEO cannot approve a settlement prepared by the
  same identity.
* **Admin:** operational Field Staff management, financial visibility,
  reconciliation and settlement preparation. Admin cannot appoint or change
  Owners/Admins, approve a final settlement, delete audit records or elevate
  permissions.
* **Receptionist:** existing shipment/dispatch permissions; no financial
  permission.
* **Field Staff:** may declare a collection only for the currently assigned
  delivery. They cannot change approved order prices or verify their own
  collection/remittance.
* **Vendor:** receives only its own entitlement and statement projection.

All mutations use prepared statements, idempotency keys, optimistic versions,
append-only financial/audit rows and no-store responses.

## API contracts

All endpoints are same-origin and protected by the existing Admin, Staff or
Vendor middleware. Amounts are integer NGN kobo.

| Endpoint | Permission | Contract |
| --- | --- | --- |
| `POST /api/staff/deliveries/{trackingNumber}/collection` | Assigned Field Staff | `{vendorOrderId?, amountCollectedKobo, paymentMethod, paymentReference?, idempotencyKey, notes?}` → `{ok, created, collection}`; only `Declared`, never changes delivery status. |
| `GET /api/admin/financial/overview` | Owner/Admin | Returns verified collection/remittance totals, settlement buckets, liabilities and `netProfitAvailable:false`. Optional ISO `from`/`to`. |
| `GET /api/admin/financial/collections` | Owner/Admin | Paginated safe collection summaries. |
| `POST /api/admin/financial/collections/{id}/verify` | Owner/Admin | `{expectedVersion}`; verifies once, posts a balanced ledger transaction and updates entitlement atomically. |
| `GET /api/admin/financial/remittances` | Owner/Admin | Paginated remittance summaries. |
| `POST /api/admin/financial/remittances` | Owner/Admin | `{riderStaffId, amountKobo, idempotencyKey, remittanceReference?}`. |
| `POST /api/admin/financial/remittances/{id}/verify` | Owner/Admin | `{expectedVersion}`; rejects self-verification. |
| `GET /api/admin/financial/settlements` | Owner/Admin | Paginated settlement summaries. |
| `POST /api/admin/financial/settlements` | Owner/Admin | `{vendorId, amountKobo, idempotencyKey}`; creates `Awaiting approval`. |
| `POST /api/admin/financial/settlements/{id}/approve` | Owner only | `{expectedVersion}`; approval is not a transfer and maker-checker is enforced. |
| `POST /api/admin/financial/settlements/{id}/transfer` | Owner/Admin | `{expectedVersion, transferReference, transferEvidence}` records a manual transfer already performed; it never calls a bank API. |
| `GET /api/admin/financial/adjustments` | Owner/Admin | Paginated refunds, adjustments and reversals; source references and reasons are exposed only inside the protected workspace. |
| `POST /api/admin/financial/adjustments` | Owner/Admin | `{kind, sourceType, sourceId, amountKobo, reason, idempotencyKey}` creates a requested correction. |
| `POST /api/admin/financial/adjustments/{id}/approve` | Owner only | `{expectedVersion}` approves a correction; maker-checker prevents self-approval. |
| `POST /api/admin/financial/adjustments/{id}/apply` | Owner/Admin | `{expectedVersion}` posts the balanced correction ledger entry and adjusts the verified vendor balance atomically. |
| `GET /api/vendor/financial/overview` | Vendor session | Own verified collections and settlement buckets only. |
| `GET /api/vendor/financial/statement` | Vendor session | Own CSV statement with spreadsheet-formula injection protection. |
| `GET /api/ceo/overview` | Owner | Existing CEO overview now includes authoritative financial fields only when migration 0009 exists. |

## Data protections

Financial rows contain identifiers and amounts needed for reconciliation only;
public tracking and Field Staff projections never expose vendor bank data,
customer phone/address fields or internal notes. Ledger/history tables are
append-only at the database layer. CSV values beginning with `=`, `+`, `-` or
`@` are prefixed before export. No production records, Access policies or
remote migrations are changed by this local checkpoint.

## Production gate

Before any release, run the complete regression suite and genuine local
Wrangler/D1 verification on a populated synthetic database. Review the
migration hash and schema/object counts, capture a recovery bookmark, then
obtain separate authorization for migration 0009. Customer registration,
finance transfers and vendor/CEO production verification remain disabled or
pending until their existing gates are satisfied.
