# Phase 4E–4F — Integrated Logistics Experience

## Scope

This release adds a public Login selector, a field-worker interface and a real public tracking experience, and adds manual tracking-link sharing to the existing Admin Portal. It reuses the existing Pages Functions APIs, Cloudflare Access and D1 schema. It creates no customer login, new authentication flow or migration.

## Portal entry points

The shared public navigation on Home, About, Services, Contact and Track Shipment offers **Admin Portal** (`/admin/`) and **Staff Portal** (`/staff/`). Both are protected by the existing Cloudflare Access and Pages Functions controls. The selector does not authenticate users; Access remains the only sign-in mechanism. The server continues to enforce Owner/Admin/Receptionist versus Field Staff roles.

## Staff Portal API contract

All endpoints are same-origin, use Access session credentials, and return `Cache-Control: no-store`. No access token is read or persisted by the frontend.

| Method and path | Purpose |
| --- | --- |
| `GET /api/staff/me` | Verify the active Field Staff identity. |
| `GET /api/staff/stats` | Assigned-shipment counts, acknowledgement count, status distribution, unresolved issue count, and recent activity. |
| `GET /api/staff/deliveries?page=1&limit=10&status=&q=` | Paginated current assignments. Search/filter are optional. |
| `GET /api/staff/deliveries/{trackingNumber}` | Current assigned shipment detail, required operational contacts, acknowledgement state, allowed next statuses, customer-visible history and issue reports. Server denies a shipment no longer assigned to this worker. |
| `POST /api/staff/deliveries/{trackingNumber}/acknowledge` | Acknowledge current assignment. JSON: `{ "expectedVersion": 2 }`. |
| `POST /api/staff/deliveries/{trackingNumber}/status` | Apply an allowed next status. JSON: `{ "status": "Picked up", "expectedVersion": 3, "publicLocation": "Owerri, Imo State", "publicNote": "Collected for delivery." }`. Only supplied public fields are sent. |
| `POST /api/staff/deliveries/{trackingNumber}/issues` | Report `Delivery issue` or `Delay`. JSON: `{ "type": "Delay", "operationalNote": "...", "publicLocation": "...", "publicNote": "...", "expectedVersion": 4 }`. Delay requires a public location and note. |

The stats response retains existing fields and adds:

```json
{
  "ok": true,
  "stats": {
    "total": 2,
    "awaitingAcknowledgement": 1,
    "reportedDeliveryIssues": 1,
    "recentActivity": [
      {"type":"status","trackingNumber":"WLL-…","status":"In transit","location":"Owerri, Imo State","note":"Shipment is moving.","occurredAt":"2026-11-30T10:00:00.000Z"}
    ]
  }
}
```

`reportedDeliveryIssues` counts unresolved reports only for shipments currently assigned to the authenticated worker. `recentActivity` is capped at eight status/issue events and contains only customer-safe location/note data. Reassignment immediately removes the shipment and its activity from the former worker’s scope. The API does not return internal operational issue notes in dashboard activity; those remain visible only in the assigned shipment detail endpoint while that assignment is current.

Mutations use optimistic `expectedVersion` checks. A `409` means another update won; reload detail and review before retrying. A `403` clears private client state and requires reauthentication/reload. The frontend reports success only after a successful API response.

## Public tracking contract

The public page calls the existing `GET /api/tracking/{trackingNumber}` endpoint. It validates the WLL reference format, supports `/track-shipment.html?tracking=WLL-…`, uses `cache: no-store`, sends no credentials, and respects API `404`, `422`, `429` (including `Retry-After`) and service errors. Refresh is manual or periodic while the page is visible and online.

The page renders only the endpoint’s public projection: tracking reference, public origin and destination summaries, public item summary, current status, estimated delivery and actual recorded public history (`status`, `location`, `note`, `occurredAt`). It never fabricates missing milestones or reads administrative/contact fields.

## Admin sharing

Shipment detail provides copy-reference, copy-customer-link and WhatsApp-share actions. The WhatsApp action opens a prefilled message to the user’s chosen contact; it does not send automatically. Shared content is limited to company name, tracking reference and public tracking URL. The existing Phase 4D.1 post-email-acceptance enquiry handoff and Phase 4D.2 Customer Care entry points remain separate.

## Local verification

Run `npm test` for the complete regression suite. `tests/phase4ef-experience.test.js` adds route, endpoint, privacy and frontend contract assertions plus a local SQLite-backed create → assign → acknowledge → progress → delay → public tracking workflow using migrations 0001–0004. This function-level test is distinct from the Wrangler D1 verification below.

### Wrangler D1 verification (local only)

Wrangler 4.168.0 successfully applied migrations 0001–0004 to a separate short-path local D1 store using `--local` and `--persist-to`. A synthetic Wrangler D1 workflow then verified a random WLL reference, shipment registration, field-worker assignment and acknowledgement, status progress, delay issue and public projection, delivery through `Delivered`, unassignment, former-worker assignment count of zero, and ten corresponding audit records. The final record had version 10, seven append-only status-history entries, two assignment-history entries, one acknowledgement and one issue. The public SQL projection contained only public summaries and tracking fields. No production D1 command or migration was run.

Wrangler 4.45.0 crashed its Workers runtime on the installed Node 26 runtime; Wrangler 4.168.0 was compatible when given a short persistence path. No app configuration or behavior was changed to address this local-tool limitation.

## Limits

Staff require Cloudflare Access and an active Field Staff D1 account before the portal displays operational data. The interface cannot verify production Access policies or live customer email/WhatsApp behavior from local tests. Font files for Power Grotesk/Atyp were not introduced; the existing system font stack remains in use. No GPS, finance, customer accounts or proof-of-delivery files are included.
