import {assertCustomerOrigin, customerAuthConfig, customerSession} from '../../_lib/customer-auth.js';
import {customerDb} from '../../_lib/customer.js';
import {error} from '../../_lib/http.js';

export async function onRequest({request, env, data, next}) {
  try {
    const config = customerAuthConfig(env, request.url);
    assertCustomerOrigin(request, config.hosts);
    const session = await customerSession(env, request);
    data.customer = session.user;
    data.customerSession = session.session;
    data.customerDb = customerDb(env);
    return await next();
  } catch (caught) {
    const status = Number(caught?.status) || 500;
    return error(status, status === 500 ? 'Customer services are temporarily unavailable.' : caught.message);
  }
}
