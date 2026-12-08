import {json} from '../../_lib/http.js';
import {tableExists} from '../../_lib/ceo.js';

export async function onRequestGet({env}) {
  try {
    const auditReady = Boolean(env.SHIPMENTS_DB) && await tableExists(env.SHIPMENTS_DB, 'administrative_audit_records');
    const identityReady = String(env.CEO_AUTH_MODE || '').toLowerCase() !== 'executive' || await tableExists(env.SHIPMENTS_DB, 'executive_identities');
    const available = String(env.CEO_PORTAL_ENABLED || '').toLowerCase() === 'true' && auditReady && identityReady;
    return json(200, {available});
  } catch { return json(200, {available: false}); }
}
