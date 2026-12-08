# Phase 7 enterprise UI refurbishment

This branch contains the local Phase 7 visual and usability checkpoint. It keeps the existing Pages Functions, D1 schema, Cloudflare Access enforcement, notification APIs and operational workflows unchanged.

## Included

- A black, white, electric-blue and yellow executive command-centre layer with responsive KPI, analytics, operations and audit timeline presentation.
- Server-provided analytics only, with an accessible table fallback beneath each visual chart.
- Reduced-motion-safe transitions, keyboard focus states and minimum touch targets for notification controls.
- Explicit active-staff versus authorized-archive views. Archived duplicate records are hidden from the ordinary directory and remain available through the separately labelled archive view.
- Cache-busted notification assets and an explicit SVG bell so stale portal bundles cannot silently restore the old diamond treatment.
- Shared brand tokens and responsive overrides for Admin, Staff, Vendor and CEO shells, while retaining the established Customer Portal layout.

## Deliberate limitations

- No migration, D1 write, Access policy or production configuration is included.
- Persistent profile-picture upload is not enabled in this checkpoint. The current portals have no approved profile-image storage contract or retention policy. A future additive migration plus R2/object-storage and authorization review is required before accepting uploads; no local-only preview is presented as a saved profile.
- Authenticated visual acceptance still requires legitimate Owner/CEO, Receptionist, Staff and Vendor sessions. Unauthenticated production checks must continue to fail closed; no synthetic credential bypass is used.

## Review and release gate

Run `npm test`, JavaScript syntax checks and `git diff --check` before review. This branch is suitable for stakeholder visual review. Do not merge or deploy the full refurbishment until authenticated desktop/tablet/mobile acceptance is approved.
