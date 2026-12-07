# Phase 6B–6D — Vendor Fulfilment Core

This checkpoint adds approved-partner vendor fulfilment without changing the released Phase 6A dispatch engine. Vendor access is invitation-only and remains disabled until the production configuration and migration 0007 are separately approved.

## Runtime gate

Set `VENDOR_PORTAL_ENABLED=true`, `VENDOR_AUTH_BASE_URL` to the approved HTTPS public host, `VENDOR_ALLOWED_HOSTS` to the approved host list, and a random `VENDOR_AUTH_SECRET` of at least 32 characters before enabling the portal. The vendor status endpoint intentionally returns `{ "available": false }` while the gate or D1 binding is unavailable. Never enable the vendor portal on `pages.dev` or a preview hostname.

## API contract

All vendor mutations require an active Better Auth vendor session, an active `vendor_members` row and an `Active` `vendor_accounts` row. Vendor list/detail responses are scoped to the member's vendor. Administrative routes use the existing Cloudflare Access middleware and Owner/Admin/Receptionist permissions; vendor account creation and lifecycle approval remain Owner-only.

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/vendor-portal/status` | GET | Readiness gate; returns `available` only when configuration and schema are present. |
| `/api/vendor-auth/sign-in/email` | POST | Better Auth vendor sign-in. Public sign-up is rejected; activation is invitation-only. |
| `/api/vendor-onboarding/activate` | POST | Consume a hashed, expiring invitation and create the linked Better Auth user/member. |
| `/api/vendor/dashboard` | GET | Vendor-scoped operational counts; financial balances are explicitly unavailable. |
| `/api/vendor/orders` | GET/POST | List or create individual orders. Creation is idempotent by `(vendor_id, idempotency_key)` and totals are server-calculated in kobo. |
| `/api/vendor/orders/:id` | GET | Vendor-scoped order detail and linked shipment status. |
| `/api/vendor/orders/import/preview` | POST | Validate CSV, enforce size/row/header limits and return row-level errors. |
| `/api/vendor/orders/import` | POST | Requires `confirm: true` and a unique `importKey`; records one import batch and prevents replay. |
| `/api/order-confirmations/:token` | GET/POST | Safe no-store customer summary and explicit confirm/decline/reschedule action. Tokens are hashed, expiring and single-use. |
| `/api/admin/vendors` | GET/POST | Owner/Admin/Receptionist list; Owner creates a pending vendor. |
| `/api/admin/vendors/:id/approve` | POST | Owner-only approval and one-time invitation generation. |
| `/api/admin/vendors/:id/status` | POST | Owner-only versioned Approved/Active/Suspended transition. |
| `/api/admin/vendor-orders` | GET | Owner/Admin/Receptionist confirmation-centre list. |
| `/api/admin/vendor-orders/:id/confirmation` | POST | Owner/Admin/Receptionist approves charges and generates a manual WhatsApp click-to-chat message. It never claims delivery. |
| `/api/admin/vendor-orders/:id/communication` | POST | Record WhatsApp/call/note outcomes. |
| `/api/admin/vendor-orders/:id/dispatch` | POST | Owner/Admin/Receptionist moves a confirmed order to Ready for dispatch with version protection. |
| `/api/admin/vendor-orders/:id/convert` | POST | Converts a ready order exactly once into the existing shipment and status-history engine. |

Responses omit private customer addresses and contacts from the public confirmation projection. Confirmation pages use `no-store` and `no-referrer`; opening a link does not confirm an order.

## Database

`migrations/0007_vendor_fulfilment_core.sql` is additive only. It creates vendor accounts/memberships/invitations, orders/items/history/communications, confirmation tokens and import batches, with indexes, foreign keys, idempotency constraints and append-only triggers. It does not create a finance ledger or payout tables and has not been applied remotely.

SHA-256: `D341D9363B1AE9D060489B6156A10306D09AF361EA929D6D6A322C2E8B05675F`

## Local verification

The complete regression suite passes 111/111. Fresh local Wrangler D1 applied migrations 0001–0007 successfully and verified all nine vendor tables. A local Pages Functions smoke run returned the public page and confirmation shell as HTTP 200 and returned `{ "available": false }` from the vendor readiness gate with production-like vendor configuration absent. No remote migration, production record or deployment was changed.

## Release prerequisites

Before production release, review migration 0007 and its hash, create a fresh D1 recovery bookmark, apply only 0007 to the verified production database, configure the vendor secrets/host gate, provision the first vendor through the Owner workflow, and run a synthetic end-to-end pilot. Public vendor registration must remain disabled; the public Login selector only shows Vendor Portal when the readiness gate returns `available: true`.
