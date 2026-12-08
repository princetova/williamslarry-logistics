# Phase 6A — Operational Dispatch and Real-World Delivery Readiness

## Audit result

The production baseline already contains the shipment lifecycle, Cloudflare
Access role separation, assignment and acknowledgement concurrency controls,
field-worker status/issue endpoints, public tracking projection, admin issue
monitoring and append-only audit records. Those paths were preserved.

The missing operational pieces were:

1. Durable storage for unauthenticated website enquiries. The existing `/api/enquiry`
   endpoint notified the company but did not create an admin queue record.
2. Immutable staff registration numbers for dispatch identification.

This checkpoint adds only those gaps. It does not create customer accounts,
change Access policy, add GPS tracking, or alter the public website design.

## Additive migration 0006

`migrations/0006_operational_dispatch.sql` adds:

- `staff_accounts.registration_number` with a partial unique index and an
  immutable database trigger.
- `staff_registration_sequences`, keyed by the Africa/Lagos calendar year.
- `guest_delivery_requests` with notification state, optimistic versioning and
  an optional converted shipment reference.
- Append-only `guest_delivery_request_history` plus indexes and protection
  triggers.

The migration contains no destructive statements. It is local-only in this
checkpoint and has not been applied remotely.

## API contract changes

### Staff identity and directory

- `GET /api/staff/me` now includes `staff.registrationNumber` when migration
  0006 is present. Access authentication remains mandatory; the number is not
  an authentication credential.
- `POST /api/staff/identify` accepts `{ "registrationNumber": "WI/LA/YY/NNN" }`
  only after Staff Cloudflare Access authentication. The server compares the
  submitted number with the authenticated worker's immutable number and returns
  `{ "ok": true, "identified": true, "registrationNumber": "..." }` on a
  match. Mismatches return a generic `422`; no public lookup is performed.
- `GET /api/admin/staff?q=` searches display name, email and registration
  number. Responses include `registrationNumber` for issued accounts.
- `GET /api/admin/dispatch/workers?q=` searches active Field Staff by name or
  registration number and includes the registration number in each worker
  summary.
- `POST /api/admin/staff` allocates `WI/LA/YY/NNN` using the Africa/Lagos year.
  Sequence allocation is concurrency-safe, numbers are never reused, and the
  999-per-year ceiling returns `409`.

### Guest quote queue

`POST /api/enquiry` keeps the existing validation, rate limiting, email and
WhatsApp behavior. When migration 0006 and `SHIPMENTS_DB` are available, a
validated guest request is durably recorded before provider calls. Provider
statuses are recorded as `Submitted` when at least one notification is
accepted, or `Notification failed` when both fail. Repeated requests remain
idempotent and are not resent.

The existing protected admin request routes now include guest rows with
`source: "guest"` and `formSource: "quote" | "contact"` while retaining the
existing customer rows with `source: "customer"`:

- `GET /api/admin/customer-requests?status=Submitted&limit=20&offset=0`
- `POST /api/admin/customer-requests/{id}/status` with
  `{ "status": "Accepted" | "Declined", "expectedVersion": n }`
- `POST /api/admin/customer-requests/{id}/convert` with
  `{ "expectedVersion": n, "originPublic": "...", "destinationPublic": "...", "publicItemSummary": "...", "estimatedDeliveryDate": "YYYY-MM-DD", "publicNote": "..." }`

Guest conversion creates exactly one `Registered` shipment, initial public
history and an administrative audit record. It does not create an authenticated
customer link or require customer registration. Optimistic versions prevent a
duplicate conversion.

## Physical demonstration checklist

1. Provision the designated Field Staff Access identity through the existing
   Cloudflare Access process and create its active account through the Owner
   Staff Management form. Record the issued registration number securely.
2. Submit one real quote through the public form; wait for the company email
   acceptance and complete the manual WhatsApp handoff if desired.
3. An Owner, Admin or Receptionist reviews the guest request in the protected admin
   queue, confirms price/coverage with the customer, accepts it, and converts
   it to a shipment.
4. Assign the shipment to the designated worker and record the tracking
   reference. The worker signs in through Staff Access, acknowledges the
   assignment, then submits server-confirmed progress and any delay/issue.
5. The customer follows the public tracking link. Do not enter private
   addresses or staff contact details into public fields.
6. Mark delivery complete only after the server accepts the final status.

No production records, migration, Access policy or deployment is changed by
this checkpoint. A one-time arrival location confirmation remains a future,
explicit-permission feature; continuous GPS is intentionally out of scope.
