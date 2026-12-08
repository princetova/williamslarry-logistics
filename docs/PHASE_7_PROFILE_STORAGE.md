# Phase 7 profile-image storage approval

## Proposed production resources

- Private Cloudflare R2 bucket: `wll-profile-images` (name is a proposal only).
- Pages Functions binding: `PROFILE_IMAGES`.
- Additive D1 migration: `0013_profile_images.sql`.
- No public R2 custom domain. Images are served only through authenticated Pages Functions with `Cache-Control: private, no-store`.

Example Wrangler configuration to review and add only after approval:

```toml
[[r2_buckets]]
binding = "PROFILE_IMAGES"
bucket_name = "wll-profile-images"
```

The local implementation validates JPEG/PNG/WebP magic bytes, dimensions (128–6000px), a 2 MB limit, strips common JPEG APP1 and PNG text/EXIF chunks, stores a SHA-256 checksum and records focal position. Object keys contain a principal kind, immutable principal identifier and random UUID. Profile changes are recorded in append-only D1 audit rows.

## Cost and lifecycle

R2 is preferable to D1 for binary objects and avoids D1 size growth. Confirm the current Cloudflare R2 free-tier storage, Class A/B operations and egress allowances for the account before activation. Configure an orphan-object lifecycle rule after observing replacement/delete behavior. No paid service is activated by this branch.

## Activation gate

Review the migration, create the private bucket, bind `PROFILE_IMAGES` in each intended environment, apply migration 0013 separately, then perform authenticated Owner, CEO, Admin, Receptionist, Field Staff, Vendor and Customer upload/replace/remove tests. Until then, the UI reports storage unavailability without weakening authentication or falling back to public storage.
