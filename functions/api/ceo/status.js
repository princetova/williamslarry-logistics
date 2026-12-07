import {json} from '../../_lib/http.js';
import {tableExists} from '../../_lib/ceo.js';

export async function onRequestGet({env}) {
  try {
    const available = String(env.CEO_PORTAL_ENABLED || '').toLowerCase() === 'true' && Boolean(env.SHIPMENTS_DB) && await tableExists(env.SHIPMENTS_DB, 'administrative_audit_records');
    return json(200, {available});
  } catch { return json(200, {available: false}); }
}
