import {json, methodNotAllowed, responseForError} from '../../../../_lib/http.js';
import {markOperationalNotificationRead} from '../../../../_lib/operational-notifications.js';
export async function onRequestPost({env, data, params}) { try { const identity=data.executive||data.staff; return json(200, await markOperationalNotificationRead(env.SHIPMENTS_DB, {kind:'ceo', id:identity.id, role:'Owner'}, params.id)); } catch (caught) { return responseForError(caught, 'Read notification'); } }
export function onRequest() { return methodNotAllowed('POST'); }
