import {verifyAdminRequest} from './admin-auth.js';
import {requireShipmentsDatabase} from './shipments.js';
import {secureAdminResponse} from './admin-shell.js';
import {responseForError} from './http.js';
import {resolveCeoIdentity} from './ceo-auth.js';

export async function protectCeoShell(context) {
  try {
    const identity = await verifyAdminRequest(context.request, context.env);
    context.data.admin = identity;
    context.data.executive = await resolveCeoIdentity(requireShipmentsDatabase(context.env), identity, context.env);
    if (context.data.executive.staff) context.data.staff = context.data.executive.staff;
    if (String(context.env.CEO_PORTAL_ENABLED || '').toLowerCase() !== 'true') {
      return secureAdminResponse(new Response(null, {status: 404}));
    }
    if (!['GET', 'HEAD'].includes(context.request.method.toUpperCase())) {
      return secureAdminResponse(new Response(null, {status: 405, headers: {Allow: 'GET, HEAD'}}));
    }
    return secureAdminResponse(await context.next());
  } catch (caught) {
    return secureAdminResponse(responseForError(caught, 'C.E.O. portal authentication'));
  }
}
