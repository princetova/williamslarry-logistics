import {assertVendorOrigin, vendorAuthConfig} from '../../_lib/vendor-auth.js';
import {error, json, methodNotAllowed, readJson, responseForError} from '../../_lib/http.js';
import {getCustomerConfirmation, respondToCustomerConfirmation} from '../../_lib/vendor-orders.js';

function noStore(response) {
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'no-store');
  headers.set('referrer-policy', 'no-referrer');
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}

export async function onRequestGet({request, env, params}) {
  try {
    vendorAuthConfig(env, request.url);
    return noStore(json(200, {ok: true, confirmation: await getCustomerConfirmation(env.SHIPMENTS_DB, params.token)}));
  } catch (caught) {
    if (caught?.status) return noStore(error(caught.status, caught.message));
    return noStore(responseForError(caught, 'Get customer order confirmation'));
  }
}

export async function onRequestPost({request, env, params}) {
  try {
    const config = vendorAuthConfig(env, request.url);
    assertVendorOrigin(request, config.hosts);
    const body = await readJson(request, 2_000);
    const result = await respondToCustomerConfirmation(env.SHIPMENTS_DB, params.token, body.action, body.note || '');
    return noStore(json(200, {ok: true, status: result.status}));
  } catch (caught) {
    if (caught?.status) return noStore(error(caught.status, caught.message));
    return noStore(responseForError(caught, 'Respond to customer order confirmation'));
  }
}

export function onRequest() { return methodNotAllowed('GET, POST'); }
