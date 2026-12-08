import {requireAdminSameOrigin, verifyAdminRequest} from '../../_lib/admin-auth.js';
import {requireRole, resolveStaffIdentity} from '../../_lib/authorization.js';
import {requireShipmentsDatabase} from '../../_lib/shipments.js';
import {responseForError} from '../../_lib/http.js';

export async function onRequest(context) {
  if (new URL(context.request.url).pathname.endsWith('/status')) return context.next();
  try {
    requireAdminSameOrigin(context.request);
    const identity = await verifyAdminRequest(context.request, context.env);
    context.data.admin = identity;
    context.data.staff = await resolveStaffIdentity(requireShipmentsDatabase(context.env), identity);
    requireRole(context.data.staff, ['Owner']);
    return await context.next();
  } catch (caught) {
    return responseForError(caught, 'C.E.O. API authentication');
  }
}
