# Phase 6X.2 — separate C.E.O. authority (local preparation)

This branch prepares a separate, additive C.E.O. identity without changing the
existing technical Owner account. Migration `0011_executive_authority.sql`
creates an `executive_identities` table whose `access_subject` is immutable and
must come from the C.E.O.'s verified Cloudflare Access JWT. It creates no rows.

`CEO_AUTH_MODE` controls the transition:

- unset (the current production default): the existing active `Owner` remains
  the C.E.O. gate, so the deployed portal is unchanged;
- `executive`: `/ceo` and `/api/ceo/*` require an active row in
  `executive_identities` matching the exact Access subject.

The business identity to enroll is **WILLIAMS OKORO ONYEDIKACHI**
(`williamslarrychristy@gmail.com`). The immutable subject must be obtained by
the business C.E.O. signing into the configured Admin Access application; it
must never be guessed or replaced with an email address. After the JWT subject
is verified, the Owner-only staff workflow or an explicitly reviewed bootstrap
operation may insert the single row and audit it.

The approved authority boundary is now explicit locally:

- The C.E.O. identity receives executive oversight and the only settlement and
  financial-adjustment approval endpoints (`/api/ceo/financial/*`).
- The Technical Owner retains staff management, operational administration,
  financial reporting, reconciliation and preparation, but no longer has the
  `finance.approve` permission and cannot approve a settlement or adjustment.
- The financial mutation middleware is fail-closed unless
  `FINANCIAL_OPERATIONS_ENABLED=true`; production remains disabled until the
  authenticated business acceptance is complete.

Approval rows reference `executive_identities` separately from
`staff_accounts`, so a technical Owner cannot impersonate or silently replace
the C.E.O. authority.

No production migration, account, Access-policy change or portal enablement is
included in this checkpoint.
