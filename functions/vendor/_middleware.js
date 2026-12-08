import {assertVendorOrigin, vendorAuthConfig, vendorSession} from '../_lib/vendor-auth.js';
import {secureAdminResponse} from '../_lib/admin-shell.js';

export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  if (path === '/vendor/activate/' || path.startsWith('/vendor/activate/') || path === '/vendor/login/' || path.startsWith('/vendor/login/')) {
    try { const config=vendorAuthConfig(context.env,context.request.url); assertVendorOrigin(context.request,config.hosts); return secureAdminResponse(await context.next()); }
    catch { return secureAdminResponse(new Response(null,{status:302,headers:{location:'/', 'cache-control':'no-store'}})); }
  }
  try { const session=await vendorSession(context.env,context.request); assertVendorOrigin(context.request,session.config.hosts); context.data.vendor=session.member; context.data.vendorUser=session.user; return secureAdminResponse(await context.next()); }
  catch { return secureAdminResponse(new Response(null,{status:302,headers:{location:'/vendor/login/', 'cache-control':'no-store'}})); }
}
