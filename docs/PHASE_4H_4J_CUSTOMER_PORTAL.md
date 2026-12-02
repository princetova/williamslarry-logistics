# Phase 4H–4J: Unified Portal and Customer Accounts

## Status

Local implementation only. Migration `0005_customer_auth_portal.sql` has **not** been applied remotely. No production secrets, records, Access policies or Pages deployments were changed.

Phase 4E–4F is the current branch base at `0ba7c331808f77b6029d8ba10348f576913a69da`. The latest `origin/main` could not be fetched in this environment, so its current production inclusion remains unconfirmed.

## Architecture

- Cloudflare Pages Functions remain the API/runtime layer; `SHIPMENTS_DB` remains the only database binding.
- Better Auth `1.6.35` handles customer email/password registration, verification, sign-in, sign-out, sessions and password recovery. It uses the D1 binding directly and the existing Resend account for account email. No social login, paid identity product, WhatsApp API or client-side password/authentication implementation is added.
- Better Auth customer identities live in `user`, `session`, `account`, `verification` and `rateLimit`. Company identities remain in `staff_accounts` behind Cloudflare Access. Customer sessions cannot satisfy Admin or Staff Access JWT checks.
- Customer Portal APIs and assets are same-origin and return no-store responses. `/customer/` is session- and email-verification-protected; `/customer/login/` is withheld until both configuration and the migration schema are ready.
- The public Login selector always retains Admin, Staff and guest tracking. It adds Customer Portal only when the server readiness endpoint confirms auth configuration and the required customer schema.
- Shipment ownership is linked only after email verification and a sender/receiver email match, or from a customer delivery request converted by authorized staff. Knowing a tracking reference alone never grants account access.
- Enquiries are not shipments. The customer request remains pending company review until Owner/Receptionist acceptance and explicit shipment conversion.

## Local database changes

Migration `0005_customer_auth_portal.sql` creates the Better Auth tables, customer profiles and addresses, customer delivery requests and append-only request history, customer/shipment links, notifications, customer audit records, privacy indexes and notification/link triggers. It adds private sender/receiver email columns to shipments. It does not modify existing production records and has not been applied remotely.

Apply locally with Wrangler 4.168.0 and the short persistence path used in verification:

```powershell
node 'C:\Users\HP\Documents\Codex\wll-wrangler-cache\node_modules\wrangler\bin\wrangler.js' d1 migrations apply wll-shipments --local --config wrangler.local.jsonc --persist-to 'C:\Users\HP\Documents\Codex\wll-d1-4h-smoke'
```

`wrangler.local.jsonc` intentionally uses the fake local-only UUID `11111111-1111-1111-1111-111111111111`; never use this file with `--remote`.

## API contracts

Customer-auth endpoints are served by Better Auth under `/api/customer-auth/*` and require same-origin mutation requests. JSON API responses use `Cache-Control: no-store`.

