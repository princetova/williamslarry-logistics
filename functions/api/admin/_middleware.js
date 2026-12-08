import {requireAdminSameOrigin, verifyAdminRequest} from '../../_lib/admin-auth.js';
import {requireRole} from '../../_lib/authorization.js';
import {resolveAdminActor} from '../../_lib/admin-identity.js';
import {responseForError} from '../../_lib/http.js';
import {requireShipmentsDatabase} from '../../_lib/shipments.js';

export async function onRequest(context) {
  try {
    requireAdminSameOrigin(context.request);
    context.data.admin = await verifyAdminRequest(context.request, context.env);
    context.data.staff = await resolveAdminActor(
      requireShipmentsDatabase(context.env), context.data.admin, context.env,
    );
    requireRole(context.data.staff, ['Owner', 'Admin', 'Receptionist']);
    return await context.next();
  } catch (caught) {
    return responseForError(caught, 'Administrative authentication');
  }
}
