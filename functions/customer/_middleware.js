import {assertCustomerOrigin, assertCustomerPortalSchema, customerAuthConfig, customerSession} from '../_lib/customer-auth.js';

export async function onRequest({request, env, next}) {
  const path = new URL(request.url).pathname;
  if (path === '/customer/login/' || path.startsWith('/customer/login/') || path === '/customer/verify-email/' || path.startsWith('/customer/verify-email/')) {
    try {
      customerAuthConfig(env, request.url);
      await assertCustomerPortalSchema(env.SHIPMENTS_DB);
      return next();
    } catch {
      return new Response(null, {status: 302, headers: {location: '/', 'cache-control': 'no-store'}});
    }
  }
  try {
    const config = customerAuthConfig(env, request.url);
    assertCustomerOrigin(request, config.hosts);
    await customerSession(env, request);
    return next();
  } catch {
    return new Response(null, {status: 302, headers: {location: '/customer/login/', 'cache-control': 'no-store'}});
  }
}
