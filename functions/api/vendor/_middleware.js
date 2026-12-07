import {assertVendorOrigin, vendorSession} from '../../_lib/vendor-auth.js';
import {error} from '../../_lib/http.js';

export async function onRequest({request, env, data, next}) {
  try {
    const session = await vendorSession(env, request);
    assertVendorOrigin(request, session.config.hosts);
    data.vendor = session.member;
    data.vendorUser = session.user;
    data.vendorSession = session.session;
    return await next();
  } catch (caught) {
    const status = Number(caught?.status) || 500;
    return error(status, status === 500 ? 'Vendor services are temporarily unavailable.' : caught.message);
  }
}
