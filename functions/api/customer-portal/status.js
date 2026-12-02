import {assertCustomerPortalSchema, customerAuthConfig} from '../../_lib/customer-auth.js';
import {json} from '../../_lib/http.js';

export async function onRequestGet({request, env}) {
  try {
    customerAuthConfig(env, request.url);
    await assertCustomerPortalSchema(env.SHIPMENTS_DB);
    return json(200, {available: true});
  } catch {
    return json(200, {available: false});
  }
}
