import {json, methodNotAllowed, responseForError} from '../../../_lib/http.js';
import {listOperationalNotifications} from '../../../_lib/operational-notifications.js';
export async function onRequestGet({env, data, request}) { try { const u = new URL(request.url); const identity=data.executive||data.staff; return json(200, {ok:true, ...(await listOperationalNotifications(env.SHIPMENTS_DB, {kind:'ceo', id:identity.id, role:'Owner'}, {page:u.searchParams.get('page'), limit:u.searchParams.get('limit')}))}); } catch (caught) { return responseForError(caught, 'List notifications'); } }
export function onRequest() { return methodNotAllowed('GET'); }
