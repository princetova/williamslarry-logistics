import {requireAdminSameOrigin, verifyAdminRequest} from '../../_lib/admin-auth.js';
import {requireShipmentsDatabase} from '../../_lib/shipments.js';
import {responseForError} from '../../_lib/http.js';
import {resolveCeoIdentity} from '../../_lib/ceo-auth.js';

export async function onRequest(context) {
  if (new URL(context.request.url).pathname.endsWith('/status')) return context.next();
  try {
    requireAdminSameOrigin(context.request);
    const identity = await verifyAdminRequest(context.request, context.env);
    context.data.admin = identity;
    context.data.executive = await resolveCeoIdentity(requireShipmentsDatabase(context.env), identity, context.env);
    if (context.data.executive.staff) context.data.staff = context.data.executive.staff;
    return await context.next();
  } catch (caught) {
    return responseForError(caught, 'C.E.O. API authentication');
  }
}
