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
    if (request.method === 'POST' && url.pathname === '/api/customer-auth/sign-up/email') {
      const body = await request.clone().json().catch(() => null);
      const email = String(body?.email || '').trim().toLowerCase();
      const blocked = config.registrationMode === 'disabled' ||
        (config.registrationMode === 'allowlist' && !config.registrationAllowlist.includes(email));
      if (blocked) return noStore(error(403, 'Customer registration is temporarily unavailable.'));
    }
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
    const auth = createCustomerAuth(env, request.url);
    const response = await auth.handler(request.clone());
    if (request.method === 'POST' && url.pathname === '/api/customer-auth/sign-up/email' && response.status === 422) {
      const failure = await response.clone().json().catch(() => null);
      if (failure?.code === 'FAILED_TO_CREATE_USER') {
        const body = await request.clone().json().catch(() => null);
        const email = String(body?.email || '').trim().toLowerCase();
        if (email) {
          // Concurrent duplicate registrations can both pass Better Auth's
          // existence check before the unique index wins. Return its normal
          // generic duplicate response only when a credential account now
          // exists; do not mask other database or validation failures.
          for (let attempt = 0; attempt < 5; attempt++) {
            const existing = await env.SHIPMENTS_DB.prepare(`SELECT u.id FROM user u
              JOIN account a ON a.userId = u.id AND a.providerId = 'credential' AND a.password IS NOT NULL
              WHERE lower(u.email) = ? LIMIT 1`).bind(email).first();
            if (existing?.id) return noStore(await auth.handler(request.clone()));
            if (attempt < 4) await new Promise(resolve => setTimeout(resolve, 10));
          }
        }
      }
    }
    return noStore(response);
  } catch (caught) {
    if (caught?.status) return error(caught.status, caught.message);
    return responseForError(caught, 'Customer authentication');
  }
}
