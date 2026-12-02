import {createCustomerAuth, customerAuthConfig, assertCustomerOrigin, assertCustomerPortalSchema, hashVerificationToken} from '../../_lib/customer-auth.js';
import {error, responseForError} from '../../_lib/http.js';

function noStore(response) {
  const headers = new Headers(response.headers);
  if (typeof response.headers.getSetCookie === 'function') {
    const cookies = response.headers.getSetCookie();
    if (cookies.length) {
      headers.delete('set-cookie');
      for (const cookie of cookies) headers.append('set-cookie', cookie);
    }
  }
  headers.set('cache-control', 'no-store');
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}

export async function onRequest({request, env}) {
  try {
    const config = customerAuthConfig(env, request.url);
    assertCustomerOrigin(request, config.hosts);
    await assertCustomerPortalSchema(env.SHIPMENTS_DB);
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/api/customer-auth/verify-email') {
      const token = url.searchParams.get('token') || '';
      if (!token || token.length > 4096) {
        return noStore(Response.redirect(new URL('/customer/verify-email/?error=INVALID_TOKEN', config.baseUrl), 302));
      }
      const now = Date.now();
      const tokenHash = await hashVerificationToken(token);
      const consumed = await env.SHIPMENTS_DB.prepare(`UPDATE customer_email_verification_tokens
        SET consumed_at = ?
        WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?
          AND user_id IN (SELECT id FROM user WHERE emailVerified = 0)
        RETURNING user_id`).bind(now, tokenHash, now).first();
      if (!consumed?.user_id) {
        return noStore(Response.redirect(new URL('/customer/verify-email/?error=INVALID_TOKEN', config.baseUrl), 302));
      }
    }
    return noStore(await createCustomerAuth(env, request.url).handler(request));
  } catch (caught) {
    if (caught?.status) return error(caught.status, caught.message);
    return responseForError(caught, 'Customer authentication');
  }
}
