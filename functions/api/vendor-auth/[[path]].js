import {assertVendorOrigin, createVendorAuth, vendorAuthConfig} from '../../_lib/vendor-auth.js';
import {error, responseForError} from '../../_lib/http.js';

function noStore(response) { const headers = new Headers(response.headers); headers.set('cache-control', 'no-store'); return new Response(response.body, {status: response.status, statusText: response.statusText, headers}); }

export async function onRequest({request, env}) {
  try {
    const config = vendorAuthConfig(env, request.url);
    assertVendorOrigin(request, config.hosts);
    if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/sign-up/email')) return noStore(error(403, 'Vendor registration is invitation-only.'));
    return noStore(await createVendorAuth(env, request.url).handler(request.clone()));
  } catch (caught) {
    if (caught?.status) return error(caught.status, caught.message);
    return responseForError(caught, 'Vendor authentication');
  }
}
