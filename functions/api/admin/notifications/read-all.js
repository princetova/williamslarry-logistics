import {json, methodNotAllowed, responseForError} from '../../../_lib/http.js';
import {markAllOperationalNotificationsRead} from '../../../_lib/operational-notifications.js';
export async function onRequestPost({env, data}) { try { return json(200, await markAllOperationalNotificationsRead(env.SHIPMENTS_DB, {kind:'admin', id:data.staff.id, role:data.staff.role})); } catch (caught) { return responseForError(caught, 'Read all notifications'); } }
export function onRequest() { return methodNotAllowed('POST'); }
