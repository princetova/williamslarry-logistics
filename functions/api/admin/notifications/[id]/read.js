import {json, methodNotAllowed, responseForError} from '../../../../_lib/http.js';
import {markOperationalNotificationRead} from '../../../../_lib/operational-notifications.js';
export async function onRequestPost({env, data, params}) { try { return json(200, await markOperationalNotificationRead(env.SHIPMENTS_DB, {kind:'admin', id:data.staff.id, role:data.staff.role}, params.id)); } catch (caught) { return responseForError(caught, 'Read notification'); } }
export function onRequest() { return methodNotAllowed('POST'); }
