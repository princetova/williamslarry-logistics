# Phase 6X — C.E.O. Executive Command Centre

## Authorization decision

The existing immutable `Owner` role is the executive authority. It already has audited staff-management, shipment, assignment, statistics and audit permissions. No redundant C.E.O. role or production identity migration is introduced. Admin and Receptionist remain operational administration roles; Field Staff, Vendor and Customer identities cannot access the executive namespace.

The C.E.O. shell and API use the existing Cloudflare Access Admin application, D1 identity resolution and fail-closed host checks. The executive API additionally requires `Owner` server-side.

## API contract

All responses are `no-store` JSON. Paginated responses use the established `page` (>=1) and `limit` (1–50) parameters. Filters are validated server-side.

| Route | Method | Permission | Purpose |
| --- | --- | --- | --- |
| `/api/ceo/status` | GET | Public readiness only | Returns `{available:false}` unless the CEO shell is explicitly enabled and the D1 binding is present. It never exposes data. |
| `/api/ceo/overview` | GET | Owner | Company-wide shipment, rider, vendor, confirmation, issue, alert and recent-activity statistics. Financials return `available:false` until a ledger exists. |
| `/api/ceo/operations` | GET | Owner | Paginated safe projections for requests, shipments, active riders and vendor orders where migration 0007 is present. |
| `/api/ceo/activity` | GET | Owner | Immutable administrative audit records filtered by employee, action, date range, resource type and resource ID. Sensitive detail keys are redacted. |

Existing Owner-protected admin endpoints remain the mutation surface for staff, vendors, requests, assignments and shipments. The executive portal does not duplicate ordinary operational mutations.

## Overview semantics

- Shipment counts are derived from D1, never fabricated.
- Active deliveries exclude Delivered, Cancelled and Returned shipments.
- Rider counts use active `Field Staff` accounts and current assignment workload.
- Vendor counts are zero/empty when migration 0007 is not installed; no vendor availability is implied.
- Customer confirmation rates are calculated only from vendor orders when the vendor schema exists.
- Financial balances are never displayed before an authoritative ledger exists.
- Vendor operations intentionally omit payable amounts until the authoritative financial ledger is implemented.

## Release gates

`CEO_PORTAL_ENABLED` defaults to false. The public Login selector only adds the C.E.O. entry when `/api/ceo/status` reports `available:true`. Production deployment requires explicit review of the feature branch, Access audience/host configuration and a local D1/Pages Functions verification. No migration is required for the executive portal.