| Endpoint | Contract |
|---|---|
| `GET /api/customer-portal/status` | `{available:boolean}`; false unless all auth settings and the migration schema are ready. |
| `GET /api/customer/me` | `{ok:true, customer:{id,name,email,emailVerified}}`. |
| `GET /api/customer/dashboard` | `{ok:true, statistics:{activeDeliveries,pendingRequests,completedDeliveries}, recentActivity:[...], notifications:[...]}`. All counts and rows are scoped to the signed-in customer. |
| `GET /api/customer/shipments?limit=20&offset=0` | `{ok:true, items:[{trackingNumber,origin,destination,itemSummary,currentStatus,estimatedDeliveryDate,updatedAt,relationship}], page:{limit,offset,hasMore}}`. |
| `GET /api/customer/shipments/{trackingNumber}` | `{ok:true, shipment:{trackingNumber,origin,destination,itemSummary,currentStatus,estimatedDeliveryDate,createdAt,updatedAt,history:[{status,location,note,occurredAt}]}}`. Private contact details, addresses and notes are omitted. Unlinked references return 404. |
| `POST /api/customer/shipments/claim` | Body `{trackingNumber}`. Returns the same generic 202 message whether the reference exists or an email matched; rate limited per customer. A link is created only when the verified account email exactly matches the stored sender or receiver email. |
| `GET /api/customer/requests?limit=20&offset=0` | Account-scoped request page with reference, status, service and timestamps. |
| `POST /api/customer/requests` | `{sender,sender_email,sender_phone,pickup,receiver,receiver_email,receiver_phone,destination,items,service,notes,idempotencyKey}`. Sender name/email must match the signed-in account. Existing enquiry validation runs before persistence/provider calls. Success requires the existing email endpoint to return a valid accepted reference; otherwise the request is marked failed and no success is reported. WhatsApp handoff remains client-side and asks the customer to manually send. |
| `GET /api/customer/profile` | `{ok:true,profile:{accountType,businessName,phone,version,createdAt,updatedAt}}`; returns an individual default before first save. |
| `PATCH /api/customer/profile` | `{accountType:'individual'|'business',businessName,phone}`. |
| `GET /api/customer/addresses?limit=20&offset=0` | Account-scoped saved addresses and page metadata. |
| `POST /api/customer/addresses` | `{label,contactName,phone,addressLine,city,region,postalCode,country,isDefault}`. |
| `PATCH /api/customer/addresses/{id}` | The address fields above plus the current integer `version`; stale updates return 409. |
| `DELETE /api/customer/addresses/{id}?version=N` | Deletes only the current version belonging to the signed-in account. |
| `GET /api/customer/notifications?limit=20&offset=0` | Account-scoped shipment and delivery-request notifications. |
| `POST /api/customer/notifications/{id}/read` | Marks only the signed-in customer’s notification read. |

Admin request review remains behind the existing Admin Access and server-side Owner/Receptionist permissions:

| Endpoint | Contract |
|---|---|
| `GET /api/admin/customer-requests?status=Submitted&limit=20&offset=0` | Paged requests for review. Customer contacts are available only to authenticated Owner/Receptionist staff. |
| `POST /api/admin/customer-requests/{id}/status` | `{status:'Accepted'|'Declined',expectedVersion}`. Concurrency conflicts return 409. |
| `POST /api/admin/customer-requests/{id}/convert` | `{expectedVersion,originPublic,destinationPublic,publicItemSummary,estimatedDeliveryDate,publicNote}`. Creates the shipment, initial status, assignment/audit linkage and customer account link atomically; only an accepted current request can convert. |

Errors use `{ok:false,message}`. Protected customer pages redirect to `/customer/login/` when signed out; API authorization failures remain JSON.

## Required production runtime configuration (not set by this change)

After a separate reviewed migration and release approval:

- Confirm production `SHIPMENTS_DB` binding and Pages compatibility flag `nodejs_compat`.
- Set encrypted `CUSTOMER_AUTH_SECRET` to a newly generated random secret of at least 32 characters.
- Set `CUSTOMER_AUTH_BASE_URL=https://williamslarrylogistics.com` and `CUSTOMER_ALLOWED_HOSTS=williamslarrylogistics.com` for the canonical host only; redirect aliases at the edge.
- Set `CUSTOMER_PORTAL_ENABLED=true` only after migration 0005 and live email verification/reset testing.
- Reuse the existing verified `RESEND_API_KEY`, `EMAIL_FROM`, and `EMAIL_ENABLED=true`. Customer verification/recovery messages consume the existing Resend account usage; there is no extra provider subscription in this implementation.
- Test registration, verification, reset, customer linking and request email end-to-end in production only with synthetic data and after owner approval.

Do not turn the readiness flag on until the schema and mail configuration pass. Pages preview and `pages.dev` hosts are rejected for customer auth.

## Verification record

