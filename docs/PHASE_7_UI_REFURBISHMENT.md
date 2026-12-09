# Phase 7 enterprise UI refurbishment

This branch contains the local Phase 7 visual and usability checkpoint. It keeps the existing Pages Functions, D1 schema, Cloudflare Access enforcement, notification APIs and operational workflows unchanged.

## Included

- A black, white, electric-blue and yellow executive command-centre layer with responsive KPI, analytics, operations and audit timeline presentation.
- Server-provided analytics only, with an accessible table fallback beneath each visual chart.
- Reduced-motion-safe transitions, keyboard focus states and minimum touch targets for notification controls.
- Explicit active-staff versus authorized-archive views. Archived duplicate records are hidden from the ordinary directory and remain available through the separately labelled archive view.
- Cache-busted notification assets and an explicit SVG bell so stale portal bundles cannot silently restore the old diamond treatment.
- Shared brand tokens and responsive overrides for Admin, Staff, Vendor and CEO shells, while retaining the established Customer Portal layout.
- A local-only synthetic preview server at `tools/phase7-preview.mjs` for portal review without real credentials or production data. It injects a visible synthetic-data banner and serves fixture API responses on loopback only.

## Deliberate limitations

- No migration, D1 write, Access policy or production configuration is included.
- Persistent profile-picture upload is implemented behind the additive `0013_profile_images.sql` migration and the `PROFILE_IMAGES` private R2 binding. It is intentionally not enabled in production until the migration, bucket lifecycle policy and binding are separately approved. The UI supports preview, focal-point repositioning, replace and remove; initials remain the fallback.
- Authenticated visual acceptance still requires legitimate Owner/CEO, Receptionist, Staff and Vendor sessions. Unauthenticated production checks must continue to fail closed; no synthetic credential bypass is used.

## Profile-image storage review

R2 is preferred over D1 for binary data. The proposed bucket should be private, with no public custom domain, a lifecycle rule for orphaned objects, and an application-only `PROFILE_IMAGES` binding. The object key contains only the principal kind, immutable principal identifier and a random UUID. D1 stores bounded metadata, SHA-256, focal position and an append-only profile-image audit record.

The additive migration adds two tables, one index on the metadata principal and two append-only audit triggers. It does not alter existing operational records. The R2 free tier is generally the lowest-cost option for small profile photographs, but current Cloudflare pricing and account quotas must be confirmed by the owner before production activation. No paid plan or remote migration was used here.

## Review and release gate

Run `npm test`, JavaScript syntax checks and `git diff --check` before review. This branch is suitable for stakeholder visual review. Do not merge or deploy the full refurbishment until authenticated desktop/tablet/mobile acceptance is approved.

To review locally, run `node tools/phase7-preview.mjs` and open `http://127.0.0.1:4173/ceo/` (or `/admin/`, `/staff/`, `/vendor/`, `/customer/`). The fixture is intentionally not a production substitute and does not issue authentication credentials.
