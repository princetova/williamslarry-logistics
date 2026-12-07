# Phase 6X.1 — Executive authority and operational readiness

## Authority model

The immutable `Owner` role remains the C.E.O. executive authority. A distinct
`Admin` role is now available for daily shipment, dispatch and operational
management. `Receptionist` remains the customer-communication and dispatch
role. `Field Staff` remains assignment-scoped. Vendor members and customers
are tenant/account scoped and cannot enter the Cloudflare Access staff
namespace.

| Capability | Owner / C.E.O. | Admin | Receptionist | Field Staff |
| --- | --- | --- | --- | --- |
| Admin portal | Yes | Yes | Yes | No |
| Register and manage shipments | Yes | Yes | Yes | No |
| Assign riders and monitor delivery | Yes | Yes | Yes | No |
| View all operational shipments | Yes | Yes | Yes | No |
| Assigned deliveries | Yes | Yes | Yes | Yes, assigned only |
| Staff appointment, suspension and role changes | Yes | No | No | No |
| Executive audit monitoring | Yes | No | No | No |
| C.E.O. portal | Yes | No | No | No |
| Financial/final settlement authorization | Reserved for Owner | No | No | No |

`Admin` and `Receptionist` intentionally share operational shipment permissions
but neither can manage staff, read executive audit records or access `/ceo`.
The server remains authoritative; frontend navigation is not a security
boundary.

## Database change

`migrations/0008_add_operational_admin_role.sql` is an additive, local-only
migration. It rebuilds `staff_accounts` with the role check expanded to:

`Owner`, `Admin`, `Receptionist`, `Field Staff`.

Local SHA-256: `B52EE28AF0616FE1CCA5289039242143A8E94EC9EA83D816A085AF304EE1BDDA`.

Existing rows, immutable Access subjects, registration numbers, indexes and
immutability triggers are preserved. It must be applied only after the vendor
release sequence is approved; it has not been applied remotely.

## Executive audit coverage

Existing append-only administrative audit records are reused. Shipment
registration, request decisions/conversion, assignments, status changes,
staff changes and vendor/order actions already write audit events. The CEO
activity endpoint filters by actor, action, date, resource type and resource
ID, redacts secret-shaped keys, and displays server timestamps. No browsing
history, private communications or unrelated employee activity is collected.

## Release sequence

1. Keep the stable production main unchanged.
2. Review and, if approved, release the verified Vendor Fulfilment Core and
   migration 0007.
3. Apply migration 0008 only after 0007 is approved and verified.
4. Release the CEO portal with `CEO_PORTAL_ENABLED=false` initially.
5. Configure and verify the Admin Access audience and allowed production host
   for `/ceo`, `/ceo/*` and `/api/ceo/*`.
6. Verify the exact Owner Access subject, then enable the CEO gate.

No release step reruns migrations 0001–0006 or Owner provisioning.

## Rider and demonstration readiness

The first Field Staff account requires an approved email, exact Staff Access
identity and explicit Staff Access membership. The account is created through
the existing Owner-only staff API, which allocates the next Lagos-year
registration number (expected `WI/LA/26/001`, subject to sequence state).
The Owerri demonstration must use a normal customer quote, explicit admin
conversion/assignment and server-generated tracking reference.

## Finance milestone boundary

Payment-on-delivery, remittance, settlement and reconciliation require a
separate additive ledger migration. The maker-checker design reserves final
settlement authorization for the Owner. No balances, payouts or transfers are
implemented or fabricated in Phase 6X.1.
