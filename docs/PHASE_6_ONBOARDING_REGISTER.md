# Phase 6 onboarding register

This is the canonical pending-account record. It contains no credentials and does
not provision an account or change Cloudflare Access membership by itself.

## Administrative Admin

- Full name: THOMPSON OSAKA CHIAMAKA
- Email: `thompsonosakachiamaka@gmail.com`
- Role: `Admin`
- Status: Pending verified Access identity and Owner-created staff account

The previously supplied address `osakathompsonchiamaka@gmail.com` is incorrect.
It must not be added to the Admin Access policy, used for identity lookup, or
provisioned as a staff account.

## Secure activation sequence

1. Add only `thompsonosakachiamaka@gmail.com` to the approved Admin Access
   application; do not add it to Staff Access.
2. Have the named person complete a normal sign-in on the protected production
   hostname.
3. Resolve the immutable Access `sub` server-side from the signed Access JWT.
   Never substitute the email address for the subject and never request a token
   or cookie in chat.
4. The existing Owner creates the account through the Owner-only staff workflow
   with role `Admin`, the corrected email, approved display name and verified
   subject.
5. Confirm `/api/admin/me` and the Admin Portal before any operational use.

No production account, Access membership, database record or deployment was
changed by this document update.