- Full `npm test`: 96 passing after final implementation and UI verification.
- Better Auth lifecycle tests: registration, generic duplicate signup, email verification, verified sign-in, secure session cookie, no-store auth response, same-origin guard, unknown-account recovery, password reset, session revocation and sign-out.
- API tests: customer data isolation, verified-email claim without enumeration, request email acceptance and pending review, atomic shipment conversion, append-only request history, address optimistic concurrency and protection of current default address.
- Wrangler local D1: migrations 0001–0005 applied to a fresh isolated local database; synthetic shipment workflow exercised through registration, email link trigger, assignment, acknowledgement, progress, issue, public status notifications, delivery, unassignment and audit verification.
- Local Wrangler Pages Functions runtime is now verified after moving the working copy to a short isolated path and allowing esbuild to bundle there; see the final verification section below.

## Known limitations before release

- No production migration, Access/Pages configuration, deployment, Git push or production smoke test was performed.
- The latest production branch and Phase 4E–4F live acceptance are not verified from this network session.
- Desktop and mobile screenshots now include the authenticated customer portal screens and the server-backed Login selector; see the final verification section below.
- Account deletion and in-session password change are not part of the current contract; recovery by email is supported.
- External shipment status email is not added. In-portal shipment notifications are generated in D1; the existing enquiry email and WhatsApp handoff remain intact.

## Final verification — 2026-12-02

- Better Auth 1.6.35 remains pinned. It is the latest 1.6 release observed in the official release feed; 1.7.x is newer. The verified current advisories published fixes in 1.7.16 for conditional features including OAuth email verification, email OTP, admin/phone, and email-change flows. This application enables none of those plugins/features; email change and deletion are explicitly disabled. It also does not use `secondaryStorage` or cookie session cache. This is a feature-scoped assessment, not a claim of 1.6 LTS support. Do not upgrade without reviewing 1.7 migrations and D1 compatibility.
- D1 is an official Better Auth adapter. D1 lacks interactive transactions; Better Auth uses D1 batch operations. With `revokeSessionsOnPasswordReset`, a D1 write failure after token/session invalidation can leave the prior password active while sessions have been revoked; the customer must request a new reset link.
- Added table `customer_email_verification_tokens` stores SHA-256 token digests with a one-hour expiry. A same-origin Pages Function atomically consumes the digest once, then Better Auth verifies the signed token. The email uses a URL fragment and requires an explicit confirm click so scanners and passive page loads do not consume the link. Replay is rejected. Password reset is one-use, one-hour and revokes sessions.
- `0005_customer_auth_portal.sql` adds 14 tables, 18 indexes, 10 triggers and two default-empty shipment email columns. No destructive SQL is present (`DROP`, `DELETE` or `UPDATE` absent). Existing populated migrations 0001–0004 data preservation passed local testing. Backward-compatible shipment inserts remain valid due to the empty defaults. Production migration 0005 remains unapplied.
- Full regression suite: 96/96. Actual Wrangler 4.168.0 Pages Functions and local D1: 18 HTTP checks passed, including registration, scanner-safe verification, replay rejection, login/logout, reset and session revocation/expiry, profile, addresses, delivery request with mock email accepted, shipment ownership claim and privacy, notifications, CSRF and Admin/Staff isolation. Synthetic local email was captured by a local mock; no real Resend request was made.
- Desktop and mobile screenshots for all 12 requested states are in `C:\Users\HP\Documents\Codex\wll-phase4hj-customer-screenshots-20261202`. Browser checks found no horizontal overflow; reduced motion reports `0s` animation duration. Tablet-specific screenshots were not captured.
- Interactive local preview: `https://127.0.0.1:8788` (local certificate exception may be needed); local synthetic email only. It runs with a disposable local D1 and mock mailer, not production credentials.
- Resend currently lists the free tier as 3,000 transactional emails/month and 100/day. Existing enquiry emails and new customer verification/reset/notice emails share that quota; do not enable paid overage without owner approval. See [Resend pricing](https://resend.com/pricing).
- GitHub fetch failed (`github.com:443` could not connect), so production `main` is not freshly verified. This implementation is checkpointed locally on the dedicated feature branch. Before any release, fetch current production `main` and confirm Phase 4E–4F is present. Do not push or deploy until production configuration and migration 0005 are separately approved.
