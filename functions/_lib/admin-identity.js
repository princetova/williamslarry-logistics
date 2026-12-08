import {resolveCeoIdentity} from './ceo-auth.js';
import {resolveStaffIdentity} from './authorization.js';

/** Resolve Admin Access to an operational staff or immutable CEO actor. */
export async function resolveAdminActor(db, accessIdentity, env) {
  try {
    return await resolveStaffIdentity(db, accessIdentity);
  } catch (caught) {
    if (String(env.CEO_AUTH_MODE || '').trim().toLowerCase() !== 'executive' || caught?.status !== 403) throw caught;
    return await resolveCeoIdentity(db, accessIdentity, env);
  }
}
