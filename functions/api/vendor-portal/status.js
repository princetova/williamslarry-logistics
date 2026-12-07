import {vendorAuthConfig} from '../../_lib/vendor-auth.js';
import {json} from '../../_lib/http.js';

export async function onRequestGet({request, env}) {
  try {
    vendorAuthConfig(env, request.url);
    const table = await env.SHIPMENTS_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='vendor_accounts'").first();
    return json(200, {available: table?.name === 'vendor_accounts'});
  } catch { return json(200, {available: false}); }
}
