# Phase 5 SEO and business visibility audit

## Scope

This checkpoint covers technical SEO, local-search preparation and dedicated service guides. It does not change customer authentication, shipment data, Admin/Staff authorization, or the enquiry email/WhatsApp flows.

## Technical SEO findings and changes

- Public pages now have distinct descriptive titles, descriptions, canonical URLs, Open Graph metadata and runtime Twitter metadata.
- Public structured data includes the company organization, website/page context and a service `ItemList`; each service guide includes a `Service` object with a quote action.
- Added `public/sitemap.xml` for the five existing public pages and five service guides.
- Added `public/robots.txt`. Private portal shells, API routes and Functions are disallowed; the portal documents retain `noindex,nofollow`.
- Added five crawlable, hyphenated service URLs with one H1, supporting H2 sections, FAQ content, truthful image alternatives, quote links and Customer Care WhatsApp links.
- Added internal service-guide links from `services.html` and service-to-contact links with the requested service prefilled.
- Service guide images use existing repository assets and lazy loading. No new video or font dependency was introduced.
- Responsive navigation, 44px-scale controls, keyboard-visible focus and reduced-motion rules are included in the shared service-page stylesheet.

## Local SEO strategy

The current public copy supports a Nigeria-wide logistics positioning. Location-specific claims for Umuahia, Abia State or any additional city should be published only after the owner confirms actual coverage, service hours and the approved business address/service area. No address, review, rating, operating hour or location has been invented in this checkpoint.

Candidate search themes for future copy testing are: logistics company in Nigeria; logistics company in Umuahia; logistics company in Abia State; courier and parcel delivery; interstate delivery; freight transportation; and warehousing services. These should be used naturally in verified page copy and not as doorway pages or keyword stuffing.

## Google Business Profile preparation

Before publishing or editing a profile, gather the exact legal/trading name, verified phone, approved website, real address or service-area configuration, operating hours, primary/secondary categories, service list, original photographs and owner verification. Ask customers for genuine reviews; do not import or fabricate ratings.

## Verification

- `npm test`: 104/104 passing.
- JavaScript syntax checks: `public/scripts/site.js` and `public/scripts/service-pages.js` pass.
- `git diff --check`: pass.
- SEO metadata, robots, sitemap, private no-index controls, service links and structured data are covered by `tests/seo.test.js`.
- A local static preview should be used for desktop/tablet/mobile screenshots. Live production deployment is intentionally not performed in this checkpoint.

## Pilot closure and remaining authentication work

The restricted Better Auth pilot was suspended after its authorized test window: `CUSTOMER_PORTAL_ENABLED=false`, registration mode is `disabled`, the temporary allowlist was removed, three pilot sessions were revoked, and the temporary encrypted password file was removed outside Git. The approved pilot account remains. The browser runner did not complete every end-to-end assertion because of transient navigation/DNS and assertion issues; no additional password reset or verification email is authorized. A later pilot may re-run the remaining mailbox-backed checks after a reviewed release.

## Release readiness

SEO work is locally ready for review. No commit, push, Cloudflare deployment, production migration, authentication change or shipment-record mutation was performed by this checkpoint.
